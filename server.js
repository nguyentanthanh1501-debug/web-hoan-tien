// server.js — Web Hoàn Tiền Shopee (standalone, Railway-ready).
const crypto = require('crypto');
const path = require('path');
const express = require('express');
const db = require('./db');
const settings = require('./settings');
const auth = require('./auth');
const shopee = require('./shopee');
const zalo = require('./zalo');
const messenger = require('./messenger');
const telegram = require('./telegram');
const zalobot = require('./zalobot');
const admin = require('./admin');
const views = require('./views');

const app = express();
const PORT = process.env.PORT || 3000;
const AVATARS_DIR = path.join(__dirname, 'public', 'avatars');

app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use('/avatars', express.static(AVATARS_DIR, { maxAge: '7d' }));
app.use('/seasonal', express.static(path.join(__dirname, 'public', 'seasonal'), { maxAge: '7d' }));

function parseCookies(req) {
  const out = {};
  const h = req.headers.cookie || '';
  h.split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > -1) {
      try {
        out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
      } catch {
        out[p.slice(0, i).trim()] = p.slice(i + 1).trim();
      }
    }
  });
  return out;
}

// Load the signed-in member (if any) on every request.
app.use(async (req, res, next) => {
  try {
    const cookies = parseCookies(req);
    req.user = await auth.getUserByToken(cookies[auth.SESSION_COOKIE]);
  } catch {
    req.user = null;
  }
  next();
});

const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

function apiError(res, status, message) {
  return res.status(status).json({ ok: false, error: message });
}

// ---------- Public pages ----------

app.get('/health', (req, res) => res.json({ ok: true }));

// Diagnostic: test outbound connectivity to Zalo's API from this server.
// Returns which step fails, so a "fetch failed" login can be diagnosed.
app.get('/api/diag-zalo', asyncHandler(async (req, res) => {
  const out = { node: process.version, time: new Date().toISOString(), checks: {} };
  const check = async (name, fn) => {
    const t0 = Date.now();
    try {
      const r = await fn();
      out.checks[name] = { ok: true, ms: Date.now() - t0, detail: r };
    } catch (e) {
      out.checks[name] = {
        ok: false,
        ms: Date.now() - t0,
        error: e.message,
        cause: e.cause ? (e.cause.code || e.cause.message) : null,
      };
    }
  };
  await check('dns_oauth', async () => {
    const dns = require('dns').promises;
    const a = await dns.lookup('oauth.zaloapp.com');
    return a.address + ' (family ' + a.family + ')';
  });
  await check('token_endpoint', async () => {
    const r = await fetch('https://oauth.zaloapp.com/v4/access_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'app_id=x&app_secret=y&code=z',
      signal: AbortSignal.timeout(20000),
    });
    const t = await r.text();
    return 'HTTP ' + r.status + ' ' + t.slice(0, 120);
  });
  await check('token_exchange', async () => {
    // Exercises the real login path (DoH-resolved edge IPs + https.request).
    // Fake credentials must fail at Zalo's API level — reaching that error
    // proves the transport works; a network error means login is broken.
    try {
      await zalo.exchangeCode('x', 'y', 'z');
      return 'unexpected success with fake credentials';
    } catch (e) {
      if (e.message.startsWith('Zalo không cấp được mã đăng nhập')) {
        return 'transport OK — Zalo API answered: ' + e.message.slice(0, 100);
      }
      throw e;
    }
  });
  await check('token_exchange_stored', async () => {
    // Same token exchange, but with the REAL stored App ID/Secret and a
    // fake code. If Zalo rejects only the fake code, the stored secret is
    // correct; if it rejects the secret, the stored secret is wrong.
    // (Never reveals the secret itself.)
    const s = await settings.getSettings();
    if (!s.zalo_app_id || !s.zalo_app_secret) throw new Error('Zalo App ID/Secret chưa được lưu trong Cài đặt.');
    try {
      await zalo.exchangeCode(s.zalo_app_id, s.zalo_app_secret, 'diag-fake-code-0000');
      return 'unexpected success with a fake code';
    } catch (e) {
      const m = e.message || '';
      if (/secret/i.test(m)) throw new Error('stored App Secret bị Zalo từ chối: ' + m.slice(0, 120));
      if (/grant/i.test(m)) throw new Error('grant_type problem: ' + m.slice(0, 120));
      if (/app.?id/i.test(m)) throw new Error('App ID problem: ' + m.slice(0, 120));
      return 'stored App ID + Secret được Zalo chấp nhận (chỉ mã giả bị từ chối): ' + m.slice(0, 120);
    }
  });
  await check('graph_endpoint', async () => {
    const r = await fetch('https://graph.zalo.me/v2.0/me?access_token=x&fields=id,name', {
      signal: AbortSignal.timeout(20000),
    });
    const t = await r.text();
    return 'HTTP ' + r.status + ' ' + t.slice(0, 120);
  });
  await check('doh_edge', async () => {
    const ips = await zalo.resolveEdgeIps();
    return ips.length ? ips.join(', ') : 'DoH returned no edge IPs';
  });
  res.json(out);
}));

// Zalo domain verification file (Zalo Platform requires this exact URL).
app.get('/zalo_verifierQyUx1kdH2oupfjuBzBTB8GEt_pdlmYrdCpSn.html', (req, res) => {
  res.type('html').send(`<!DOCTYPE html>
<html lang="en">

<head>
    <meta property="zalo-platform-site-verification" content="QyUx1kdH2oupfjuBzBTB8GEt_pdlmYrdCpSn" />
</head>

<body>
There Is No Limit To What You Can Accomplish Using Zalo!
</body>

</html>`);
});

// ---------- Facebook Messenger bot ----------
// Page "Hoàn Tiền Mua Sắm Online" (page_id 1525216294004060).
// GET verifies the webhook (Meta sends hub.mode/hub.verify_token/
// hub.challenge); POST receives message events and answers 200 at once.
function messengerDeps(req) {
  return {
    db,
    settings,
    shopee,
    getOrCreateShortLink,
    buildBotReply,
    productTitleFromUrl,
    origin: () => originOf(req),
  };
}

app.get('/webhook/messenger', messenger.verifyWebhook);
app.post('/webhook/messenger', (req, res) => messenger.handleWebhook(req, res, messengerDeps(req)));

// Admin: recent Messenger conversations (for follow-up on failed conversions).
app.get('/api/admin/messenger-messages', auth.requireAdmin, asyncHandler(async (req, res) => {
  const rows = await db.all('SELECT * FROM messenger_messages ORDER BY created_at DESC LIMIT 100');
  res.json({ ok: true, messages: rows });
}));

// ---------- Telegram group bot ----------
// Public Telegram group "Hoàn Tiền Mua Sắm Online": customers paste a
// product link into the GROUP and the bot answers there (public), so
// Shopee counts the commission. Private 1-1 chats are ignored on
// purpose — Shopee does NOT count commission for links sent privately.
app.post('/webhook/telegram', (req, res) => telegram.handleWebhook(req, res, messengerDeps(req)));

// ---------- Zalo group bot ----------
// Public Zalo group: customers @mention the bot with a product link,
// bot answers in the group (public). Private chats ignored (Shopee
// does not count commission for private links).
app.post('/webhook/zalo', (req, res) => zalobot.handleWebhook(req, res, messengerDeps(req)));
// Debug: env presence (booleans only) + last webhook event outcome.
app.get('/api/zalo-bot-status', (req, res) => res.json({ ok: true, ...zalobot.status() }));

// ---------- Telegram bot "Chuyên Viên Hành Chính mPlaza" ----------
// Admin bot for the mPlaza building: answers PRIVATE 1-1 chats (and
// groups, if added) with the registration-form link + instructions.
// Wired separately from the cashback group bot above — different token,
// different webhook, different purpose.
app.post('/webhook/telegram-admin', (req, res) => admin.handleWebhook(req, res, messengerDeps(req)));

// Admin: recent Telegram group messages.
app.get('/api/admin/telegram-messages', auth.requireAdmin, asyncHandler(async (req, res) => {
  const rows = await db.all('SELECT * FROM telegram_messages ORDER BY created_at DESC LIMIT 100');
  res.json({ ok: true, messages: rows });
}));

// ---------- Short links (/s/:code) + bot reply ----------
// The Zalo flow is primary: a customer pastes a Shopee link into the Zalo
// group and the bot replies with a short link. The short link lives here
// so clicks are counted and the full affiliate link stays hidden.
const SHORT_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

function originOf(req) {
  const base = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
  if (base) return base;
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
  return `${proto}://${req.get('host')}`;
}

function newShortCode() {
  return Array.from(crypto.randomBytes(7))
    .map((b) => SHORT_ALPHABET[b % SHORT_ALPHABET.length])
    .join('');
}

async function getOrCreateShortLink(affiliateUrl, title) {
  const existing = await db.one('SELECT * FROM short_links WHERE affiliate_url = $1', [affiliateUrl]);
  if (existing) {
    if (!existing.title && title) {
      await db.query('UPDATE short_links SET title = $2 WHERE code = $1', [existing.code, title]);
      existing.title = title;
    }
    return existing;
  }
  for (let i = 0; i < 5; i++) {
    const code = newShortCode();
    try {
      return await db.one(
        'INSERT INTO short_links (code, affiliate_url, title) VALUES ($1, $2, $3) RETURNING *',
        [code, affiliateUrl, title || '']
      );
    } catch (e) { /* code collision — retry */ }
  }
  throw new Error('Không tạo được link rút gọn lúc này.');
}

// Best-effort product title from a Shopee URL slug.
function productTitleFromUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    const seg = u.pathname.split('/').filter(Boolean).pop() || '';
    let decoded = seg;
    try { decoded = decodeURIComponent(seg); } catch { /* keep raw slug */ }
    const slug = decoded.split('-i.')[0].replace(/[-_]+/g, ' ').trim();
    if (!slug) return 'Sản phẩm Shopee';
    return slug;
  } catch {
    return 'Sản phẩm Shopee';
  }
}

// Bot reply format modelled on the Sổ Hoàn Tiền reference Nguyễn sent
// 19/12/2026. Price/commission lines only appear when real deal data is
// available — never invent a price or commission amount.
function buildBotReply({ title, shortUrl, estimate, senderName, hadOtherAffiliate, price }) {
  const lines = [];
  lines.push(senderName ? `Hi @${senderName}, link của bạn đây ✨` : 'Link hoàn tiền đây ạ ✨');
  if (hadOtherAffiliate) {
    lines.push('', '🔄 Link này đang gắn mã giới thiệu của người khác. Mình đã đổi sang link hoàn tiền cho bạn.');
  }
  lines.push('', `🛍️ ${title}`);
  if (price) {
    lines.push(`💵 Giá: ${Number(price).toLocaleString('vi-VN')}đ (chưa áp voucher)`);
  }
  lines.push('', '1️⃣ MUA THEO CÁCH THƯỜNG');
  if (estimate && estimate.amount) {
    lines.push(`🎁 Hoa hồng dự kiến: ${estimate.amount.toLocaleString('vi-VN')}đ`);
  } else if (estimate && estimate.ratePct) {
    lines.push(`🎁 Hoa hồng dự kiến: ~${estimate.ratePct}% giá trị đơn`);
  } else {
    lines.push('🎁 Hoa hồng dự kiến: sẽ chốt theo giá sau khi áp mã giảm giá');
  }
  lines.push(
    `👉 Mua tại đây: ${shortUrl}`,
    '',
    '👉 Số chính xác tính theo giá trị đơn sau khi sàn duyệt, xem trong mục Đơn (gõ đơn).',
    '',
    '📌 Nhớ: xoá giỏ trước, chờ 2–3 giây rồi bấm "Mua ngay".',
    '❌ Không xem live hoặc video trước/sau khi bấm link. Mỗi đơn một link mới.',
    '💬 Nhắn riêng cho bot: số dư • rút • thống kê • help'
  );
  return lines.join('\n');
}

app.get('/s/:code', asyncHandler(async (req, res) => {
  const link = await db.one('SELECT * FROM short_links WHERE code = $1', [req.params.code]);
  if (!link) return res.status(404).send('Link này không còn nữa. Bạn kiểm tra lại nhé.');
  await db.query('UPDATE short_links SET clicks = clicks + 1 WHERE code = $1', [link.code]).catch(() => {});
  res.redirect(link.affiliate_url);
}));

app.get('/quy-dinh', asyncHandler(async (req, res) => {
  const s = await settings.getPublicSettings();
  res.send(views.rulesPage({ settings: s, user: req.user }));
}));

app.get('/', asyncHandler(async (req, res) => {
  const s = await settings.getPublicSettings();
  const deals = await db.all(
    "SELECT * FROM deals WHERE active = TRUE ORDER BY created_at DESC"
  );
  const wallet = req.user ? await settings.getWallet(req.user.id) : null;
  res.send(views.homePage({ settings: s, deals, user: req.user, wallet }));
}));

app.get('/dang-nhap', asyncHandler(async (req, res) => {
  if (req.user) return res.redirect('/tai-khoan');
  const s = await settings.getPublicSettings();
  const tab = ['zalo', 'register', 'login'].includes(req.query.tab) ? req.query.tab : 'zalo';
  res.send(views.authPage({ settings: s, tab, error: req.query.error || '', msg: req.query.msg || '' }));
}));

app.get('/dang-xuat', asyncHandler(async (req, res) => {
  const cookies = parseCookies(req);
  await auth.destroySession(cookies[auth.SESSION_COOKIE]);
  auth.clearSessionCookie(res);
  res.redirect('/');
}));

// ---------- Zalo OAuth ----------

app.get('/auth/zalo', asyncHandler(async (req, res) => {
  const s = await settings.getSettings();
  if (!s.zalo_app_id || !s.zalo_app_secret) {
    return res.redirect('/dang-nhap?tab=zalo&error=' + encodeURIComponent('Đăng nhập bằng Zalo chưa được bật. Quản trị viên cần nhập App Secret trong mục Cài đặt.'));
  }
  const redirectUri = zalo.getCallbackUrl(req);
  const state = zalo.newState();
  await db.query(
    'INSERT INTO zalo_states (state, redirect_uri) VALUES ($1, $2)',
    [state, redirectUri]
  );
  // Clean up states older than 30 minutes.
  await db.query('DELETE FROM zalo_states WHERE created_at < $1', [
    new Date(Date.now() - 30 * 60000),
  ]).catch(() => {});
  res.redirect(zalo.buildAuthUrl(s.zalo_app_id, redirectUri, state));
}));

app.get('/auth/zalo/callback', asyncHandler(async (req, res) => {
  const { code, state } = req.query;
  const fail = (msg) => res.redirect('/dang-nhap?tab=zalo&error=' + encodeURIComponent(msg));
  if (!code || !state) return fail('Zalo không trả về mã đăng nhập.');
  const saved = await db.one('SELECT * FROM zalo_states WHERE state = $1', [state]);
  if (!saved) return fail('Phiên đăng nhập Zalo đã hết hạn. Bạn bấm đăng nhập lại nhé.');
  // Consume the state exactly once.
  await db.query('DELETE FROM zalo_states WHERE state = $1', [state]);
  const ageMin = (Date.now() - new Date(saved.created_at).getTime()) / 60000;
  if (ageMin > 30) return fail('Phiên đăng nhập Zalo đã hết hạn. Bạn bấm đăng nhập lại nhé.');
  try {
    const s = await settings.getSettings();
    const accessToken = await zalo.exchangeCode(s.zalo_app_id, s.zalo_app_secret, code);
    const profile = await zalo.getProfile(accessToken);
    const avatarUrl = await zalo.saveAvatar(profile.id, profile.avatar, AVATARS_DIR);

    let user = await db.one('SELECT * FROM users WHERE zalo_id = $1', [profile.id]);
    if (user) {
      user = await db.one(
        'UPDATE users SET name = $1, avatar_url = $2 WHERE id = $3 RETURNING *',
        [profile.name, avatarUrl || user.avatar_url, user.id]
      );
    } else {
      // A member that logged in with Zalo before (legacy) may already exist
      // by phone — link the Zalo id to that account when possible.
      user = await db.one(
        `INSERT INTO users (name, zalo_id, avatar_url)
         VALUES ($1, $2, $3) RETURNING *`,
        [profile.name, profile.id, avatarUrl]
      );
      // First account ever registered becomes the admin.
      const count = await db.one('SELECT COUNT(*)::int AS c FROM users');
      if (count.c === 1) {
        await db.query('UPDATE users SET is_admin = TRUE WHERE id = $1', [user.id]);
        user.is_admin = true;
      }
    }
    if (!user.is_active) return fail('Tài khoản của bạn đang bị khóa. Bạn liên hệ admin nhé.');
    const token = await auth.createSession(user.id);
    auth.setSessionCookie(res, token);
    res.redirect('/tai-khoan');
  } catch (e) {
    console.error('zalo callback error:', e.message, e.cause ? '| cause: ' + (e.cause.code || e.cause.message) : '');
    return fail('Đăng nhập Zalo thất bại: ' + e.message);
  }
}));

// ---------- Member account page ----------

app.get('/tai-khoan', asyncHandler(async (req, res) => {
  if (!req.user) return res.redirect('/dang-nhap');
  await settings.sweep();
  const s = await settings.getPublicSettings();
  const tab = req.query.tab || 'deal';
  const user = req.user;
  const wallet = await settings.getWallet(user.id);
  const deals = await db.all(
    "SELECT * FROM deals WHERE active = TRUE ORDER BY created_at DESC"
  );
  const orders = await db.all(
    `SELECT o.*, d.title AS deal_title FROM orders o
     LEFT JOIN deals d ON d.id = o.deal_id
     WHERE o.user_id = $1 ORDER BY o.created_at DESC`,
    [user.id]
  );
  const withdrawals = await db.all(
    'SELECT * FROM withdrawals WHERE user_id = $1 ORDER BY created_at DESC',
    [user.id]
  );
  let admin = null;
  if (user.is_admin && tab === 'quantri') {
    const ofilter = ['pending', 'approved', 'cancelled', 'all'].includes(req.query.ofilter)
      ? req.query.ofilter : 'pending';
    const orderWhere =
      ofilter === 'pending' ? "WHERE o.status = 'pending'"
      : ofilter === 'approved' ? "WHERE o.status IN ('holding','available','withdrawing','withdrawn')"
      : ofilter === 'cancelled' ? "WHERE o.status = 'cancelled'"
      : '';
    const stats = await (async () => {
      const q = async (sql) => {
        const r = await db.one(sql);
        return Number(Object.values(r)[0] || 0);
      };
      return {
        member_count: await q('SELECT COUNT(*)::bigint AS c FROM users'),
        pending_orders: await q("SELECT COUNT(*)::bigint AS c FROM orders WHERE status = 'pending'"),
        total_clicks: await q('SELECT COALESCE(SUM(clicks),0)::bigint AS c FROM deals'),
        pending_withdrawals: await q("SELECT COALESCE(SUM(amount),0)::bigint AS c FROM withdrawals WHERE status = 'pending'"),
        total_approved: await q("SELECT COALESCE(SUM(cashback),0)::bigint AS c FROM orders WHERE status IN ('holding','available','withdrawing','withdrawn')"),
        total_paid: await q("SELECT COALESCE(SUM(amount),0)::bigint AS c FROM withdrawals WHERE status = 'paid'"),
      };
    })();
    const adminOrders = await db.all(
      `SELECT o.*, u.name AS user_name, u.phone AS user_phone FROM orders o
       JOIN users u ON u.id = o.user_id ${orderWhere}
       ORDER BY o.created_at DESC LIMIT 200`
    );
    const adminWithdrawals = await db.all(
      `SELECT w.*, u.name AS user_name, u.phone AS user_phone FROM withdrawals w
       JOIN users u ON u.id = w.user_id
       ORDER BY w.created_at DESC LIMIT 200`
    );
    const adminDeals = await db.all('SELECT * FROM deals ORDER BY created_at DESC');
    const adminUsersRaw = await db.all(
      'SELECT id, name, phone, avatar_url, zalo_id, is_admin, is_active, created_at FROM users ORDER BY created_at ASC'
    );
    const userSums = await db.all(
      `SELECT user_id,
         COALESCE(SUM(CASE WHEN status = 'pending' THEN cashback ELSE 0 END),0)::bigint AS pending,
         COALESCE(SUM(CASE WHEN status = 'holding' AND available_at > now() THEN cashback ELSE 0 END),0)::bigint AS holding,
         COALESCE(SUM(CASE WHEN status IN ('available', 'withdrawing', 'withdrawn') OR (status = 'holding' AND available_at <= now()) THEN cashback ELSE 0 END),0)::bigint AS matured
       FROM orders GROUP BY user_id`
    );
    const sumsByUser = Object.fromEntries(userSums.map((r) => [r.user_id, r]));
    const adminUsers = adminUsersRaw.map((u) => ({
      ...u,
      pending: Number((sumsByUser[u.id] || {}).pending || 0),
      holding: Number((sumsByUser[u.id] || {}).holding || 0),
      matured: Number((sumsByUser[u.id] || {}).matured || 0),
    }));
    admin = {
      stats,
      orders: adminOrders,
      withdrawals: adminWithdrawals,
      deals: adminDeals,
      users: adminUsers,
      ofilter,
      callback_url: zalo.getCallbackUrl(req),
    };
  }
  res.send(views.accountPage({ user, settings: s, wallet, tab, orders, withdrawals, deals, admin }));
}));

// ---------- JSON API ----------

app.get('/api/site-info', asyncHandler(async (req, res) => {
  const s = await settings.getPublicSettings();
  const deals = await db.all(
    "SELECT * FROM deals WHERE active = TRUE ORDER BY created_at DESC"
  );
  res.json({ ok: true, ...s, deals });
}));

app.post('/api/convert', asyncHandler(async (req, res) => {
  const s = await settings.getSettings();
  try {
    const rawUrl = String(req.body.url || '').trim();
    // Lazada / TikTok Shop: no affiliate code for them yet, so the web
    // cannot convert their links. Say so clearly (and point TikTok users
    // to the Telegram group, where the bot handles TikTok links) instead
    // of a confusing "not a Shopee link" error.
    const platform = shopee.detectPlatform(rawUrl);
    if (platform === 'lazada') {
      return res.json({ ok: false, coming_soon: true, platform: 'lazada',
        error: 'Link Lazada đang được bổ sung — hiện tại web mới đổi được link Shopee. Bạn dán link Shopee nhé, Lazada sẽ hỗ trợ trong thời gian tới.' });
    }
    if (platform === 'tiktok') {
      return res.json({ ok: false, coming_soon: true, platform: 'tiktok',
        error: 'Link TikTok Shop đang được bổ sung trên web — bạn dán link này vào nhóm Telegram, bot sẽ trả link hoàn tiền cho bạn nhé.' });
    }
    const out = await shopee.convertShopeeLink(rawUrl, s.affiliate_id || 'an_17332580339');
    // Match a known deal by product path for title / rate / price.
    let deal = null;
    try {
      const p = new URL(out.resolved_url).pathname;
      const deals = await db.all('SELECT * FROM deals WHERE active = TRUE');
      deal = deals.find((d) => {
        try { return new URL(d.shopee_url).pathname === p; } catch { return false; }
      }) || null;
    } catch { /* ignore */ }
    const title = deal ? deal.title : productTitleFromUrl(out.resolved_url);
    const factor = settings.commissionFactor(s);
    // Optional price typed by the customer (they can see it on Shopee).
    // Only used when the matched deal has a rate but no stored price —
    // without a deal rate there is no honest way to estimate, so the
    // estimate stays empty and the UI explains why.
    const enteredPrice = Number(String(req.body.price || '').replace(/[^0-9]/g, ''));
    let estimate = null;
    if (deal && deal.cashback_percent != null) {
      const rate = Number(deal.cashback_percent);
      const dealPrice = Number(deal.price) > 0 ? Number(deal.price) : null;
      const usePrice = dealPrice != null ? dealPrice
        : (Number.isFinite(enteredPrice) && enteredPrice > 0 ? enteredPrice : null);
      if (usePrice != null) {
        estimate = {
          amount: Math.round(usePrice * rate / 100 * factor),
          ratePct: null,
          priceSource: dealPrice != null ? 'deal' : 'customer',
        };
      } else {
        estimate = { amount: null, ratePct: Number((rate * factor).toFixed(1)), priceSource: null };
      }
    }
    const short = await getOrCreateShortLink(out.affiliate_url, title);
    const shortUrl = originOf(req) + '/s/' + short.code;
    const reply_text = buildBotReply({ title, shortUrl, estimate });
    res.json({
      ok: true, ...out,
      short_url: shortUrl,
      short_code: short.code,
      product_title: title,
      estimate,
      reply_text,
    });
  } catch (e) {
    res.json({ ok: false, error: e.message });
  }
}));

app.post('/api/track-click', asyncHandler(async (req, res) => {
  const deal = await db.one('SELECT * FROM deals WHERE id = $1 AND active = TRUE', [Number(req.body.deal_id)]);
  if (!deal) return apiError(res, 404, 'Deal không còn nữa.');
  await db.query('UPDATE deals SET clicks = clicks + 1 WHERE id = $1', [deal.id]);
  res.json({ ok: true, affiliate_url: deal.affiliate_url });
}));

app.post('/api/register', asyncHandler(async (req, res) => {
  const name = String(req.body.name || '').trim();
  const phone = auth.normalizePhone(req.body.phone);
  const password = String(req.body.password || '');
  if (name.length < 2) return apiError(res, 400, 'Bạn nhập tên của mình nhé.');
  if (!/^\d{9,12}$/.test(phone)) return apiError(res, 400, 'Số điện thoại chưa đúng (tối thiểu 9 số).');
  if (password.length < 6) return apiError(res, 400, 'Mật khẩu tối thiểu 6 ký tự.');
  const existing = await db.one('SELECT id FROM users WHERE phone = $1', [phone]);
  if (existing) return apiError(res, 400, 'Số điện thoại này đã đăng ký rồi. Bạn đăng nhập nhé.');
  const count = await db.one('SELECT COUNT(*)::int AS c FROM users');
  const isAdmin = count.c === 0;
  const user = await db.one(
    'INSERT INTO users (name, phone, password_hash, is_admin) VALUES ($1, $2, $3, $4) RETURNING *',
    [name, phone, auth.hashPassword(password), isAdmin]
  );
  const token = await auth.createSession(user.id);
  auth.setSessionCookie(res, token);
  res.json({ ok: true, user: auth.publicUser(user) });
}));

app.post('/api/login', asyncHandler(async (req, res) => {
  const phone = auth.normalizePhone(req.body.phone);
  const password = String(req.body.password || '');
  const user = await db.one('SELECT * FROM users WHERE phone = $1', [phone]);
  if (!user) return apiError(res, 400, 'Số điện thoại hoặc mật khẩu chưa đúng.');
  if (!user.is_active) return apiError(res, 403, 'Tài khoản của bạn đang bị khóa. Bạn liên hệ admin nhé.');
  if (!auth.verifyPassword(password, user.password_hash)) {
    return apiError(res, 400, 'Số điện thoại hoặc mật khẩu chưa đúng.');
  }
  const token = await auth.createSession(user.id);
  auth.setSessionCookie(res, token);
  res.json({ ok: true, user: auth.publicUser(user) });
}));

// Legacy Zalo sign-in (type display name + phone, no password) — kept for
// accounts created before real Zalo OAuth existed.
app.post('/api/zalo-legacy', asyncHandler(async (req, res) => {
  const name = String(req.body.name || '').trim();
  const phone = auth.normalizePhone(req.body.phone);
  if (name.length < 2) return apiError(res, 400, 'Bạn nhập tên hiển thị trên Zalo nhé.');
  if (!/^\d{9,12}$/.test(phone)) return apiError(res, 400, 'Số điện thoại chưa đúng (tối thiểu 9 số).');
  let user = await db.one('SELECT * FROM users WHERE phone = $1', [phone]);
  if (!user) {
    const count = await db.one('SELECT COUNT(*)::int AS c FROM users');
    user = await db.one(
      'INSERT INTO users (name, phone, is_admin) VALUES ($1, $2, $3) RETURNING *',
      [name, phone, count.c === 0]
    );
  }
  if (!user.is_active) return apiError(res, 403, 'Tài khoản của bạn đang bị khóa. Bạn liên hệ admin nhé.');
  const token = await auth.createSession(user.id);
  auth.setSessionCookie(res, token);
  res.json({ ok: true, user: auth.publicUser(user) });
}));

app.get('/api/me', auth.requireAuth, (req, res) => {
  res.json({ ok: true, user: auth.publicUser(req.user) });
});

app.get('/api/wallet', auth.requireAuth, asyncHandler(async (req, res) => {
  await settings.sweep();
  const wallet = await settings.getWallet(req.user.id);
  res.json({ ok: true, wallet });
}));

app.get('/api/orders', auth.requireAuth, asyncHandler(async (req, res) => {
  await settings.sweep();
  const orders = await db.all(
    `SELECT o.*, d.title AS deal_title FROM orders o
     LEFT JOIN deals d ON d.id = o.deal_id
     WHERE o.user_id = $1 ORDER BY o.created_at DESC`,
    [req.user.id]
  );
  res.json({ ok: true, orders });
}));

app.post('/api/estimate-cashback', auth.requireAuth, asyncHandler(async (req, res) => {
  const productUrl = String(req.body.product_url || '').trim();
  const total = Math.floor(Number(req.body.total));
  if (!productUrl || !Number.isFinite(total) || total < 1000) {
    return res.json({ ok: true, cashback: null });
  }
  const s = await settings.getSettings();
  try {
    const conv = await shopee.convertShopeeLink(productUrl, s.affiliate_id || 'an_17332580339');
    const info = await telegram.fetchProductData(conv.resolved_url);
    if (!info || !info.commission) return res.json({ ok: true, cashback: null });
    const price = Number(info.price) || 0;
    const gross = Math.round(Number(info.commission) * (price > 0 ? total / price : 1));
    return res.json({ ok: true, cashback: settings.calcCustomerCashback(gross, s), gross_commission: gross });
  } catch {
    return res.json({ ok: true, cashback: null });
  }
}));

app.post('/api/orders', auth.requireAuth, asyncHandler(async (req, res) => {
  const orderCode = String(req.body.order_code || '').trim().toUpperCase();
  const total = Math.floor(Number(req.body.total));
  if (!orderCode) return apiError(res, 400, 'Bạn nhập mã đơn hàng Shopee nhé.');
  if (!Number.isFinite(total) || total < 1000) {
    return apiError(res, 400, 'Tổng tiền đơn chưa đúng (tối thiểu 1.000đ).');
  }
  const dup = await db.one('SELECT id FROM orders WHERE UPPER(order_code) = $1', [orderCode]);
  if (dup) return apiError(res, 400, 'Mã đơn hàng này đã được gửi rồi, bạn kiểm tra lại nhé.');
  const s = await settings.getSettings();
  // No fixed cashback rate: the customer cashback is only known once the
  // admin enters the gross commission from the Shopee affiliate report.
  // Store 0 for now; the estimate below is only a preview.
  let dealId = null;
  let estimate = null;
  if (req.body.deal_id) {
    const deal = await db.one('SELECT * FROM deals WHERE id = $1 AND active = TRUE', [Number(req.body.deal_id)]);
    if (!deal) return apiError(res, 400, 'Deal này không còn nữa.');
    dealId = deal.id;
    if (deal.cashback_percent != null) {
      const rate = Number(deal.cashback_percent);
      const factor = settings.commissionFactor(s);
      estimate = {
        amount: Math.round(total * rate / 100 * factor),
        ratePct: Number((rate * factor).toFixed(1)),
      };
    }
  }
  const productUrl = String(req.body.product_url || '').trim();
  let grossEstimate = null;
  if (productUrl) {
    try {
      const conv = await shopee.convertShopeeLink(productUrl, s.affiliate_id || 'an_17332580339');
      const info = await telegram.fetchProductData(conv.resolved_url);
      if (info && info.commission) {
        const price = Number(info.price) || 0;
        grossEstimate = Math.round(Number(info.commission) * (price > 0 ? total / price : 1));
        estimate = { amount: settings.calcCustomerCashback(grossEstimate, s), ratePct: null };
      }
    } catch { /* keep manual approval path */ }
  }
  const order = await db.one(
    `INSERT INTO orders (user_id, order_code, total, cashback, deal_id, product_url, gross_commission)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [req.user.id, orderCode, total, estimate ? estimate.amount : 0, dealId, productUrl || null, grossEstimate]
  );
  res.json({
    ok: true,
    order,
    estimated_cashback: estimate ? estimate.amount : null,
    estimate_note: estimate
      ? `Tiền hoàn ước tính ~${estimate.amount.toLocaleString('vi-VN')}đ (bạn nhận 80% hoa hồng sau thuế + phí). Admin sẽ đối chiếu báo cáo affiliate Shopee rồi duyệt đơn.`
      : 'Tiền hoàn sẽ được chốt sau khi admin đối chiếu báo cáo affiliate Shopee (bạn nhận 80% hoa hồng sau thuế + phí).',
  });
}));

app.post('/api/orders/product-link', auth.requireAuth, asyncHandler(async (req, res) => {
  const id = Number(req.body.id);
  const productUrl = String(req.body.product_url || '').trim();
  if (!productUrl) return apiError(res, 400, 'Bạn dán link sản phẩm Shopee nhé.');
  const order = await db.one('SELECT * FROM orders WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  if (!order) return apiError(res, 404, 'Không tìm thấy đơn này.');
  if (order.status !== 'pending') return apiError(res, 400, 'Đơn này đã được xử lý rồi.');
  const s = await settings.getSettings();
  const conv = await shopee.convertShopeeLink(productUrl, s.affiliate_id || 'an_17332580339');
  const info = await telegram.fetchProductData(conv.resolved_url);
  if (!info || !info.commission) return apiError(res, 400, 'Web chưa tra được hoa hồng của sản phẩm này, admin sẽ đối chiếu giúp bạn nhé.');
  const price = Number(info.price) || 0;
  const gross = Math.round(Number(info.commission) * (price > 0 ? Number(order.total) / price : 1));
  const cashback = settings.calcCustomerCashback(gross, s);
  await db.query('UPDATE orders SET product_url = $2, gross_commission = $3, cashback = $4 WHERE id = $1', [id, productUrl, gross, cashback]);
  res.json({ ok: true, cashback });
}));

app.get('/api/withdrawals', auth.requireAuth, asyncHandler(async (req, res) => {
  const rows = await db.all(
    'SELECT * FROM withdrawals WHERE user_id = $1 ORDER BY created_at DESC',
    [req.user.id]
  );
  res.json({ ok: true, withdrawals: rows });
}));

app.post('/api/withdrawals', auth.requireAuth, asyncHandler(async (req, res) => {
  const s = await settings.getSettings();
  const minW = settings.num(s.min_withdrawal, 20000);
  const method = String(req.body.method || '');
  const accountName = String(req.body.account_name || '').trim();
  const accountNumber = String(req.body.account_number || '').trim();
  const bankName = String(req.body.bank_name || '').trim();
  if (!['bank', 'momo', 'zalopay'].includes(method)) {
    return apiError(res, 400, 'Bạn chọn cách nhận tiền nhé.');
  }
  if (!accountName || !accountNumber) {
    return apiError(res, 400, 'Bạn nhập tên chủ tài khoản và số tài khoản / SĐT ví nhé.');
  }
  if (method === 'bank' && !bankName) {
    return apiError(res, 400, 'Bạn nhập tên ngân hàng nhé.');
  }
  await settings.sweep();
  const wallet = await settings.getWallet(req.user.id);
  const pendingWd = await db.one(
    "SELECT id FROM withdrawals WHERE user_id = $1 AND status = 'pending' LIMIT 1",
    [req.user.id]
  );
  if (pendingWd) {
    return apiError(res, 400, 'Bạn đang có 1 yêu cầu rút chờ xử lý. Vui lòng chờ admin xử lý xong rồi gửi yêu cầu mới nhé.');
  }
  // Rule: no partial withdrawals — every request withdraws the FULL
  // available balance, minus any open debt (returned orders).
  const payout = Math.max(0, wallet.available - wallet.debt);
  if (payout < minW) {
    if (wallet.debt > 0) {
      return apiError(res, 400, `Sau khi trừ nợ ${wallet.debt.toLocaleString('vi-VN')}đ (do trả hàng/huỷ đơn), số tiền thực nhận của bạn là ${payout.toLocaleString('vi-VN')}đ, chưa đủ mức rút tối thiểu ${minW.toLocaleString('vi-VN')}đ.`);
    }
    return apiError(res, 400, `Số dư khả dụng của bạn chỉ còn ${wallet.available.toLocaleString('vi-VN')}đ, chưa đủ mức rút tối thiểu ${minW.toLocaleString('vi-VN')}đ.`);
  }
  const wd = await db.one(
    `INSERT INTO withdrawals (user_id, amount, debt_deducted, method, account_name, account_number, bank_name)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [req.user.id, payout, wallet.debt, method, accountName, accountNumber, bankName]
  );
  // Mark the currently available orders as part of this withdrawal.
  await db.query(
    `UPDATE orders SET status = 'withdrawing', withdrawal_id = $2
     WHERE user_id = $1 AND status = 'available'`,
    [req.user.id, wd.id]
  );
  // Settle open debts against this withdrawal.
  if (wallet.debt > 0) {
    await db.query(
      `UPDATE debts SET status = 'deducted', withdrawal_id = $2
       WHERE user_id = $1 AND status = 'open'`,
      [req.user.id, wd.id]
    );
  }
  res.json({ ok: true, withdrawal: wd });
}));

app.post('/api/profile', auth.requireAuth, asyncHandler(async (req, res) => {
  const name = String(req.body.name || '').trim();
  const phone = auth.normalizePhone(req.body.phone);
  if (name.length < 2) return apiError(res, 400, 'Bạn nhập tên của mình nhé.');
  if (phone && !/^\d{9,12}$/.test(phone)) {
    return apiError(res, 400, 'Số điện thoại chưa đúng (tối thiểu 9 số).');
  }
  if (phone) {
    const clash = await db.one(
      'SELECT id FROM users WHERE phone = $1 AND id <> $2',
      [phone, req.user.id]
    );
    if (clash) return apiError(res, 400, 'Số điện thoại này đã dùng cho tài khoản khác.');
  }
  const user = await db.one(
    'UPDATE users SET name = $1, phone = $2 WHERE id = $3 RETURNING *',
    [name, phone || null, req.user.id]
  );
  res.json({ ok: true, user: auth.publicUser(user) });
}));

app.post('/api/change-password', auth.requireAuth, asyncHandler(async (req, res) => {
  const current = String(req.body.current || '');
  const next = String(req.body.next || '');
  if (!auth.verifyPassword(current, req.user.password_hash)) {
    return apiError(res, 400, 'Mật khẩu hiện tại chưa đúng.');
  }
  if (next.length < 6) return apiError(res, 400, 'Mật khẩu mới tối thiểu 6 ký tự.');
  await db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [
    auth.hashPassword(next),
    req.user.id,
  ]);
  res.json({ ok: true });
}));

// ---------- Admin API ----------

app.get('/api/admin/stats', auth.requireAdmin, asyncHandler(async (req, res) => {
  const q = async (sql) => {
    const r = await db.one(sql);
    return Number(Object.values(r)[0] || 0);
  };
  const stats = {
    member_count: await q('SELECT COUNT(*)::bigint AS c FROM users'),
    pending_orders: await q("SELECT COUNT(*)::bigint AS c FROM orders WHERE status = 'pending'"),
    total_clicks: await q('SELECT COALESCE(SUM(clicks),0)::bigint AS c FROM deals'),
    pending_withdrawals: await q("SELECT COALESCE(SUM(amount),0)::bigint AS c FROM withdrawals WHERE status = 'pending'"),
    total_approved: await q("SELECT COALESCE(SUM(cashback),0)::bigint AS c FROM orders WHERE status IN ('holding','available')"),
    total_paid: await q("SELECT COALESCE(SUM(amount),0)::bigint AS c FROM withdrawals WHERE status = 'paid'"),
  };
  res.json({ ok: true, stats });
}));

app.get('/api/admin/orders', auth.requireAdmin, asyncHandler(async (req, res) => {
  const filter = req.query.filter || 'pending';
  const where =
    filter === 'approved' ? "WHERE o.status IN ('holding','available','withdrawing','withdrawn')"
    : filter === 'cancelled' ? "WHERE o.status = 'cancelled'"
    : filter === 'all' ? ''
    : "WHERE o.status = 'pending'";
  const rows = await db.all(
    `SELECT o.*, u.name AS user_name, u.phone AS user_phone FROM orders o
     JOIN users u ON u.id = o.user_id ${where} ORDER BY o.created_at DESC LIMIT 200`
  );
  res.json({ ok: true, orders: rows });
}));

app.post('/api/admin/decide-order', auth.requireAdmin, asyncHandler(async (req, res) => {
  const id = Number(req.body.id);
  const approve = req.body.approve === true;
  const reason = String(req.body.reason || '').trim();
  const order = await db.one('SELECT * FROM orders WHERE id = $1', [id]);
  if (!order) return apiError(res, 404, 'Không tìm thấy đơn này.');
  if (order.status !== 'pending') return apiError(res, 400, 'Đơn này đã được xử lý rồi.');
  if (approve) {
    const s = await settings.getSettings();
    const gross = Number(req.body.gross_commission);
    const cbOverride = Number(req.body.cashback);
    let cashback;
    let grossVal = null;
    if (Number.isFinite(gross) && gross > 0) {
      // Normal path: gross commission from the Shopee affiliate report.
      // Customer cashback = gross x (1 - tax) x (1 - fee) x customer_share.
      grossVal = Math.floor(gross);
      cashback = settings.calcCustomerCashback(grossVal, s);
    } else if (order.gross_commission && Number(order.gross_commission) > 0) {
      grossVal = Math.floor(Number(order.gross_commission));
      cashback = settings.calcCustomerCashback(grossVal, s);
    } else if (Number.isFinite(cbOverride) && cbOverride > 0) {
      // Fallback: admin sets the customer cashback directly.
      cashback = Math.floor(cbOverride);
    } else {
      return apiError(res, 400, 'Bạn nhập hoa hồng gốc từ sàn (xem báo cáo affiliate Shopee) hoặc số tiền hoàn cho khách nhé.');
    }
    // Rates are locked at approval time; later setting changes do not
    // affect recorded orders. Large orders are held extra days.
    const hold = settings.holdDaysFor(cashback, s);
    const availableAt = new Date(Date.now() + hold * 86400000);
    await db.query(
      `UPDATE orders SET status = 'holding', cashback = $2, gross_commission = $3,
         rate_share = $4, rate_tax = $5, rate_fee = $6,
         approved_at = now(), available_at = $7 WHERE id = $1`,
      [
        id, cashback, grossVal,
        settings.num(s.customer_share, 80),
        settings.num(s.tax_rate, 10),
        settings.num(s.fee_rate, 5),
        availableAt,
      ]
    );
    res.json({ ok: true, cashback, hold_days: hold });
  } else {
    await db.query(
      "UPDATE orders SET status = 'cancelled', cancel_reason = $2 WHERE id = $1",
      [id, reason || 'Không hợp lệ']
    );
    res.json({ ok: true });
  }
}));

// Admin adds the product link to a pending order (customer forgot it)
// and the web recalculates the estimated cashback automatically.
app.post('/api/admin/order-link', auth.requireAdmin, asyncHandler(async (req, res) => {
  const id = Number(req.body.id);
  const productUrl = String(req.body.product_url || '').trim();
  if (!productUrl) return apiError(res, 400, 'Bạn dán link sản phẩm Shopee nhé.');
  const order = await db.one('SELECT * FROM orders WHERE id = $1', [id]);
  if (!order) return apiError(res, 404, 'Không tìm thấy đơn này.');
  if (order.status !== 'pending') return apiError(res, 400, 'Đơn này đã được xử lý rồi.');
  const s = await settings.getSettings();
  const conv = await shopee.convertShopeeLink(productUrl, s.affiliate_id || 'an_17332580339');
  const info = await telegram.fetchProductData(conv.resolved_url);
  if (!info || !info.commission) {
    return apiError(res, 400, 'Web chưa tra được hoa hồng của sản phẩm này. Anh kiểm tra lại link hoặc nhập hoa hồng gốc khi duyệt đơn nhé.');
  }
  const price = Number(info.price) || 0;
  const gross = Math.round(Number(info.commission) * (price > 0 ? Number(order.total) / price : 1));
  const cashback = settings.calcCustomerCashback(gross, s);
  await db.query(
    'UPDATE orders SET product_url = $2, gross_commission = $3, cashback = $4 WHERE id = $1',
    [id, productUrl, gross, cashback]
  );
  res.json({ ok: true, gross_commission: gross, cashback });
}));

// Cancel an already approved/paid order (return / cancellation).
// - pending/holding/available: just cancel, no debt (money never left).
// - withdrawing: blocked — settle the pending withdrawal first.
// - withdrawn: money was already paid out, so the amount becomes a debt
//   (customer does NOT pay it back; it is auto-deducted on next withdrawal).
app.post('/api/admin/cancel-order', auth.requireAdmin, asyncHandler(async (req, res) => {
  const id = Number(req.body.id);
  const reason = String(req.body.reason || '').trim() || 'Khách trả hàng / huỷ đơn';
  const order = await db.one('SELECT * FROM orders WHERE id = $1', [id]);
  if (!order) return apiError(res, 404, 'Không tìm thấy đơn này.');
  if (order.status === 'cancelled') return apiError(res, 400, 'Đơn này đã huỷ rồi.');
  if (order.status === 'withdrawing') {
    return apiError(res, 400, 'Đơn đang nằm trong yêu cầu rút chờ xử lý — xử lý yêu cầu rút trước rồi mới huỷ đơn.');
  }
  await db.query(
    "UPDATE orders SET status = 'cancelled', cancel_reason = $2 WHERE id = $1",
    [id, reason]
  );
  if (order.status === 'withdrawn') {
    await db.query(
      'INSERT INTO debts (user_id, order_id, amount, reason) VALUES ($1, $2, $3, $4)',
      [order.user_id, order.id, order.cashback, reason]
    );
    return res.json({ ok: true, debt: order.cashback });
  }
  res.json({ ok: true });
}));

app.get('/api/admin/withdrawals', auth.requireAdmin, asyncHandler(async (req, res) => {
  const rows = await db.all(
    `SELECT w.*, u.name AS user_name, u.phone AS user_phone FROM withdrawals w
     JOIN users u ON u.id = w.user_id ORDER BY w.created_at DESC LIMIT 200`
  );
  res.json({ ok: true, withdrawals: rows });
}));

app.post('/api/admin/decide-withdrawal', auth.requireAdmin, asyncHandler(async (req, res) => {
  const id = Number(req.body.id);
  const paid = req.body.paid === true;
  const note = String(req.body.note || '').trim();
  const wd = await db.one('SELECT * FROM withdrawals WHERE id = $1', [id]);
  if (!wd) return apiError(res, 404, 'Không tìm thấy yêu cầu này.');
  if (wd.status !== 'pending') return apiError(res, 400, 'Yêu cầu này đã được xử lý rồi.');
  await db.query(
    "UPDATE withdrawals SET status = $2, note = $3, processed_at = now() WHERE id = $1",
    [id, paid ? 'paid' : 'rejected', note || null]
  );
  if (paid) {
    await db.query(
      "UPDATE orders SET status = 'withdrawn' WHERE withdrawal_id = $1 AND status = 'withdrawing'",
      [id]
    );
  } else {
    await db.query(
      "UPDATE orders SET status = 'available', withdrawal_id = NULL WHERE withdrawal_id = $1 AND status = 'withdrawing'",
      [id]
    );
    await db.query(
      "UPDATE debts SET status = 'open', withdrawal_id = NULL WHERE withdrawal_id = $1 AND status = 'deducted'",
      [id]
    );
  }
  res.json({ ok: true });
}));

app.post('/api/admin/deals', auth.requireAdmin, asyncHandler(async (req, res) => {
  const title = String(req.body.title || '').trim();
  const shopeeUrl = String(req.body.shopee_url || '').trim();
  const imageUrl = String(req.body.image_url || '').trim();
  const rate = req.body.cashback_percent === null || req.body.cashback_percent === '' || req.body.cashback_percent === undefined
    ? null : Number(req.body.cashback_percent);
  const price = req.body.price === null || req.body.price === '' || req.body.price === undefined
    ? null : Math.floor(Number(req.body.price));
  if (price !== null && (!Number.isFinite(price) || price < 0)) {
    return apiError(res, 400, 'Giá sản phẩm chưa đúng.');
  }
  if (!title) return apiError(res, 400, 'Bạn nhập tiêu đề deal nhé.');
  const s = await settings.getSettings();
  let affiliateUrl = String(req.body.affiliate_url || '').trim();
  if (!affiliateUrl) {
    try {
      affiliateUrl = (await shopee.convertShopeeLink(shopeeUrl, s.affiliate_id || 'an_17332580339')).affiliate_url;
    } catch (e) {
      return apiError(res, 400, e.message);
    }
  }
  const deal = await db.one(
    `INSERT INTO deals (title, shopee_url, affiliate_url, image_url, cashback_percent, price)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [title, shopeeUrl, affiliateUrl, imageUrl, rate, price]
  );
  res.json({ ok: true, deal });
}));

app.post('/api/admin/delete-deal', auth.requireAdmin, asyncHandler(async (req, res) => {
  await db.query('DELETE FROM deals WHERE id = $1', [Number(req.body.id)]);
  res.json({ ok: true });
}));

app.get('/api/admin/users', auth.requireAdmin, asyncHandler(async (req, res) => {
  const users = await db.all(
    'SELECT id, name, phone, avatar_url, zalo_id, is_admin, is_active, created_at FROM users ORDER BY created_at ASC'
  );
  const sums = await db.all(
    `SELECT user_id,
       COALESCE(SUM(CASE WHEN status = 'pending' THEN cashback ELSE 0 END),0)::bigint AS pending,
       COALESCE(SUM(CASE WHEN status = 'holding' AND available_at > now() THEN cashback ELSE 0 END),0)::bigint AS holding,
       COALESCE(SUM(CASE WHEN status IN ('available', 'withdrawing', 'withdrawn') OR (status = 'holding' AND available_at <= now()) THEN cashback ELSE 0 END),0)::bigint AS matured
     FROM orders GROUP BY user_id`
  );
  const byUser = Object.fromEntries(sums.map((r) => [r.user_id, r]));
  res.json({
    ok: true,
    users: users.map((u) => ({
      ...u,
      pending: Number((byUser[u.id] || {}).pending || 0),
      holding: Number((byUser[u.id] || {}).holding || 0),
      matured: Number((byUser[u.id] || {}).matured || 0),
    })),
  });
}));

app.post('/api/admin/set-user-active', auth.requireAdmin, asyncHandler(async (req, res) => {
  const id = Number(req.body.id);
  const active = req.body.active === true;
  const target = await db.one('SELECT * FROM users WHERE id = $1', [id]);
  if (!target) return apiError(res, 404, 'Không tìm thấy thành viên này.');
  if (target.is_admin && !active) return apiError(res, 400, 'Không khóa được tài khoản quản trị.');
  await db.query('UPDATE users SET is_active = $2 WHERE id = $1', [id, active]);
  res.json({ ok: true });
}));

app.post('/api/admin/reset-user-password', auth.requireAdmin, asyncHandler(async (req, res) => {
  const id = Number(req.body.id);
  const password = String(req.body.password || '');
  if (password.length < 6) return apiError(res, 400, 'Mật khẩu mới tối thiểu 6 ký tự.');
  const target = await db.one('SELECT * FROM users WHERE id = $1', [id]);
  if (!target) return apiError(res, 404, 'Không tìm thấy thành viên này.');
  await db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [auth.hashPassword(password), id]);
  res.json({ ok: true });
}));

app.get('/api/admin/settings', auth.requireAdmin, asyncHandler(async (req, res) => {
  const s = await settings.getPublicSettings();
  res.json({ ok: true, settings: s, callback_url: zalo.getCallbackUrl(req) });
}));

app.post('/api/admin/settings', auth.requireAdmin, asyncHandler(async (req, res) => {
  const allowed = [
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
  for (const key of allowed) {
    if (req.body[key] !== undefined) {
      await settings.setSetting(key, String(req.body[key]));
    }
  }
  // App Secret: only update when a non-empty value is sent. A blank value
  // keeps the stored secret. It is never returned to the client.
  if (req.body.zalo_app_secret && String(req.body.zalo_app_secret).trim()) {
    await settings.setSetting('zalo_app_secret', String(req.body.zalo_app_secret).trim());
  }
  res.json({ ok: true });
}));

// ---------- Errors & boot ----------

app.use((err, req, res, next) => {
  console.error(err);
  if (req.path.startsWith('/api/')) {
    return res.status(500).json({ ok: false, error: 'Có lỗi xảy ra, bạn thử lại sau nhé.' });
  }
  res.status(500).send('Có lỗi xảy ra, bạn thử lại sau nhé.');
});

async function main() {
  // Postgres may still be starting when this service boots — retry the
  // DB init instead of exiting on the first failure.
  let lastErr;
  for (let attempt = 1; attempt <= 12; attempt++) {
    try {
      await db.init();
      lastErr = null;
      break;
    } catch (e) {
      lastErr = e;
      console.error(`Khởi tạo DB lần ${attempt} thất bại, thử lại sau 5s:`, e.message);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
  if (lastErr) throw lastErr;
  if (process.env.ADMIN_RESET_PHONE && process.env.ADMIN_RESET_PASSWORD) {
    const phone = process.env.ADMIN_RESET_PHONE.trim();
    const hash = auth.hashPassword(process.env.ADMIN_RESET_PASSWORD);
    const existing = await db.one('SELECT id FROM users WHERE phone = $1', [phone]);
    if (existing) {
      await db.query('UPDATE users SET password_hash = $1, is_admin = TRUE, is_active = TRUE WHERE id = $2', [hash, existing.id]);
    } else {
      await db.query('INSERT INTO users (name, phone, password_hash, is_admin) VALUES ($1, $2, $3, TRUE)', ['Admin', phone, hash]);
    }
    console.log('Đã đặt lại tài khoản admin từ biến môi trường.');
  }
  await settings.sweep();
  setInterval(() => settings.sweep(), 5 * 60 * 1000);
  app.listen(PORT, () => {
    console.log(`Web Hoàn Tiền Shopee đang chạy ở cổng ${PORT}`);
    console.log(`DATABASE_URL: ${process.env.DATABASE_URL ? 'Postgres (Railway)' : 'in-memory (local dev)'}`);
    console.log(`Messenger bot: ${process.env.MESSENGER_PAGE_ACCESS_TOKEN ? 'đã cấu hình token' : 'CHƯA cấu hình MESSENGER_PAGE_ACCESS_TOKEN'}`);
    console.log(`Telegram bot: ${process.env.TELEGRAM_BOT_TOKEN ? 'đã cấu hình token' : 'CHƯA cấu hình TELEGRAM_BOT_TOKEN'}`);
    console.log(`Bot Hành chính mPlaza: ${process.env.TELEGRAM_ADMIN_BOT_TOKEN ? 'đã cấu hình token' : 'CHƯA cấu hình TELEGRAM_ADMIN_BOT_TOKEN'}`);
  });
}

main().catch((e) => {
  console.error('Không khởi động được:', e);
  process.exit(1);
});
