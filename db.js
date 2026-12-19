// db.js — Database layer.
// Production (Railway): Postgres via DATABASE_URL (pg Pool).
// Local dev (no DATABASE_URL): in-memory Postgres via pg-mem, same SQL dialect.
const { Pool } = require('pg');

let pool;

if (process.env.DATABASE_URL) {
  const url = process.env.DATABASE_URL;
  // Railway injects the INTERNAL Postgres URL (postgres.railway.internal)
  // for services in the same project — that endpoint has NO SSL, and
  // forcing SSL makes the connection fail and the app crash on boot.
  // Only the PUBLIC TCP-proxy URL (*.proxy.rlwy.net) needs SSL.
  const needsSsl = /proxy\.rlwy\.net|railway\.app/i.test(url);
  pool = new Pool({
    connectionString: url,
    ssl: needsSsl ? { rejectUnauthorized: false } : false,
    max: 10,
  });
} else {
  // pg-mem is a production dependency on purpose: Railway builds with
  // `npm ci --omit=dev`, so a missing DATABASE_URL must not crash boot.
  // Fallback DB is ephemeral — link Postgres DATABASE_URL on Railway
  // (Variables -> Add Reference -> Postgres.DATABASE_URL) for real data.
  console.warn('WARNING: DATABASE_URL not set — using in-memory pg-mem (data lost on restart).');
  const { newDb } = require('pg-mem');
  const mem = newDb();
  const adapters = mem.adapters.createPg();
  pool = new adapters.Pool();
}

async function query(text, params = []) {
  const res = await pool.query(text, params);
  return res;
}

async function one(text, params = []) {
  const res = await query(text, params);
  return res.rows[0] || null;
}

async function all(text, params = []) {
  const res = await query(text, params);
  return res.rows;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  phone TEXT UNIQUE,
  password_hash TEXT,
  name TEXT NOT NULL DEFAULT '',
  zalo_id TEXT UNIQUE,
  avatar_url TEXT,
  is_admin BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS deals (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  shopee_url TEXT NOT NULL,
  affiliate_url TEXT NOT NULL,
  image_url TEXT NOT NULL DEFAULT '',
  cashback_percent NUMERIC,
  price BIGINT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  clicks INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS withdrawals (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount BIGINT NOT NULL,
  debt_deducted BIGINT NOT NULL DEFAULT 0,
  method TEXT NOT NULL,
  account_name TEXT NOT NULL DEFAULT '',
  account_number TEXT NOT NULL DEFAULT '',
  bank_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  order_code TEXT NOT NULL,
  total BIGINT NOT NULL,
  cashback BIGINT NOT NULL,
  gross_commission BIGINT,
  rate_share NUMERIC,
  rate_tax NUMERIC,
  rate_fee NUMERIC,
  deal_id INTEGER REFERENCES deals(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  reject_reason TEXT,
  cancel_reason TEXT,
  withdrawal_id INTEGER REFERENCES withdrawals(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  available_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS short_links (
  code TEXT PRIMARY KEY,
  affiliate_url TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  clicks INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS debts (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
  amount BIGINT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  withdrawal_id INTEGER REFERENCES withdrawals(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS zalo_states (
  state TEXT PRIMARY KEY,
  redirect_uri TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS messenger_messages (
  id SERIAL PRIMARY KEY,
  page_id TEXT NOT NULL DEFAULT '',
  sender_id TEXT NOT NULL DEFAULT '',
  message_text TEXT NOT NULL DEFAULT '',
  reply_text TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS telegram_messages (
  id SERIAL PRIMARY KEY,
  chat_id TEXT NOT NULL DEFAULT '',
  chat_title TEXT NOT NULL DEFAULT '',
  sender_id TEXT NOT NULL DEFAULT '',
  message_text TEXT NOT NULL DEFAULT '',
  reply_text TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_messenger_sender ON messenger_messages(sender_id);
CREATE INDEX IF NOT EXISTS idx_telegram_chat ON telegram_messages(chat_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_withdrawals_user ON withdrawals(user_id);
CREATE INDEX IF NOT EXISTS idx_withdrawals_status ON withdrawals(status);
`;

const DEFAULT_SETTINGS = {
  // Commission model (Săn Hoàn Tiền rule): NO fixed cashback rate.
  // Customer cashback = gross commission from the platform
  //   x (1 - tax_rate) x (1 - fee_rate) x customer_share
  // Default: 0.90 x 0.95 x 0.80 = 0.684 of the gross commission.
  customer_share: '80',
  tax_rate: '10',
  fee_rate: '5',
  min_withdrawal: '20000',
  hold_days: '15',
  large_hold_extra_days: '12',
  large_threshold: '100000',
  affiliate_id: 'an_17332580339',
  tutorial_video_url: '',
  auto_approve_enabled: 'false',
  auto_approve_days: '7',
  // Zalo OAuth app. App ID is public-ish and defaults to the owner's app;
  // the App Secret is NEVER in code — it comes from env ZALO_APP_SECRET
  // or from the admin Settings page (stored in the settings table).
  zalo_app_id: process.env.ZALO_APP_ID || '2622390155095485902',
};

async function init() {
  await query(SCHEMA);
  // Migrations for databases created before the rule update.
  // Each statement is idempotent; failures are logged, not fatal.
  const MIGRATIONS = [
    'ALTER TABLE deals ADD COLUMN IF NOT EXISTS price BIGINT',
    'ALTER TABLE orders ADD COLUMN IF NOT EXISTS gross_commission BIGINT',
    'ALTER TABLE orders ADD COLUMN IF NOT EXISTS product_url TEXT',
    'ALTER TABLE orders ADD COLUMN IF NOT EXISTS rate_share NUMERIC',
    'ALTER TABLE orders ADD COLUMN IF NOT EXISTS rate_tax NUMERIC',
    'ALTER TABLE orders ADD COLUMN IF NOT EXISTS rate_fee NUMERIC',
    'ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancel_reason TEXT',
    'ALTER TABLE orders ADD COLUMN IF NOT EXISTS withdrawal_id INTEGER REFERENCES withdrawals(id) ON DELETE SET NULL',
    'ALTER TABLE withdrawals ADD COLUMN IF NOT EXISTS debt_deducted BIGINT NOT NULL DEFAULT 0',
    // Old "rejected" orders become "cancelled" (rule: Đã huỷ, kèm lý do).
    "UPDATE orders SET status = 'cancelled', cancel_reason = COALESCE(cancel_reason, reject_reason, 'Không hợp lệ') WHERE status = 'rejected'",
  ];
  for (const sql of MIGRATIONS) {
    try {
      await query(sql);
    } catch (e) {
      console.error('migration skipped:', sql.slice(0, 60), '—', e.message);
    }
  }
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    await query(
      `INSERT INTO settings (key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO NOTHING`,
      [key, value]
    );
  }
  // Env-provided Zalo credentials always win over stored ones.
  if (process.env.ZALO_APP_ID) {
    await query(
      `INSERT INTO settings (key, value) VALUES ('zalo_app_id', $1)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [process.env.ZALO_APP_ID]
    );
  }
  if (process.env.ZALO_APP_SECRET) {
    await query(
      `INSERT INTO settings (key, value) VALUES ('zalo_app_secret', $1)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [process.env.ZALO_APP_SECRET]
    );
  }
}

module.exports = { query, one, all, init, pool };
