import { z } from 'zod';
import { fail, production, freeShippingAt, shippingFee } from '../config.js';
import { byEmail, identity, createUser, sessionFor, sessionUser, revoke, customers } from '../models/users.js';
import { verifyPassword } from '../services/credentials.js';
import { listProducts, saveProduct, refill, inventoryHistory } from '../models/products.js';
import { bookOrder, listOrders, changeOrder } from '../models/orders.js';
import { payments } from '../services/payments.js';
import { gatewaySettings, setGateway, saveGatewayCredentials } from '../services/payment-credentials.js';

const sessionCookie = production ? '__Host-fieldwork' : 'fieldwork';
const cookieOptions = { httpOnly: true, secure: production, sameSite: 'lax', path: '/' };
const getToken = req => req.headers.cookie?.split(';').map(value => value.trim()).find(value => value.startsWith(sessionCookie + '='))?.split('=')[1];
const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
const login = z.object({email, password: z.string().min(1).max(128)});
const register = login.extend({ name: z.string().trim().min(2).max(100), password: z.string().min(10).max(128) });
const field = z.string().trim().min(2).max(120);
const uuid = z.uuid();
const orderSchema = z.object({
  requestId: uuid, method: z.enum(['cod','razorpay','stripe']),
  items: z.array(z.object({id: uuid, quantity: z.int().min(1).max(20)})).min(1).max(40)
    .refine(items => new Set(items.map(item => item.id)).size === items.length, 'Each item must appear once'),
  address: z.object({ name: field, street: field, city: field, region: field, postal: field, country: field })
});
const productSchema = z.object({
  name: field, category: field, description: z.string().trim().min(2).max(2000),
  image: z.string().max(1000).refine(value => /^\/[\w][\w./-]*$/.test(value) || URL.canParse(value) && new URL(value).protocol === 'https:', 'Use a local image path or an HTTPS URL'),
  price: z.int().min(50).max(10000000), stock: z.int().min(0).max(1000000).default(0), active: z.boolean()
});

async function establish(req, res, user, status = 200) {
  await revoke(getToken(req));
  res.cookie(sessionCookie, await sessionFor(user), { ...cookieOptions, maxAge: 7*86400000 });
  res.status(status).json(identity(user));
}

export async function signedIn(req,res,next) {
  req.user = await sessionUser(getToken(req));
  if (!req.user) fail(401, 'Sign in to continue.');
  next();
}

export function adminOnly(req,res,next) {
  if (req.user.role !== 'admin') fail(403, 'Administrator access is required.');
  next();
}

export const api = {
  async store(req,res) { const [products, gateways] = await Promise.all([listProducts(), gatewaySettings()]);
    res.json({ products, gateways: gateways.filter(gateway => gateway.enabled).map(gateway => gateway.id), shippingFee, freeShippingAt }); },
  async me(req,res) { res.json(await sessionUser(getToken(req))); },
  async register(req,res) {
    const user = await createUser(register.parse(req.body));
    if (!user) fail(409, 'An account already uses that email.');
    await establish(req,res,user,201);
  },
  async login(req,res) {
    const input = login.parse(req.body);
    const user = await byEmail(input.email);
    if (!user || !await verifyPassword(input.password,user.password_hash)) fail(401, 'Incorrect email or password.');
    await establish(req,res,user);
  },
  async logout(req,res) {
    await revoke(getToken(req));
    res.clearCookie(sessionCookie,cookieOptions).sendStatus(204);
  },
  async checkout(req,res) {
    res.status(201).json(await bookOrder(req.user,orderSchema.parse(req.body),payments));
  },
  async orders(req,res) { res.json(await listOrders(req.user.id)); },
  async resume(req,res) {
    const id = uuid.parse(req.params.id);
    const order = (await listOrders(req.user.id)).find(order => order.id === id);
    if (order?.status !== 'pending') fail(404, 'There is no open checkout for this order.');
    const url = await payments.resume(order, true);
    if (!url) fail(409, 'This checkout is closed. Your order status will update shortly.');
    res.json({url});
  },
  async dashboard(req,res) {
    const [products,orders,users,inventory,gateways] = await Promise.all([listProducts(true),listOrders(),customers(),inventoryHistory(),gatewaySettings()]);
    res.json({products,orders,users,inventory,gateways});
  },
  async gateway(req,res) {
    const provider = z.enum(['razorpay','stripe']).parse(req.params.provider);
    const { enabled } = z.object({enabled:z.boolean()}).parse(req.body);
    await setGateway(provider, enabled);
    res.json(await gatewaySettings());
  },
  async gatewayCredentials(req,res) {
    const provider = z.enum(['razorpay','stripe']).parse(req.params.provider);
    const secret = z.string().trim().min(1).max(512);
    const schema = provider === 'razorpay'
      ? z.object({keyId:secret.regex(/^rzp_(test|live)_[a-zA-Z0-9]+$/),apiSecret:secret,webhookSecret:secret})
      : z.object({apiSecret:secret.regex(/^(sk|rk)_(test|live)_[a-zA-Z0-9]+$/),webhookSecret:secret.regex(/^whsec_[a-zA-Z0-9]+$/)});
    await saveGatewayCredentials(provider,schema.parse(req.body));
    res.json(await gatewaySettings());
  },
  async createProduct(req,res) { res.status(201).json(await saveProduct(productSchema.parse(req.body),req.user.id)); },
  async editProduct(req,res) { res.json(await saveProduct(productSchema.parse(req.body),req.user.id,uuid.parse(req.params.id))); },
  async refill(req,res) {
    const {quantity} = z.object({quantity:z.int().min(1).max(1000000)}).parse(req.body);
    res.json(await refill(uuid.parse(req.params.id),quantity,req.user.id));
  },
  async orderAction(req,res) {
    const {action} = z.object({action:z.enum(['shipped','delivered','cancelled','collected'])}).parse(req.body);
    res.json(await changeOrder(uuid.parse(req.params.id),action,req.user.id,payments));
  }
};
