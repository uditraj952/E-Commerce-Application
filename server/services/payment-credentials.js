import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { db, transaction } from '../models/database.js';
import { fail, production } from '../config.js';

const localKeyPath = '.data/payment-credentials.key';
const providers = ['razorpay','stripe'];
let localKey;

function environmentCredentials(provider) {
  const values = provider === 'razorpay'
    ? { keyId:process.env.RAZORPAY_KEY_ID, apiSecret:process.env.RAZORPAY_KEY_SECRET, webhookSecret:process.env.RAZORPAY_WEBHOOK_SECRET }
    : { apiSecret:process.env.STRIPE_SECRET_KEY, webhookSecret:process.env.STRIPE_WEBHOOK_SECRET };
  return Object.values(values).every(Boolean) ? values : null;
}

async function readLocalKey(create) {
  try { return (await readFile(localKeyPath,'utf8')).trim(); }
  catch (error) {
    if (error.code !== 'ENOENT' || !create) throw error;
    await mkdir('.data',{recursive:true});
    const key = randomBytes(32).toString('hex');
    try { await writeFile(localKeyPath,key,{flag:'wx',mode:0o600}); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      return (await readFile(localKeyPath,'utf8')).trim();
    }
    return key;
  }
}

export function canStoreCredentials() {
  const key = process.env.PAYMENT_CREDENTIALS_KEY;
  return key ? /^[a-f0-9]{64}$/i.test(key) : !production;
}

async function encryptionKey(create = false) {
  if (!canStoreCredentials()) fail(503, 'Set a valid payment credential encryption key on the server.');
  let key = process.env.PAYMENT_CREDENTIALS_KEY;
  if (!key) {
    localKey ??= readLocalKey(create);
    try { key = await localKey; }
    catch (error) {
      localKey = undefined;
      if (error.code === 'ENOENT') fail(503, 'The local payment encryption key is missing.');
      throw error;
    }
  }
  if (!/^[a-f0-9]{64}$/i.test(key)) fail(503,'The local payment encryption key is invalid.');
  return Buffer.from(key,'hex');
}

async function encrypt(provider, credentials) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm',await encryptionKey(true),iv);
  cipher.setAAD(Buffer.from(provider));
  const data = Buffer.concat([cipher.update(JSON.stringify(credentials),'utf8'),cipher.final()]);
  return [iv,cipher.getAuthTag(),data].map(part => part.toString('base64')).join('.');
}

async function decrypt(provider, stored) {
  const key = await encryptionKey();
  try {
    const [iv,tag,data] = stored.split('.').map(part => Buffer.from(part,'base64'));
    const decipher = createDecipheriv('aes-256-gcm',key,iv);
    decipher.setAAD(Buffer.from(provider));
    decipher.setAuthTag(tag);
    return JSON.parse(Buffer.concat([decipher.update(data),decipher.final()]).toString('utf8'));
  } catch {
    fail(503,'The saved payment credentials could not be decrypted.');
  }
}

export async function gatewaySettings(client = db) {
  const { rows } = await client.query('SELECT provider,enabled,credentials IS NOT NULL AS saved FROM payment_settings');
  return providers.map(id => {
    const row = rows.find(item => item.provider === id);
    const configured = row?.saved ? canStoreCredentials() : Boolean(environmentCredentials(id));
    return { id, configured, enabled:configured && Boolean(row?.enabled),
      source:row?.saved ? 'admin' : configured ? 'environment' : null, canEdit:canStoreCredentials() };
  });
}

async function paymentRow(provider, client, lock = '') {
  return (await client.query('SELECT enabled,credentials FROM payment_settings WHERE provider=$1' + lock,[provider])).rows[0];
}

export async function paymentCredentials(provider, client = db, checkout = false) {
  const row = await paymentRow(provider,client,checkout ? ' FOR SHARE' : '');
  if (checkout && !row?.enabled) fail(503,'This payment method is currently unavailable.');
  const values = row?.credentials ? await decrypt(provider,row.credentials) : environmentCredentials(provider);
  if (!values) fail(503,'This payment method is currently unavailable.');
  return values;
}

export async function setGateway(provider, enabled) {
  await transaction(async client => {
    const row = await paymentRow(provider,client,' FOR UPDATE');
    if (enabled) {
      if (row?.credentials) await decrypt(provider,row.credentials);
      else if (!environmentCredentials(provider)) fail(409, 'Save the provider credentials before enabling checkout.');
    }
    await client.query('UPDATE payment_settings SET enabled=$2 WHERE provider=$1',[provider,enabled]);
  });
}

export async function saveGatewayCredentials(provider, values) {
  await transaction(async client => {
    const row = await paymentRow(provider,client,' FOR UPDATE');
    const previous = row?.credentials ? await decrypt(provider,row.credentials) : environmentCredentials(provider);
    if (previous && (previous.keyId !== values.keyId || previous.apiSecret !== values.apiSecret)) {
      const { rows } = await client.query(`SELECT 1 FROM orders
        WHERE payment_method=$1 AND status IN ('pending','confirmed') LIMIT 1`,[provider]);
      if (rows.length) fail(409,'Finish pending or confirmed orders with this provider before replacing its API credentials.');
    }
    const stored = await encrypt(provider,values);
    await client.query('UPDATE payment_settings SET credentials=$2,enabled=$3 WHERE provider=$1',
      [provider,stored,Boolean(previous && row?.enabled)]);
  });
}
