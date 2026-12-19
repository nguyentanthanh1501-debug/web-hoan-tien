// settings.js — site settings + wallet math + periodic sweeps.
const db = require('./db');

const PUBLIC_KEYS = [
  'customer_share',
  'tax_rate',
  'fee_rate',
  'min_withdrawal',
  'hold_days',
  'large_hold_extra_days',
  'large_threshold',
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
  if (process.env.ZALO_APP_ID) out.zalo_app_id = process.env.ZALO_APP_ID.trim();
  if (process.env.ZALO_APP_SECRET) out.zalo_app_secret = process.env.ZALO_APP_SECRET.trim();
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

// Commission model (Săn Hoàn Tiền rule):
//   customer cashback = gross commission from the platform
//     x (1 - tax_rate) x (1 - fee_rate) x customer_share
// Defaults (80% share, 10% tax, 5% fee): factor = 0.90 x 0.95 x 0.80 = 0.684.
// Example from the rule: gross 7.584đ -> 6.826đ after tax -> 6.485đ after
// fee -> customer gets 80% = 5.188đ.
function commissionFactor(s) {
  const share = num(s.customer_share, 80) / 100;
  const tax = num(s.tax_rate, 10) / 100;
  const fee = num(s.fee_rate, 5) / 100;
  return (1 - tax) * (1 - fee) * share;
}

function calcCustomerCashback(gross, s) {
  // Stepwise rounding exactly like the reference rule book:
  // gross 7.584đ → after 10% tax 6.826đ → after 5% fee 6.485đ → customer 80% = 5.188đ.
  // (One-shot round(gross × 0.684) would give 5.187đ — 1đ off the rule book.)
  const tax = Number(s.tax_rate ?? 10);
  const fee = Number(s.fee_rate ?? 5);
  const share = Number(s.customer_share ?? 80);
  const afterTax = Math.round(Number(gross || 0) * (1 - tax / 100));
  const afterFee = Math.round(afterTax * (1 - fee / 100));
  return Math.round(afterFee * share / 100);
}

// Days an approved order is held before it becomes available.
// Orders whose customer cashback is >= large_threshold are held extra days.
function holdDaysFor(cashback, s) {
  const base = num(s.hold_days, 15);
  const extra = num(s.large_hold_extra_days, 12);
  const threshold = num(s.large_threshold, 100000);
  return cashback >= threshold ? base + extra : base;
}

// Wallet for one member.
// - pending: orders waiting for admin approval ("Chờ xác nhận")
// - holding: approved orders still inside the hold period ("Đang giữ")
// - available: matured cashback minus pending/paid withdrawals ("Khả dụng")
// - awaiting_withdrawal: withdrawals waiting to be paid ("Đang chờ rút")
// - withdrawn: withdrawals already paid ("Đã nhận")
// - debt: open debts from returned orders, auto-deducted on next withdrawal
async function getWallet(userId) {
  const row = await db.one(
    `SELECT
       COALESCE(SUM(CASE WHEN status = 'pending' THEN cashback ELSE 0 END), 0)::bigint AS pending,
       COALESCE(SUM(CASE WHEN status = 'holding' AND available_at > now() THEN cashback ELSE 0 END), 0)::bigint AS holding,
       COALESCE(SUM(CASE WHEN status IN ('available', 'withdrawing', 'withdrawn') OR (status = 'holding' AND available_at <= now()) THEN cashback ELSE 0 END), 0)::bigint AS matured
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
  const debtRow = await db.one(
    `SELECT COALESCE(SUM(amount), 0)::bigint AS debt FROM debts
     WHERE user_id = $1 AND status = 'open'`,
    [userId]
  );
  const pending = Number(row.pending);
  const holding = Number(row.holding);
  const matured = Number(row.matured);
  const awaitingWithdrawal = Number(wd.awaiting_withdrawal);
  const withdrawn = Number(wd.withdrawn);
  const debt = Number(debtRow.debt);
  const available = Math.max(0, matured - awaitingWithdrawal - withdrawn);
  const totalEarned = pending + holding + matured;
  return {
    pending,
    holding,
    available,
    awaiting_withdrawal: awaitingWithdrawal,
    withdrawn,
    debt,
    total_earned: totalEarned,
  };
}

// Move matured "holding" orders to "available", and auto-approve old
// pending orders when the admin enabled auto-approval.
// Auto-approval only applies to orders whose gross commission is already
// known (entered by admin); orders without it stay pending for manual
// approval, because their cashback cannot be computed yet.
async function sweep() {
  try {
    await db.query(
      `UPDATE orders SET status = 'available'
       WHERE status = 'holding' AND available_at <= now()`
    );
    const s = await getSettings();
    if (s.auto_approve_enabled === 'true') {
      const days = num(s.auto_approve_days, 7);
      const cutoff = new Date(Date.now() - days * 86400000);
      const olds = await db.all(
        `SELECT id, gross_commission FROM orders
         WHERE status = 'pending' AND gross_commission IS NOT NULL
         AND created_at <= $1`,
        [cutoff]
      );
      for (const o of olds) {
        const cashback = calcCustomerCashback(o.gross_commission, s);
        const hold = holdDaysFor(cashback, s);
        const availableAt = new Date(Date.now() + hold * 86400000);
        await db.query(
          `UPDATE orders
           SET status = 'holding', cashback = $2,
               gross_commission = $3,
               rate_share = $4, rate_tax = $5, rate_fee = $6,
               approved_at = now(),
               available_at = $7
           WHERE id = $1 AND status = 'pending'`,
          [
            o.id,
            cashback,
            o.gross_commission,
            num(s.customer_share, 80),
            num(s.tax_rate, 10),
            num(s.fee_rate, 5),
            availableAt,
          ]
        );
      }
    }
  } catch (e) {
    console.error('sweep error:', e.message);
  }
}

module.exports = { getSettings, getPublicSettings, setSetting, getWallet, sweep, num, calcCustomerCashback, commissionFactor, holdDaysFor };
