import { randomUUID } from 'node:crypto';
import { db, transaction } from './database.js';
import { currency, fail, freeShippingAt, shippingFee } from '../config.js';
import { movement } from './products.js';

export async function listOrders(userId) {
  return (await db.query(`SELECT o.*,u.name AS customer,u.email,
    (SELECT json_agg(json_build_object('productId',i.product_id,'name',i.name,'price',i.price,'quantity',i.quantity) ORDER BY i.name)
      FROM order_items i WHERE i.order_id=o.id) AS items
    FROM orders o JOIN users u ON u.id=o.user_id
    WHERE ($1::uuid IS NULL OR o.user_id=$1) ORDER BY o.created_at DESC`, [userId ?? null])).rows;
}

export async function bookOrder(user, input, payments) {
  return transaction(async client => {
    await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [user.id]);
    const existing = (await client.query('SELECT * FROM orders WHERE user_id=$1 AND request_id=$2',
      [user.id,input.requestId])).rows[0];
    if (existing) {
      const url = existing.status === 'pending'
        ? await payments.resume(existing, false, client) : null;
      return { order: existing, url };
    }
    const id = randomUUID();
    const items = [];
    const cart = [...input.items].sort((a,b) => a.id.localeCompare(b.id));
    for (const { id: productId, quantity } of cart) {
      const { rows } = await client.query(`UPDATE products SET stock=stock-$2
        WHERE id=$1 AND active AND stock >= $2 RETURNING name,price`, [productId,quantity]);
      if (!rows.length) fail(409, 'An item is unavailable in the requested quantity. Refresh the shop and adjust your bag.');
      items.push({ id: productId, ...rows[0], quantity });
      await movement(client, productId, -quantity, 'Order ' + id.slice(0,8), user.id);
    }
    const subtotal = items.reduce((sum,item) => sum + item.price * item.quantity, 0);
    const shipping = subtotal >= freeShippingAt ? 0 : shippingFee;
    const total = subtotal + shipping;
    if (total > 99999999) fail(400, 'This order exceeds the checkout limit.');
    const online = input.method !== 'cod';
    const session = online ? await payments.create(input.method, id, user.email, items, shipping, total, client) : null;
    const { rows } = await client.query(`INSERT INTO orders(id,user_id,request_id,address,total,shipping,status,payment_method,payment_status,stripe_session,razorpay_link,currency)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,'unpaid',$9,$10,$11) RETURNING *`,
      [id,user.id,input.requestId,JSON.stringify(input.address),total,shipping,online ? 'pending' : 'confirmed',input.method,
        input.method === 'stripe' ? session.id : null,input.method === 'razorpay' ? session.id : null,currency]);
    for (const item of items) {
      await client.query('INSERT INTO order_items VALUES($1,$2,$3,$4,$5)', [id,item.id,item.name,item.price,item.quantity]);
    }
    return { order: rows[0], url: session?.url ?? null };
  });
}

async function restore(client, order, actor) {
  const { rows } = await client.query('SELECT product_id,quantity FROM order_items WHERE order_id=$1 ORDER BY product_id', [order.id]);
  for (const item of rows) {
    await client.query('UPDATE products SET stock=stock+$2 WHERE id=$1', [item.product_id,item.quantity]);
    await movement(client, item.product_id, item.quantity, 'Cancelled order ' + order.id.slice(0,8), actor);
  }
}

export async function syncPayment(session, provider = 'stripe') {
  return transaction(async client => {
    const column = provider === 'razorpay' ? 'razorpay_link' : 'stripe_session';
    const { rows: [order] } = await client.query('SELECT * FROM orders WHERE ' + column + '=$1 FOR UPDATE', [session.id]);
    if (order?.status !== 'pending') return;
    if (session.payment_status === 'paid' && session.amount_total === order.total && session.currency?.toLowerCase() === order.currency && session.payment_intent) {
      await client.query("UPDATE orders SET status='confirmed',payment_status='paid',payment_intent=$2 WHERE id=$1",
        [order.id,session.payment_intent]);
    } else if (session.status === 'expired') {
      await restore(client, order, null);
      await client.query("UPDATE orders SET status='cancelled',payment_status='expired' WHERE id=$1", [order.id]);
    }
  });
}

export async function pendingSessions() {
  return (await db.query("SELECT stripe_session,razorpay_link,payment_method FROM orders WHERE status='pending' ORDER BY created_at LIMIT 100")).rows;
}

const transitions = { confirmed: ['shipped','cancelled'], shipped: ['delivered'] };

export async function changeOrder(id, action, actor, payments) {
  return transaction(async client => {
    const { rows: [order] } = await client.query('SELECT * FROM orders WHERE id=$1 FOR UPDATE', [id]);
    if (!order) fail(404, 'Order not found.');
    if (order.status === action) return order;
    if (action === 'collected') {
      if (order.payment_method !== 'cod' || !['shipped','delivered'].includes(order.status)) fail(409, 'Collection is available for dispatched cash orders.');
      await client.query("UPDATE orders SET payment_status='paid' WHERE id=$1", [id]);
    } else {
      if (!transitions[order.status]?.includes(action)) fail(409, 'This order cannot move to that status.');
      let paymentStatus = order.payment_status;
      if (action === 'cancelled') {
        if (order.payment_method !== 'cod' && paymentStatus === 'paid') {
          await payments.refund(order, client);
          paymentStatus = 'refunded';
        }
        await restore(client, order, actor);
      }
      await client.query('UPDATE orders SET status=$2,payment_status=$3 WHERE id=$1', [id,action,paymentStatus]);
    }
    return (await client.query('SELECT * FROM orders WHERE id=$1', [id])).rows[0];
  });
}
