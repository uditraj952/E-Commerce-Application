CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY, name text NOT NULL, email text UNIQUE NOT NULL,
  password_hash text NOT NULL, role text NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','admin')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS products (
  id uuid PRIMARY KEY, name text NOT NULL, category text NOT NULL, description text NOT NULL,
  image text NOT NULL, price integer NOT NULL CHECK (price > 0),
  stock integer NOT NULL CHECK (stock >= 0), active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS orders (
  id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users,
  request_id uuid NOT NULL, UNIQUE (user_id, request_id),
  address jsonb NOT NULL, total integer NOT NULL CHECK (total > 0), shipping integer NOT NULL,
  status text NOT NULL CHECK (status IN ('pending','confirmed','shipped','delivered','cancelled')),
  payment_method text NOT NULL CHECK (payment_method IN ('cod','stripe','razorpay')),
  payment_status text NOT NULL CHECK (payment_status IN ('unpaid','paid','expired','refunded')),
  stripe_session text UNIQUE, payment_intent text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS order_items (
  order_id uuid NOT NULL REFERENCES orders, product_id uuid NOT NULL REFERENCES products,
  name text NOT NULL, price integer NOT NULL, quantity integer NOT NULL CHECK (quantity > 0),
  PRIMARY KEY(order_id, product_id)
);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'usd';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS razorpay_link text UNIQUE;
CREATE TABLE IF NOT EXISTS payment_settings (
  provider text PRIMARY KEY CHECK (provider IN ('razorpay','stripe')),
  enabled boolean NOT NULL
);
ALTER TABLE payment_settings ADD COLUMN IF NOT EXISTS credentials text;
INSERT INTO payment_settings(provider,enabled) VALUES ('razorpay',true),('stripe',true) ON CONFLICT DO NOTHING;
CREATE INDEX IF NOT EXISTS orders_customer ON orders(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS inventory_movements (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, product_id uuid NOT NULL REFERENCES products,
  change integer NOT NULL, reason text NOT NULL, actor_id uuid REFERENCES users,
  created_at timestamptz NOT NULL DEFAULT now()
);
