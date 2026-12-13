import Stripe from 'stripe';
import { origin, currency, fail } from '../config.js';
import { gatewaySettings, paymentCredentials } from './payment-credentials.js';
import { pendingSessions, syncPayment } from '../models/orders.js';
import { razorpay, razorpayState, readRazorpayEvent } from './razorpay.js';

function stripeClient({apiSecret}) {
  return new Stripe(apiSecret,{timeout:10000,maxNetworkRetries:1});
}

export const payments = {
  async create(provider, id, email, items, shipping, total, client) {
    const credentials = await paymentCredentials(provider,client,true);
    if (provider === 'razorpay') return razorpay.create(credentials,id,total);
    const stripe = stripeClient(credentials);

    const lineItems = items.map(item => ({
      quantity: item.quantity,
      price_data: { currency, unit_amount: item.price, product_data: { name: item.name } }
    }));
    if (shipping) lineItems.push({
      quantity: 1, price_data: { currency, unit_amount: shipping, product_data: { name: 'Standard shipping' } }
    });
    return stripe.checkout.sessions.create({
      mode: 'payment', payment_method_types: ['card'], customer_email: email,
      client_reference_id: id, line_items: lineItems,
      expires_at: Math.floor(Date.now()/1000) + 35*60,
      success_url: origin + '/?checkout=success#orders', cancel_url: origin + '/?checkout=cancel#orders'
    }, { idempotencyKey: 'checkout-' + id });
  },
  async resume(order, update = false, client) {
    const credentials = await paymentCredentials(order.payment_method,client);
    if (order.payment_method === 'razorpay') {
      const link = await razorpay.fetch(credentials,order.razorpay_link);
      if (update) await syncPayment(razorpayState(link),'razorpay');
      return link.status === 'created' ? link.short_url : null;
    }
    const stripe = stripeClient(credentials);
    const session = await stripe.checkout.sessions.retrieve(order.stripe_session);
    if (update) await syncPayment(session);
    return session.status === 'open' ? session.url : null;
  },
  async refund(order,client) {
    const credentials = await paymentCredentials(order.payment_method,client);
    if (order.payment_method === 'razorpay') return razorpay.refund(credentials,order);
    const stripe = stripeClient(credentials);
    let refund = await stripe.refunds.create({ payment_intent: order.payment_intent }, {
      idempotencyKey: 'refund-' + order.id
    });
    if (refund.status === 'pending') refund = await stripe.refunds.retrieve(refund.id);
    if (refund.status !== 'succeeded') fail(409, 'Stripe has not confirmed the refund. Check the merchant dashboard and retry once it is processed.');
  }
};

export async function webhook(req, res) {
  const credentials = await paymentCredentials('stripe');
  const stripe = stripeClient(credentials);
  let event;
  try { event = stripe.webhooks.constructEvent(req.body, req.get('Stripe-Signature'), credentials.webhookSecret); }
  catch { fail(400, 'Invalid Stripe signature.'); }
  if (['checkout.session.completed','checkout.session.expired'].includes(event.type)) await syncPayment(event.data.object);
  res.sendStatus(200);
}

export async function razorpayWebhook(req,res) {
  const credentials = await paymentCredentials('razorpay');
  const event = readRazorpayEvent(req,credentials.webhookSecret);
  if (['payment_link.paid','payment_link.expired','payment_link.cancelled'].includes(event.event)) {
    const link = event.payload?.payment_link?.entity;
    if (!link?.id) fail(400,'Missing Razorpay payment link.');
    // Fetch current state so a delayed event cannot roll back a newer provider state.
    await syncPayment(razorpayState(await razorpay.fetch(credentials,link.id)),'razorpay');
  }
  res.sendStatus(200);
}

let reconciling = false;
export async function reconcilePayments() {
  if (reconciling) return;
  reconciling = true;
  try {
    const ready = (await gatewaySettings()).filter(gateway => gateway.configured).map(gateway => gateway.id);
    if (!ready.length) return;
    for (const order of await pendingSessions()) {
      if (!ready.includes(order.payment_method)) continue;
      try { await payments.resume(order,true); }
      catch (error) { console.error('Payment reconciliation failed', order.payment_method, error.code || error.name); }
    }
  } finally {
    reconciling = false;
  }
}
