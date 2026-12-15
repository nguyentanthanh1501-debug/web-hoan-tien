// zalobot.js — Zalo Bot Platform group bot "Hoàn Tiền Mua Sắm Online".
// Shopee only counts commission for publicly shared links, so only
// GROUP chats are answered; private 1-1 chats are ignored on purpose.
// In a group Zalo only delivers messages that @mention the bot or reply
// to it. Env: ZALO_BOT_TOKEN, ZALO_WEBHOOK_SECRET (never hardcode).
const telegram = require('./telegram');

let httpFetch = fetch;
function setHttpFetch(fn) { httpFetch = fn; }

async function sendMessage(chatId, text) {
  const token = process.env.ZALO_BOT_TOKEN || '';
  if (!token) throw new Error('Chưa cấu hình ZALO_BOT_TOKEN.');
  const res = await httpFetch(`https://bot-api.zaloplatforms.com/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: String(chatId), text: String(text).slice(0, 2000) }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`Zalo Bot API HTTP ${res.status}: ${t.slice(0, 200)}`);
  }
  return res.json().catch(() => ({}));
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

async function processUpdate(body, deps) {
  const msg = extractMessage(body);
  if (!msg || !msg.chat) return null;
  if (String(msg.chat.chat_type || '').toUpperCase() !== 'GROUP') return null;
  const text = String(msg.text || '').trim();
  if (!text) return null;
  const urls = (text.match(/https?:\/\/[^\s<>"')\]]+/gi) || []).slice(0, 5);
  let replies;
  if (text.toLowerCase().includes('xemhh')) {
    replies = ['Đây là link xem ví & đơn hàng của bạn ạ:\n' + deps.origin() + '/tai-khoan\nRút tiền từ 20.000đ về ngân hàng / MoMo / ZaloPay ạ.'];
  } else if (urls.length === 0) {
    replies = ['Anh/chị dán link sản phẩm Shopee kèm @bot giúp em, em trả link hoàn tiền ngay trong nhóm ạ.'];
  } else {
    replies = await telegram.buildLinkReplies(urls, deps);
    if (replies.length === 0) {
      replies = ['Mình chưa đổi được link này ạ. Link phải là link SẢN PHẨM trên Shopee hoặc TikTok Shop (bot không nhận link video). Bạn gửi lại link khác giúp mình nha!'];
    }
  }
  for (const reply of replies) {
    try { await sendMessage(msg.chat.id, reply); }
    catch (e) { console.error('zalo bot send error:', e.message); }
  }
  return replies;
}

function handleWebhook(req, res, deps) {
  const secret = process.env.ZALO_WEBHOOK_SECRET || '';
  if (secret) {
    const got = req.headers['x-bot-api-secret-token'] || '';
    if (got !== secret) return res.sendStatus(403);
  }
  res.sendStatus(200);
  processUpdate(req.body || {}, deps).catch((e) =>
    console.error('zalo bot process error:', e.message));
}

module.exports = { handleWebhook, processUpdate, sendMessage, setHttpFetch, extractMessage };
