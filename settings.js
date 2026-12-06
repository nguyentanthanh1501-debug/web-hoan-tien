// settings.js — site settings + wallet math + periodic sweeps.
const db = require('./db');

const PUBLIC_KEYS = [
  'default_cashback_percent',
  'min_withdrawal',
  'hold_days',
  'affiliate_id',
  'tutorial_video_url',
  'auto_approve_enabled',
  'auto_approve_days',
  'zalo_app_id',
];
// NOTE: 'zalo_app_secret' is intentionally NOT in any public list and is
// never returned to the client. The admin API only reports whether one is set.

async function getSettings() {
  const rows = await db.all('SELECT key, value FROM settings');
  const out = {};
  for (const r of rows) out[r.key] = r.value;
  return out;
}

async function getPublicSettings() {
  const s = await getSettings();
  const out = {};
  for (const k of PUBLIC_KEYS) out[k] = s[k] ?? '';
  out.zalo_oauth_ready = Boolean(s.zalo_app_id && s.zalo_app_secret);
  out.zalo_secret_set = Boolean(s.zalo_app_secret);
  return out;
}

async function setSetting(key, value) {
  await db.query(
    `INSERT INTO settings (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [key, String(value)]
  );
}

function num(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

// Wallet for one member.
// - pending: orders waiting for admin approval ("Chờ xác nhận")
// - holding: approved orders still inside the hold period ("Đang giữ")
// - available: matured cashback minus pending/paid withdrawals ("Khả dụng")
// - awaiting_withdrawal: withdrawals waiting to be paid ("Đang chờ rút")
// - withdrawn: withdrawals already paid ("Đã nhận")
async function getWallet(userId) {
  const row = await db.one(
    `SELECT
       COALESCE(SUM(CASE WHEN status = 'pending' THEN cashback ELSE 0 END), 0)::bigint AS pending,
       COALESCE(SUM(CASE WHEN status = 'holding' AND available_at > now() THEN cashback ELSE 0 END), 0)::bigint AS holding,
       COALESCE(SUM(CASE WHEN status = 'available' OR (status = 'holding' AND available_at <= now()) THEN cashback ELSE 0 END), 0)::bigint AS matured
     FROM orders WHERE user_id = $1`,
    [userId]
  );
  const wd = await db.one(
    `SELECT
       COALESCE(SUM(CASE WHEN status = 'pending' THEN amount ELSE 0 END), 0)::bigint AS awaiting_withdrawal,
       COALESCE(SUM(CASE WHEN status = 'paid' THEN amount ELSE 0 END), 0)::bigint AS withdrawn
     FROM withdrawals WHERE user_id = $1`,
    [userId]
  );
  const pending = Number(row.pending);
  const holding = Number(row.holding);
  const matured = Number(row.matured);
  const awaitingWithdrawal = Number(wd.awaiting_withdrawal);
  const withdrawn = Number(wd.withdrawn);
  const available = Math.max(0, matured - awaitingWithdrawal - withdrawn);
  const totalEarned = pending + holding + matured;
  return {
    pending,
    holding,
    available,
    awaiting_withdrawal: awaitingWithdrawal,
    withdrawn,
    total_earned: totalEarned,
  };
}

// Move matured "holding" orders to "available", and auto-approve old
// pending orders when the admin enabled auto-approval.
async function sweep() {
  try {
    await db.query(
      `UPDATE orders SET status = 'available'
       WHERE status = 'holding' AND available_at <= now()`
    );
    const s = await getSettings();
    if (s.auto_approve_enabled === 'true') {
      const days = num(s.auto_approve_days, 7);
      const holdDays = num(s.hold_days, 15);
      const cutoff = new Date(Date.now() - days * 86400000);
      const availableAt = new Date(Date.now() + holdDays * 86400000);
      await db.query(
        `UPDATE orders
         SET status = 'holding',
             approved_at = now(),
             available_at = $2
         WHERE status = 'pending' AND created_at <= $1`,
        [cutoff, availableAt]
      );
    }
  } catch (e) {
    console.error('sweep error:', e.message);
  }
}

module.exports = { getSettings, getPublicSettings, setSetting, getWallet, sweep, num };
