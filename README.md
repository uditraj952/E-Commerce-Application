# Fieldwork Commerce

[Open the live Fieldwork storefront](https://fieldwork-uditraj952.onrender.com/)

Fieldwork is a React storefront with a Node.js and Express API and a PostgreSQL data layer.

## Run locally

With Node.js 22.12 or newer installed:

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd start
```

Open http://localhost:3000. Register a customer from the account icon, or sign in as the local administrator using `admin@fieldwork.local` and the generated password in `.data/admin-password.txt`. Select **Admin panel** from the account drawer.

Local development seeds four products and uses PGlite, an embedded PostgreSQL engine that stores data in `.data/postgres`. The database and local administrator password are excluded from Git. To use a PostgreSQL server, copy `.env.example` to `.env` and set `DATABASE_URL` to an existing database. The app creates the schema on startup. Use one app process with PGlite. Use a shared PostgreSQL server for multiple processes.

The storefront and API are served from the same origin. Rebuild after changing frontend source. You can also run `npm.cmd run dev` from a clean checkout without an existing `client/dist` directory to serve React source through Vite.

## Workflows

- Customers can register, sign in, browse and filter the catalog, build a shopping bag, place orders, and check payment and fulfillment status.
- Administrators can create, edit and hide products, refill stock, view inventory movements and customers, ship or cancel confirmed orders, record cash collection, and view payment status.
- Stock is allocated when an order is booked. Cancellation or Stripe session expiration returns units to inventory. Bookings use an idempotency key per customer and cart attempt.
- New orders use INR, stored in paise. Shipping is ₹9.95 and becomes free at ₹100. Existing catalog price numbers are treated as rupee prices. Historical orders keep their original currency.

## Online payment settings

Open **Admin panel → Payments → Add credentials**. Enter the provider’s API credentials and webhook signing secret, then save. Use **Enable at checkout** to accept new orders. Changes take effect immediately. Credentials saved in the admin panel take precedence over environment credentials.

### Razorpay

Start with a Razorpay test account. Enter the key ID, key secret, and webhook signing secret in the admin form. The optional environment equivalents are `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET`. Set the webhook in Razorpay to your public HTTPS store URL followed by `/api/payments/razorpay/webhook`. Subscribe to `payment_link.paid`, `payment_link.expired`, and `payment_link.cancelled`. Set `APP_URL` to your public origin for the checkout return. [Razorpay Payment Links](https://razorpay.com/docs/api/payments/payment-links/create-standard/) · [Webhook events](https://razorpay.com/docs/webhooks/payment-links/)

The customer pays on a hosted Razorpay page. Fieldwork checks the link’s current status and captured amount before confirming an order. A confirmed order can be cancelled after Razorpay processes the full refund.

### Stripe

Cash on delivery works on first launch. Save the Stripe API key and webhook signing secret in the admin form to configure Stripe Checkout in INR. The optional environment equivalents are `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`. Use test-mode credentials during local development. Register `POST /api/payments/webhook` for `checkout.session.completed` and `checkout.session.expired`. For local testing, Stripe CLI can forward those events:

```powershell
stripe listen --events checkout.session.completed,checkout.session.expired --forward-to localhost:3000/api/payments/webhook
```

Save the signing secret printed by the listener in the Stripe credentials form. Payment confirmation uses signed webhooks with periodic reconciliation for pending sessions. Cancelling a confirmed card order requests a full Stripe refund before restocking. Transactions and payment credentials are tied to your own Stripe account. [Stripe Checkout fulfillment](https://docs.stripe.com/checkout/fulfillment.md?ui=full-page)

Admin-saved credentials use authenticated encryption. Local development generates `.data/payment-credentials.key` on first save. Back up that file with the database. In production, configure `PAYMENT_CREDENTIALS_KEY` once with a stable, private 64-character hexadecimal key. Generate one with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Keep the key separate from database backups and retain it across deployments.

For a hosted installation, set `NODE_ENV=production`, a PostgreSQL `DATABASE_URL`, an HTTPS `APP_URL`, and the initial `ADMIN_EMAIL` and `ADMIN_PASSWORD`. Route HTTPS traffic to the configured server port. Create your catalog from the admin panel. The local demo catalog is seeded only outside production.

## MVC layout

| Path | Responsibility |
| --- | --- |
| `server/models/` | PostgreSQL schema, account and catalog queries, transactional order and inventory updates |
| `server/controllers/` | Request validation, sessions and role checks, response handling |
| `server/routes/` | Express endpoint mappings and authentication middleware |
| `server/services/` | Password hashing and Stripe integration |
| `client/src/` | React views for shopping, checkout, orders, and administration |
