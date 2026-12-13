import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
const derive = promisify(scrypt);

export const digest = token => createHash('sha256').update(token).digest('hex');
export const newToken = () => randomBytes(32).toString('hex');

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await derive(password, salt, 64);
  return salt + ':' + key.toString('hex');
}

export async function verifyPassword(password, encoded) {
  const [salt, hex] = encoded.split(':');
  return timingSafeEqual(await derive(password, salt, 64), Buffer.from(hex, 'hex'));
}
