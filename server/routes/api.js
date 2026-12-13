import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { api, signedIn, adminOnly } from '../controllers/api.js';

export const router = Router();
const authLimit = rateLimit({ windowMs: 15*60000, limit: 20, standardHeaders: 'draft-8',
  legacyHeaders: false, message: { error: 'Too many attempts. Try again in a few minutes.' } });
router.get('/store',api.store);
router.get('/auth/me',api.me);
router.post('/auth/register',authLimit,api.register);
router.post('/auth/login',authLimit,api.login);
router.post('/auth/logout',api.logout);
router.get('/orders',signedIn,api.orders);
router.post('/orders',signedIn,api.checkout);
router.post('/orders/:id/resume',signedIn,api.resume);
router.use('/admin',signedIn,adminOnly);
router.get('/admin',api.dashboard);
router.patch('/admin/payments/:provider',api.gateway);
router.put('/admin/payments/:provider/credentials',api.gatewayCredentials);
router.post('/admin/products',api.createProduct);
router.patch('/admin/products/:id',api.editProduct);
router.post('/admin/products/:id/refill',api.refill);
router.patch('/admin/orders/:id',api.orderAction);
