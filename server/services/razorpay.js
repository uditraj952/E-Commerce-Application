import { createHmac, timingSafeEqual } from 'node:crypto';
import { currency, fail, origin } from '../config.js';

async function call({keyId,apiSecret}, path, body, headers = {}) {
  let response;
  try {
    response = await fetch('https://api.razorpay.com/v1' + path, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Basic ' + Buffer.from(keyId + ':' + apiSecret).toString('base64'),
        ...(body ? {'Content-Type':'application/json'} : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000)
    });
  } catch {
    fail(503, 'Razorpay did not respond. Try again shortly.');
  }
  if (!response.ok) fail(503, 'Razorpay could not complete the request. Check the merchant dashboard.');
  return response.json();
}

export function razorpayState(link, payment) {
  const captured = payment?.status === 'captured' ? payment
    : link.payments?.find(item => item.status === 'captured' && item.amount === link.amount);
  const paid = link.status === 'paid' && link.amount_paid === link.amount && captured?.amount === link.amount;
  return {
    id: link.id, amount_total: link.amount, currency: link.currency,
    payment_status: paid ? 'paid' : 'unpaid',
    payment_intent: paid ? captured.id || captured.payment_id : null,
    status: ['expired','cancelled'].includes(link.status) ? 'expired' : link.status
  };
}

export const razorpay = {
  async create(credentials, id, total) {
    const link = await call(credentials, '/payment_links', {
      amount: total, currency: currency.toUpperCase(), reference_id: id,
      accept_partial: false, expire_by: Math.floor(Date.now()/1000) + 60*60,
      description: 'Fieldwork order ' + id.slice(0,8),
      notify: {sms:false,email:false}, reminder_enable: false,
      callback_url: origin + '/?checkout=success', callback_method: 'get'
    });
    if (!link.id || !link.short_url?.startsWith('https://')) fail(503, 'Razorpay did not return a checkout link.');
    return {id:link.id,url:link.short_url};
  },
  fetch(credentials,id) { return call(credentials,'/payment_links/' + encodeURIComponent(id)); },
  async refund(credentials,order) {
    const endpoint = '/payments/' + encodeURIComponent(order.payment_intent);
    let refund = await call(credentials,endpoint + '/refund', {amount:order.total,speed:'normal'}, {'X-Refund-Idempotency':order.id});
    if (refund.status === 'pending') refund = await call(credentials,endpoint + '/refunds/' + encodeURIComponent(refund.id));
    if (refund.status !== 'processed') fail(409, 'Razorpay has not confirmed the refund. Check the merchant dashboard and retry once it is processed.');
  }
};

export function readRazorpayEvent(req, webhookSecret) {
  const signature = req.get('X-Razorpay-Signature') || '';
  if (!Buffer.isBuffer(req.body) || !/^[0-9a-f]{64}$/i.test(signature)) fail(400,'Invalid Razorpay signature.');
  const expected = createHmac('sha256',webhookSecret).update(req.body).digest();
  if (!timingSafeEqual(expected,Buffer.from(signature,'hex'))) fail(400,'Invalid Razorpay signature.');
  try { return JSON.parse(req.body); }
  catch { fail(400,'Invalid Razorpay event.'); }
}
