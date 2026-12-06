// messenger.js — Facebook Messenger auto-reply bot for Page
// "Hoàn Tiền Mua Sắm Online" (page_id 1525216294004060).
//
// Meta flow:
//   GET  /webhook/messenger — webhook verification (hub.mode /
//                              hub.verify_token / hub.challenge).
//   POST /webhook/messenger — message events from the Page. The handler
//                              answers 200 immediately and processes the
//                              message asynchronously (Meta retries and
//                              times out slow webhooks).
//
// Env vars (never hardcode, never commit):
//   MESSENGER_VERIFY_TOKEN      — the Verify Token set in the Meta App
//                                 Dashboard (must match the Callback URL
//                                 setup exactly).
//   MESSENGER_PAGE_ACCESS_TOKEN — Page access token for the Page.
//                                 Generated in Meta App Dashboard →
//                                 Messenger → Access Tokens.
//
// The module is wired from server.js with a deps object so it reuses the
// exact conversion + reply formatting of /api/convert (shopee.js,
// getOrCreateShortLink, buildBotReply) instead of duplicating them.
const db = require('./db');

const GRAPH_API_VERSION = 'v21.0';
const MAX_LINKS_PER_MESSAGE = 5;
const PAGE_ID = '1525216294004060';

// The fetch implementation is swappable so tests can stub the Graph API
// (and short-link resolution) without touching the network.
let httpFetch = fetch;
function setHttpFetch(fn) { httpFetch = fn; }

const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;

function extractUrls(text) {
  return String(text || '').match(URL_RE) || [];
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

// ---- Meta webhook verification (GET) ----
function verifyWebhook(req, res) {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  const verifyToken = process.env.MESSENGER_VERIFY_TOKEN || '';
  if (mode === 'subscribe' && verifyToken && token === verifyToken) {
    return res.status(200).send(String(challenge || ''));
  }
  return res.sendStatus(403);
}

// ---- Send one reply through the Graph API ----
async function sendMessage(pageAccessToken, recipientId, text) {
  const url = `https://graph.facebook.com/${GRAPH_API_VERSION}/me/messages?access_token=${encodeURIComponent(pageAccessToken)}`;
  const res = await httpFetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      recipient: { id: recipientId },
      messaging_type: 'RESPONSE',
      message: { text },
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`Graph API HTTP ${res.status}: ${t.slice(0, 200)}`);
  }
  return res.json().catch(() => ({}));
}

// ---- One incoming text message ----
async function processMessage({ pageId, senderId, text }, deps) {
  const trimmed = String(text || '').trim();
  let replies = [];

  if (trimmed.toLowerCase() === 'xemhh') {
    // Reference rule: DM "xemhh" returns the fixed personal dashboard link.
    replies = [
      'Đây là link xem ví & đơn hàng của bạn ạ:\n' +
      deps.origin() + '/tai-khoan\n' +
      'Bạn lưu lại link này để xem tiền hoàn nhé. Rút tiền từ 20.000đ về ngân hàng / MoMo / ZaloPay ạ.',
    ];
  } else {
    const urls = extractUrls(trimmed).slice(0, MAX_LINKS_PER_MESSAGE);
    if (urls.length === 0) {
      replies = [
        'Chào bạn ạ! 👋 Bạn nhắn link sản phẩm Shopee hoặc TikTok Shop vào đây, mình gửi lại link hoàn tiền cho bạn nhé.\n' +
        '💰 Bạn nhận 80% hoa hồng (sau thuế & phí), rút từ 20.000đ về ngân hàng / MoMo / ZaloPay.\n' +
        '🌐 Xem ví & đơn hàng: ' + deps.origin() + '/tai-khoan',
      ];
    } else {
      replies = await buildLinkReplies(urls, deps);
      if (replies.length === 0) {
        replies = [
          'Mình chưa đổi được link này ạ. Bạn kiểm tra lại giúp mình nhé: link phải là link SẢN PHẨM trên Shopee hoặc TikTok Shop (bot không nhận link video). Bạn gửi lại link khác giúp mình nha!',
        ];
      }
    }
  }

  const pageAccessToken = process.env.MESSENGER_PAGE_ACCESS_TOKEN || '';
  for (const reply of replies) {
    try {
      if (!pageAccessToken) throw new Error('Chưa cấu hình MESSENGER_PAGE_ACCESS_TOKEN.');
      await sendMessage(pageAccessToken, senderId, reply);
    } catch (e) {
      console.error('messenger send error:', e.message);
    }
    try {
      await db.query(
        `INSERT INTO messenger_messages (page_id, sender_id, message_text, reply_text)
         VALUES ($1, $2, $3, $4)`,
        [String(pageId || ''), String(senderId || ''), trimmed, reply]
      );
    } catch (e) {
      console.error('messenger log error:', e.message);
    }
  }
  return replies;
}

// Build one bot reply per convertible link (reference rule: up to 5
// links per message, each answered separately).
async function buildLinkReplies(urls, deps) {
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
        const short = await deps.getOrCreateShortLink(conv.affiliate_url, title);
        const shortUrl = deps.origin() + '/s/' + short.code;
        out.push(deps.buildBotReply({ title, shortUrl, estimate }));
      } else if (isTikTokHostName(hostOf(resolved))) {
        // TikTok Shop has no URL-stamping affiliate scheme like Shopee's,
        // so there is no affiliate code to stamp here. Resolve the share
        // link and return a tracked short link in the same reply format;
        // the cashback is finalised by the admin against the TikTok
        // affiliate report (same manual check as Shopee orders).
        if (/\/video\//i.test(new URL(resolved).pathname)) continue; // video, not product
        const title = deps.productTitleFromUrl(resolved);
        const short = await deps.getOrCreateShortLink(resolved, title);
        const shortUrl = deps.origin() + '/s/' + short.code;
        out.push(deps.buildBotReply({ title, shortUrl, estimate: null }));
      }
      // Other hosts are ignored (not a Shopee/TikTok Shop product link).
    } catch (e) {
      console.error('messenger convert error:', raw, '—', e.message);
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

// ---- Webhook entry (POST) ----
function handleWebhook(req, res, deps) {
  // Answer immediately — Meta retries and times out slow webhooks.
  res.sendStatus(200);
  const body = req.body || {};
  if (body.object !== 'page') return;
  for (const entry of body.entry || []) {
    const pageId = entry.id;
    for (const ev of entry.messaging || []) {
      if (!ev.message || ev.message.is_echo) continue; // ignore echoes / own messages
      const senderId = ev.sender && ev.sender.id;
      const text = ev.message.text || '';
      if (!senderId || !text.trim()) continue;
      processMessage({ pageId, senderId, text }, deps).catch((e) =>
        console.error('messenger process error:', e.message)
      );
    }
  }
}

module.exports = { verifyWebhook, handleWebhook, processMessage, setHttpFetch, PAGE_ID };
