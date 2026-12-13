import { randomUUID } from 'node:crypto';
import { db, transaction } from './database.js';
import { fail } from '../config.js';

export async function listProducts(all = false) {
  return (await db.query('SELECT * FROM products WHERE active OR $1 ORDER BY created_at,id', [all])).rows;
}

export async function saveProduct(product, actor, id) {
  const { name, category, description, image, price, active } = product;
  if (id) {
    const result = await db.query(`UPDATE products SET name=$1,category=$2,description=$3,image=$4,price=$5,active=$6
      WHERE id=$7 RETURNING *`, [name,category,description,image,price,active,id]);
    if (!result.rows.length) fail(404, 'Product not found.');
    return result.rows[0];
  }
  return transaction(async client => {
    const productId = randomUUID();
    const { rows } = await client.query(`INSERT INTO products(id,name,category,description,image,price,active,stock)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [productId,name,category,description,image,price,active,product.stock]);
    if (product.stock) await movement(client, productId, product.stock, 'Initial stock', actor);
    return rows[0];
  });
}

export async function movement(client, id, change, reason, actor = null) {
  await client.query('INSERT INTO inventory_movements(product_id,change,reason,actor_id) VALUES($1,$2,$3,$4)',
    [id,change,reason,actor]);
}

export async function refill(id, quantity, actor) {
  return transaction(async client => {
    const { rows } = await client.query('UPDATE products SET stock=stock+$2 WHERE id=$1 RETURNING *', [id,quantity]);
    if (!rows.length) fail(404, 'Product not found.');
    await movement(client, id, quantity, 'Stock refill', actor);
    return rows[0];
  });
}

export async function inventoryHistory() {
  return (await db.query(`SELECT m.*,p.name FROM inventory_movements m JOIN products p ON p.id=m.product_id
    ORDER BY m.id DESC LIMIT 100`)).rows;
}
