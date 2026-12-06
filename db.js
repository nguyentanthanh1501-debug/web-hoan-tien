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
  active BOOLEAN NOT NULL DEFAULT TRUE,
  clicks INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  order_code TEXT NOT NULL,
  total BIGINT NOT NULL,
  cashback BIGINT NOT NULL,
  deal_id INTEGER REFERENCES deals(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  reject_reason TEXT,
  approved_at TIMESTAMPTZ,
  available_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS withdrawals (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount BIGINT NOT NULL,
  method TEXT NOT NULL,
  account_name TEXT NOT NULL DEFAULT '',
  account_number TEXT NOT NULL DEFAULT '',
  bank_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS zalo_states (
  state TEXT PRIMARY KEY,
  redirect_uri TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_withdrawals_user ON withdrawals(user_id);
CREATE INDEX IF NOT EXISTS idx_withdrawals_status ON withdrawals(status);
`;

const DEFAULT_SETTINGS = {
  default_cashback_percent: '5',
  min_withdrawal: '20000',
  hold_days: '15',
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
