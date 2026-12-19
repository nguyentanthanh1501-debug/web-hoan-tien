// zalobot.js — Zalo Bot Platform group bot "Hoàn Tiền Mua Sắm Online".
// Shopee only counts commission for publicly shared links, so only
// GROUP chats are answered; private 1-1 chats are ignored on purpose.
// In a group Zalo only delivers messages that @mention the bot or reply
// to it. Env: ZALO_BOT_TOKEN, ZALO_WEBHOOK_SECRET (never hardcode).
//
// IMPORTANT payload shapes (Zalo Bot Platform webhook docs):
//   message.text.received  -> message.text
//   message.link.received  -> message.link_url + message.caption
//                             (NO message.text! A pasted Shopee link
//                             with a preview card arrives like this,
//                             so reading only message.text silently
//                             drops exactly the messages we exist for.)
const telegram = require('./telegram');

let httpFetch = fetch;
function setHttpFetch(fn) { httpFetch = fn; }

// Last webhook seen, for /api/zalo-bot-status debugging (no secrets,
// no message content beyond type/flags).
let lastEvent = null;

async function sendMessage(chatId, text) {
  const token = (process.env.ZALO_BOT_TOKEN || '').trim();
  if (!token) throw new Error('Chưa cấu hình ZALO_BOT_TOKEN.');
  const res = await httpFetch(`https://bot-api.zaloplatforms.com/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: String(chatId), text: String(text).slice(0, 2000) }),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  // Zalo Bot API can answer HTTP 200 with { ok: false, ... }.
  if (!res.ok || data.ok === false) {
    throw new Error(`Zalo Bot API HTTP ${res.status}: ${JSON.stringify(data).slice(0, 200)}`);
  }
  return data;
}

// Webhook payload: { ok, result: { event_name, message: { text,
// chat: { id, chat_type: 'GROUP'|'PRIVATE' }, from: { id } } } }
// Some payloads put message at top level — accept both.
function extractMessage(body) {
  if (!body) return null;
  if (body.result && body.result.message) return body.result.message;
  if (body.message) return body.message;
  return null;
}

function extractEventName(body) {
  if (!body) return '';
  return String((body.result && body.result.event_name) || body.event_name || '');
}

async function processUpdate(body, deps) {
  const msg = extractMessage(body);
  lastEvent = {
    at: new Date().toISOString(),
    event_name: extractEventName(body),
    message_type: msg ? String(msg.message_type || '') : '',
    chat_type: msg && msg.chat ? String(msg.chat.chat_type || '') : '',
    has_text: !!(msg && msg.text),
    has_caption: !!(msg && msg.caption),
    has_link_url: !!(msg && msg.link_url),
    outcome: 'received',
  };
  if (!msg || !msg.chat) { lastEvent.outcome = 'no-message'; return null; }
  if (String(msg.chat.chat_type || '').toUpperCase() !== 'GROUP') {
    lastEvent.outcome = 'ignored-not-group';
    return null;
  }
  // Link messages carry the typed text in `caption` and the URL in
  // `link_url`; text messages carry everything in `text`.
  const text = String(msg.text || msg.caption || '').trim();
  const urls = (text.match(/https?:\/\/[^\s<>"')\]]+/gi) || []).slice(0, 5);
  if (msg.link_url && !urls.includes(msg.link_url)) urls.unshift(String(msg.link_url));
  if (!text && urls.length === 0) { lastEvent.outcome = 'ignored-empty'; return null; }
  let replies;
  if (text.toLowerCase().includes('xemhh')) {
    replies = ['Đây là link xem ví & đơn hàng của bạn ạ:\n' + deps.origin() + '/tai-khoan\nRút tiền từ 20.000đ về ngân hàng / MoMo / ZaloPay ạ.'];
  } else if (urls.length === 0) {
    replies = ['Anh/chị dán link sản phẩm Shopee kèm @bot giúp em, em trả link hoàn tiền ngay trong nhóm ạ.'];
  } else {
    const senderName = String((msg.from && (msg.from.display_name || msg.from.name || msg.from.displayName)) || '').trim();
    replies = await telegram.buildLinkReplies(urls.slice(0, 5), deps, { senderName });
    if (replies.length === 0) {
      replies = ['Mình chưa đổi được link này ạ. Link phải là link SẢN PHẨM trên Shopee hoặc TikTok Shop (bot không nhận link video). Bạn gửi lại link khác giúp mình nha!'];
    }
  }
  let sent = 0;
  const errors = [];
  for (const reply of replies) {
    try { await sendMessage(msg.chat.id, reply); sent += 1; }
    catch (e) { errors.push(e.message); console.error('zalo bot send error:', e.message); }
  }
  lastEvent.outcome = errors.length ? 'send-error' : 'replied';
  lastEvent.sent = sent;
  if (errors.length) lastEvent.error = errors[0].slice(0, 200);
  return replies;
}

function handleWebhook(req, res, deps) {
  const secret = (process.env.ZALO_WEBHOOK_SECRET || '').trim();
  if (secret) {
    const got = String(req.headers['x-bot-api-secret-token'] || '').trim();
    if (got !== secret) {
      lastEvent = { at: new Date().toISOString(), outcome: 'rejected-secret-mismatch' };
      console.error('zalo bot webhook rejected: secret mismatch');
      return res.sendStatus(403);
    }
  }
  res.sendStatus(200);
  processUpdate(req.body || {}, deps).catch((e) => {
    lastEvent = { at: new Date().toISOString(), outcome: 'process-error', error: String(e.message).slice(0, 200) };
    console.error('zalo bot process error:', e.message);
  });
}

function status() {
  return {
    token_set: !!(process.env.ZALO_BOT_TOKEN || '').trim(),
    secret_set: !!(process.env.ZALO_WEBHOOK_SECRET || '').trim(),
    addlivetag_key_set: !!(process.env.ADDLIVETAG_API_KEY || '').trim(),
    zalo_app_id: (process.env.ZALO_APP_ID || '').trim() || null,
    zalo_app_secret_len: (process.env.ZALO_APP_SECRET || '').trim().length,
    last_event: lastEvent,
  };
}

module.exports = { handleWebhook, processUpdate, sendMessage, setHttpFetch, extractMessage, status };
