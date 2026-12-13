import { randomUUID } from 'node:crypto';
import { db, transaction } from './database.js';
import { createUser, byEmail } from './users.js';
import { movement } from './products.js';
import { production } from '../config.js';
import { newToken } from '../services/credentials.js';
import { readFile, writeFile } from 'node:fs/promises';

const catalog = [
  ['The Alton Lounge Chair','Furniture','A sculptural walnut frame and warm cognac upholstery with a generous recline.',42900,12,'chair'],
  ['Dune Ceramic Vase','Decor','A softly textured ceramic form with a narrow opening for a few seasonal stems.',4900,24,'vase'],
  ['The Arc Table Lamp','Lighting','A linen shade and dark base bring a soft pool of light to a bedside or living room.',12900,8,'lamp'],
  ['Woven Linen Throw','Textiles','A flax linen throw with soft fringed edges for the sofa or foot of the bed.',6900,16,'throw']
];

export async function seed() {
  let email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  let password = process.env.ADMIN_PASSWORD;
  if (!production && !email && !password) {
    email = 'admin@fieldwork.local';
    if (!await byEmail(email)) {
      try { password = (await readFile('.data/admin-password.txt','utf8')).trim(); }
      catch (error) {
        if (error.code !== 'ENOENT') throw error;
        password = newToken().slice(0,24);
        await writeFile('.data/admin-password.txt',password + '\n',{flag:'wx',mode:0o600});
      }
      console.log('Local admin: admin@fieldwork.local. Password saved in .data/admin-password.txt.');
    }
  }
  if (password && (!email || password.length < 12 || password.length > 128)) throw new Error('Set ADMIN_EMAIL and an ADMIN_PASSWORD of 12 to 128 characters.');
  if (email && !await byEmail(email)) {
    if (!password) throw new Error('ADMIN_PASSWORD is required to create the initial administrator.');
    await createUser({ name:'Store Administrator',email,password },'admin');
  } else if (email && (await byEmail(email))?.role !== 'admin') {
    throw new Error('The configured admin email belongs to a customer account.');
  }
  if (production) return;
  await transaction(async client => {
    const { rows } = await client.query('SELECT id FROM products LIMIT 1');
    if (rows.length) return;
    for (const [name,category,description,price,stock,image] of catalog) {
      const id = randomUUID();
      await client.query('INSERT INTO products(id,name,category,description,price,stock,image) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [id,name,category,description,price,stock,'/'+image+'.jpg']);
      await movement(client,id,stock,'Initial stock');
    }
  });
}
