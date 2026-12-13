import express from 'express';
import helmet from 'helmet';
import { ZodError } from 'zod';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { origin, port, production, fail } from './config.js';
import { db, migrate } from './models/database.js';
import { seed } from './models/seed.js';
import { router } from './routes/api.js';
import { webhook, razorpayWebhook, reconcilePayments } from './services/payments.js';

if (production && !origin.startsWith('https://')) throw new Error('Set APP_URL to your HTTPS origin in production.');
if (!production) await mkdir('.data',{recursive:true});
await migrate();
await seed();
await db.query('DELETE FROM sessions WHERE expires_at <= now()');

const app = express();
app.use(helmet({ contentSecurityPolicy: { directives: {
  imgSrc: ["'self'", 'https:', 'data:'], upgradeInsecureRequests: production ? [] : null
} }, strictTransportSecurity: production }));
app.post('/api/payments/webhook',express.raw({type:'application/json'}),webhook);
app.post('/api/payments/razorpay/webhook',express.raw({type:'application/json'}),razorpayWebhook);
app.use('/api',(req,res,next) => {
  res.set('Cache-Control','no-store');
  if (!['GET','HEAD','OPTIONS'].includes(req.method) && req.get('Origin') && req.get('Origin') !== origin) {
    fail(403,'Request origin is invalid.');
  }
  next();
});
app.use('/api',express.json({limit:'64kb'}),router);
app.use('/api',(req,res) => res.status(404).json({error:'Endpoint not found.'}));

const dist = fileURLToPath(new URL('../client/dist/',import.meta.url));
if (existsSync(dist)) app.use(express.static(dist));
else if (!production) {
  const { createServer } = await import('vite');
  const vite = await createServer({
    root:fileURLToPath(new URL('../client/',import.meta.url)),
    server:{ middlewareMode:true, hmr:false }
  });
  app.use(vite.middlewares);
} else throw new Error('Run npm run build before starting in production.');

app.use((error,req,res,next) => {
  if (res.headersSent) return next(error);
  if (error instanceof ZodError) {
    const issue = error.issues[0];
    return res.status(400).json({error:[issue.path.join('.'),issue.message].filter(Boolean).join(': ')});
  }
  const status = error.status || 500;
  if (status >= 500) console.error(error.name, error.code || '',error.type || '');
  res.status(status).json({error:status < 500 || status === 503 ? error.message : 'Something went wrong. Please try again.'});
});

const server = app.listen(port,production ? '0.0.0.0' : '127.0.0.1',() => console.log('Fieldwork is running at ' + origin));
const timer = setInterval(() => reconcilePayments().catch(console.error),60000);
reconcilePayments().catch(console.error);
for (const signal of ['SIGINT','SIGTERM']) process.once(signal,() => {
  clearInterval(timer);
  server.close(async () => { await (db.end ? db.end() : db.close()); process.exit(0); });
});
