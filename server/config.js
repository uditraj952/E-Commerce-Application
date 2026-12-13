import 'dotenv/config';

export const port = Number(process.env.PORT || 3000);
export const production = process.env.NODE_ENV === 'production';
export const origin = new URL(process.env.APP_URL || 'http://localhost:' + port).origin;
export const currency = 'inr';

export const shippingFee = 995;
export const freeShippingAt = 10000;

export function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
