import { randomUUID } from 'node:crypto';
import { db } from './database.js';
import { digest, newToken, hashPassword } from '../services/credentials.js';

export const identity = ({id, name, email, role}) => ({id, name, email, role});
export async function byEmail(email) {
  return (await db.query('SELECT * FROM users WHERE email=$1', [email])).rows[0];
}

export async function createUser({ name, email, password }, role = 'customer') {
  const result = await db.query(
    'INSERT INTO users(id,name,email,password_hash,role) VALUES ($1,$2,$3,$4,$5) ON CONFLICT(email) DO NOTHING RETURNING *',
    [randomUUID(), name, email, await hashPassword(password), role]
  );
  return result.rows[0];
}

export async function sessionFor(user) {
  const token = newToken();
  await db.query('INSERT INTO sessions VALUES ($1,$2,now()+interval \'7 days\')', [digest(token), user.id]);
  return token;
}

export async function sessionUser(token) {
  if (!/^[a-f0-9]{64}$/.test(token || '')) return null;
  return (await db.query(
    'SELECT users.id,name,email,role FROM sessions JOIN users ON users.id=sessions.user_id WHERE token_hash=$1 AND expires_at>now()',
    [digest(token)]
  )).rows[0] || null;
}

export async function revoke(token) {
  if (token) await db.query('DELETE FROM sessions WHERE token_hash=$1', [digest(token)]);
}

export async function customers() {
  return (await db.query(`SELECT u.id,u.name,u.email,u.created_at,count(o.id)::int AS order_count
    FROM users u LEFT JOIN orders o ON o.user_id=u.id WHERE u.role='customer'
    GROUP BY u.id ORDER BY u.created_at DESC`)).rows;
}
