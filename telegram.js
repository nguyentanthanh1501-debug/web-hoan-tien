// telegram.js — Telegram GROUP bot for "Hoàn Tiền Mua Sắm Online".
//
// Why a group bot, not a 1-1 bot: Shopee only counts commission for
// links shared PUBLICLY. A link sent in a private message (Messenger /
// Zalo / Telegram 1-1) earns NO commission. So this bot works in the
// PUBLIC Telegram group: a customer pastes a product link into the
// group and the bot answers with the cashback link right there in the
// group (public), so Shopee records the commission.
//
// Telegram Bot API flow:
//   POST /webhook/telegram — updates from Telegram. Verified with the
//     secret token (header X-Telegram-Bot-Api-Secret-Token) when
//     TELEGRAM_WEBHOOK_SECRET is set. Answers 200 immediately and
//     processes the update asynchronously.
//   Only messages in group/supergroup chats are handled. Private 1-1
//     chats and channel posts are ignored on purpose (see above).
//   Messages with no link get NO reply (avoids spamming the group);
//     only links and the "xemhh" command are answered.
//
// Env vars (never hardcode, never commit):
//   TELEGRAM_BOT_TOKEN      — bot token from @BotFather.
//   TELEGRAM_WEBHOOK_SECRET — optional secret token set when calling
//                             setWebhook; Telegram sends it back in the
//                             X-Telegram-Bot-Api-Secret-Token header.
//
// The module is wired from server.js with a deps object so it reuses the
// exact conversion + reply formatting of /api/convert (shopee.js,
// getOrCreateShortLink, buildBotReply) instead of duplicating them.
const db = require('./db');

const MAX_LINKS_PER_MESSAGE = 5;

// The fetch implementation is swappable so tests can stub the Telegram
// Bot API (and short-link resolution) without touching the network.
let httpFetch = fetch;
function setHttpFetch(fn) { httpFetch = fn; }

const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;

function extractUrls(text) {
  return String(text || '').match(URL_RE) || [];
}

// Price + commission lookup (addlivetag Product Data API). Needs
// ADDLIVETAG_API_KEY in Railway Variables; without it returns null and
// the reply simply omits price/commission amounts.
async function fetchProductData(resolvedUrl) {
  const key = process.env.ADDLIVETAG_API_KEY || '';
  if (!key) return null;
  let itemId = '';
  try {
    const p = new URL(resolvedUrl).pathname;
    const m = p.match(/-i\.\d+\.(\d+)/) || p.match(/\/product\/\d+\/(\d+)/);
    if (m) itemId = m[1];
  } catch { /* ignore */ }
  if (!itemId) return null;
  try {
    const res = await httpFetch(
      `https://data.addlivetag.com/product-data/product-data.php?item_id=${itemId}`,
      { headers: { 'X-API-Key': key }, signal: AbortSignal.timeout(10000) }
    );
    const data = await res.json().catch(() => null);
    const info = data && data.productInfo;
    if (!info || !info.price) return null;
    return info;
  } catch {
    return null;
  }
}

function hostOf(urlStr) {
  try { return new URL(urlStr).hostname.toLowerCase(); } catch { return ''; }
}

function isShopeeHostName(host) {
  return /(^|\.)shopee\.vn$/i.test(host) ||
    /(^|\.)s\.shopee\.vn$/i.test(host) ||
    /(^|\.)vn\.shp\.ee$/i.test(host);
}

// Shopee video links — the bot only accepts product links, never video.
function isShopeeVideoHost(host) {
  return /^sv\.shopee\.vn$/i.test(host);
}

function isTikTokHostName(host) {
  return /(^|\.)tiktok\.com$/i.test(host) ||
    /(^|\.)vt\.tiktok\.com$/i.test(host);
}

// Short domains that must be resolved to the real URL first.
function isShortDomain(host) {
  return /(^|\.)s\.shopee\.vn$/i.test(host) ||
    /(^|\.)vn\.shp\.ee$/i.test(host) ||
    /(^|\.)vt\.tiktok\.com$/i.test(host) ||
    /(^|\.)tiktok\.com$/i.test(host);
}

// ---- TikTok Shop affiliate (Nguyễn: @pam68258) ----
// TikTok has no URL-stamping affiliate scheme like Shopee's, so the bot
// rebuilds the product link from the product ID + his identifiers, taken
// from his own share link (verified 08/12/2026):
//   https://vt.tiktok.com/ZS95QvnXGTXuy-XLzUV/
//     -> https://www.tiktok.com/view/product/1738534050123581307
//        ?u_code=EHM35B2HM7MK55&unique_id=pam68258&user_id=7450153653316879380
// NOTE: TikTok signs share links (checksum, encode_params, chain_key)
// which cannot be rebuilt — a constructed link MUST be verified with a
// real test purchase to confirm the commission is recorded in his
// TikTok affiliate report. If a test purchase does not appear there,
// TikTok links must be generated inside the TikTok app instead.
const TIKTOK_AFFILIATE = {
  u_code: 'EHM35B2HM7MK55',
  user_id: '7450153653316879380',
  unique_id: 'pam68258',
};

// Extract the TikTok Shop product ID from a resolved product URL.
// Forms seen in the wild:
//   /view/product/<id>            (standard product page)
//   /product/<id>                 (shop.tiktok.com form)
//   ?product_id=<id>              (query param)
//   ec_search_share_params JSON   ({"product_id":"<id>", ...})
// Returns the numeric ID string, or null when it cannot be read.
function extractTikTokProductId(urlStr) {
  let u;
  try { u = new URL(urlStr); } catch { return null; }
  const m = u.pathname.match(/\/product\/(\d+)/);
  if (m) return m[1];
  const pid = u.searchParams.get('product_id');
  if (pid && /^\d+$/.test(pid)) return pid;
  const ec = u.searchParams.get('ec_search_share_params');
  if (ec) {
    try {
      const obj = JSON.parse(ec);
      if (obj && /^\d+$/.test(String(obj.product_id))) return String(obj.product_id);
    } catch { /* not JSON — ignore */ }
  }
  return null;
}

// Build Nguyễn's TikTok Shop affiliate link for a product ID, using his
// identifiers (u_code / user_id / unique_id) plus the utm params from his
// own share link. See the NOTE above about verifying with a test purchase.
function buildTikTokAffiliateLink(productId) {
  const q = new URLSearchParams({
    u_code: TIKTOK_AFFILIATE.u_code,
    user_id: TIKTOK_AFFILIATE.user_id,
    unique_id: TIKTOK_AFFILIATE.unique_id,
    utm_campaign: 'client_share',
    utm_medium: 'ios',
    utm_source: 'copy',
  });
  return `https://www.tiktok.com/view/product/${productId}?${q.toString()}`;
}

// TikTok reply — same format as server.js buildBotReply, but with
// TikTok-specific anti-drop tips. buildBotReply is Shopee-flavoured
// (its first tip tells the customer to leave the Shopee app), so the
// TikTok wording lives here in the bot layer instead of server.js.
function buildTikTokReply({ title, shortUrl, estimate }) {
  const lines = ['Link hoàn tiền đây ạ ✨', title, shortUrl];
  if (estimate && estimate.amount) {
    lines.push(`💰 Hoàn tiền ước tính: ~${estimate.amount.toLocaleString('vi-VN')}đ`);
  } else if (estimate && estimate.ratePct) {
    lines.push(`💰 Hoàn tiền ước tính: ~${estimate.ratePct}% giá trị đơn`);
  } else {
    lines.push('💰 Hoàn tiền ước tính: sẽ chốt theo giá sau khi áp mã giảm giá');
  }
  lines.push(
    '🌟 Số tiền hoàn thực tế sẽ chốt theo giá sau khi áp mã giảm giá nha ạ.',
    '⚠️ Mẹo nhỏ để không bị rớt hoàn tiền:',
    '1️⃣ Làm sạch giỏ: Nếu đã có sẵn món này trong giỏ, nhớ xoá đi và thoát hẳn app TikTok trước khi bấm link.',
    '2️⃣ Mua liền tay: Bấm link → Thêm vào giỏ hoặc Mua ngay và thanh toán luôn (tránh lướt sang Live hay Video khác trước khi chốt đơn).'
  );
  return lines.join('\n');
}

// ---- Send one reply through the Telegram Bot API ----
async function sendMessage(chatId, text, replyToMessageId) {
  const token = process.env.TELEGRAM_BOT_TOKEN || '';
  if (!token) throw new Error('Chưa cấu hình TELEGRAM_BOT_TOKEN.');
  const body = { chat_id: chatId, text };
  if (replyToMessageId) body.reply_to_message_id = replyToMessageId;
  const res = await httpFetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`Telegram API HTTP ${res.status}: ${t.slice(0, 200)}`);
  }
  return res.json().catch(() => ({}));
}

// ---- One incoming group message ----
async function processUpdate(update, deps) {
  const msg = update && update.message;
  if (!msg) return null; // edited_message, channel_post, etc. — ignore
  const chat = msg.chat || {};
  if (chat.type !== 'group' && chat.type !== 'supergroup') {
    return null; // private 1-1 chats ignored on purpose (no commission)
  }
  if (msg.from && msg.from.is_bot) return null; // ignore the bot's own messages
  const text = String(msg.text || msg.caption || '').trim();
  if (!text) return null;

  const chatId = chat.id;
  const chatTitle = chat.title || '';
  const senderId = msg.from && msg.from.id != null ? String(msg.from.id) : '';
  let replies = [];

  if (text.toLowerCase() === 'xemhh') {
    // Reference rule: "xemhh" returns the fixed personal dashboard link.
    replies = [
      'Đây là link xem ví & đơn hàng của bạn ạ:\n' +
      deps.origin() + '/tai-khoan\n' +
      'Bạn lưu lại link này để xem tiền hoàn nhé. Rút tiền từ 20.000đ về ngân hàng / MoMo / ZaloPay ạ.',
    ];
  } else {
    const urls = extractUrls(text).slice(0, MAX_LINKS_PER_MESSAGE);
    if (urls.length === 0) {
      return null; // no link — stay silent, don't spam the group
    }
    const senderName = [msg.from && msg.from.first_name, msg.from && msg.from.last_name].filter(Boolean).join(' ');
    replies = await buildLinkReplies(urls, deps, { senderName });
    if (replies.length === 0) {
      replies = [
        'Mình chưa đổi được link này ạ. Bạn kiểm tra lại giúp mình nhé: link phải là link SẢN PHẨM trên Shopee hoặc TikTok Shop (bot không nhận link video). Bạn gửi lại link khác giúp mình nha!',
      ];
    }
  }

  for (const reply of replies) {
    try {
      await sendMessage(chatId, reply, msg.message_id);
    } catch (e) {
      console.error('telegram send error:', e.message);
    }
    try {
      await db.query(
        `INSERT INTO telegram_messages (chat_id, chat_title, sender_id, message_text, reply_text)
         VALUES ($1, $2, $3, $4, $5)`,
        [String(chatId), chatTitle, senderId, text, reply]
      );
    } catch (e) {
      console.error('telegram log error:', e.message);
    }
  }
  return replies;
}

// Build one bot reply per convertible link (reference rule: up to 5
// links per message, each answered separately).
async function buildLinkReplies(urls, deps, context = {}) {
  const out = [];
  const s = await deps.settings.getSettings();
  const affiliateId = s.affiliate_id || 'an_17332580339';
  const deals = await db.all('SELECT * FROM deals WHERE active = TRUE').catch(() => []);
  for (const raw of urls) {
    try {
      const host = hostOf(raw);
      if (!host) continue;
      if (isShopeeVideoHost(host)) continue; // no video links (sv.shopee.vn)
      let resolved = raw;
      if (isShortDomain(host)) {
        resolved = await deps.shopee.resolveUrl(raw);
      }
      if (isShopeeHostName(hostOf(resolved))) {
        const conv = await deps.shopee.convertShopeeLink(resolved, affiliateId);
        const deal = matchDeal(deals, conv.resolved_url);
        const title = deal ? deal.title : deps.productTitleFromUrl(conv.resolved_url);
        let estimate = null;
        if (deal && deal.cashback_percent != null) {
          const rate = Number(deal.cashback_percent);
          const factor = deps.settings.commissionFactor(s);
          if (deal.price) {
            estimate = { amount: Math.round(Number(deal.price) * rate / 100 * factor), ratePct: null };
          } else {
            estimate = { amount: null, ratePct: Number((rate * factor).toFixed(1)) };
          }
        }
        let price = deal && deal.price ? Number(deal.price) : null;
        let productTitle = title;
        if (!price) {
          const info = await fetchProductData(conv.resolved_url);
          if (info) {
            price = Number(info.price) || null;
            if (info.productName) productTitle = info.productName;
            if (info.commission) {
              const share = Number(s.customer_share ?? 80) / 100;
              estimate = { amount: Math.round(Number(info.commission) * share), ratePct: null };
            }
          }
        }
        const short = await deps.getOrCreateShortLink(conv.affiliate_url, productTitle);
        const shortUrl = deps.origin() + '/s/' + short.code;
        let hadOtherAffiliate = false;
        try {
          const ru = new URL(conv.resolved_url);
          const src = ru.searchParams.get('utm_source') || ru.searchParams.get('mmp_pid') || '';
          hadOtherAffiliate = !!src && src !== affiliateId;
        } catch { /* ignore */ }
        out.push(deps.buildBotReply({
          title: productTitle,
          shortUrl,
          estimate,
          senderName: context.senderName || '',
          hadOtherAffiliate,
          price,
        }));
      } else if (isTikTokHostName(hostOf(resolved))) {
        // TikTok Shop: rebuild Nguyễn's affiliate link from the product
        // ID + his identifiers (u_code / user_id / unique_id). Before
        // this fix the bot only shortened the customer's ORIGINAL link,
        // so orders bought through it were never recorded in his TikTok
        // affiliate report. When the product ID cannot be read, fall
        // back to the old behaviour (short link to the original URL).
        // NOTE: a constructed link still needs a real test purchase to
        // confirm TikTok records the commission (see TIKTOK_AFFILIATE).
        if (/\/video\//i.test(new URL(resolved).pathname)) continue; // video, not product
        const title = deps.productTitleFromUrl(resolved);
        const productId = extractTikTokProductId(resolved);
        const targetUrl = productId ? buildTikTokAffiliateLink(productId) : resolved;
        const short = await deps.getOrCreateShortLink(targetUrl, title);
        const shortUrl = deps.origin() + '/s/' + short.code;
        out.push(buildTikTokReply({ title, shortUrl, estimate: null }));
      }
      // Other hosts are ignored (not a Shopee/TikTok Shop product link).
    } catch (e) {
      console.error('telegram convert error:', raw, '—', e.message);
    }
  }
  return out;
}

function matchDeal(deals, resolvedUrl) {
  try {
    const p = new URL(resolvedUrl).pathname;
    return deals.find((d) => {
      try { return new URL(d.shopee_url).pathname === p; } catch { return false; }
    }) || null;
  } catch {
    return null;
  }
}

// ---- Webhook entry (POST /webhook/telegram) ----
function handleWebhook(req, res, deps) {
  // Verify the secret token when one is configured (Telegram sends it in
  // the X-Telegram-Bot-Api-Secret-Token header). No secret configured
  // means accept (webhook URL itself is unguessable enough for a small bot).
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET || '';
  if (secret) {
    const got = req.headers['x-telegram-bot-api-secret-token'] || '';
    if (got !== secret) return res.sendStatus(403);
  }
  // Answer immediately — Telegram retries slow webhooks.
  res.sendStatus(200);
  processUpdate(req.body || {}, deps).catch((e) =>
    console.error('telegram process error:', e.message)
  );
}

module.exports = {
  handleWebhook,
  processUpdate,
  setHttpFetch,
  // Exported for tests (telegram.test.js).
  buildLinkReplies,
  extractTikTokProductId,
  buildTikTokAffiliateLink,
  buildTikTokReply,
  fetchProductData,
};
