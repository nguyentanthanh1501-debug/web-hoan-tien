// admin.js — Telegram bot "Chuyên Viên Hành Chính mPlaza"
// (@mplaza_hanhchinh_bot).
//
// Auto-reply bot for the Building Administration Department of the
// mPlaza building. Unlike the cashback bot (telegram.js), which only
// works in the PUBLIC group (Shopee commission rule), this bot mainly
// answers PRIVATE 1-1 chats: anyone messages it and it replies with
// the registration-form link + instructions. If it is added to a
// group it answers there too. Channel posts and messages from other
// bots are ignored.
//
// What the bot answers:
//   Any text message (/start or anything else) gets the same guide:
//   the short form link, the two form templates (PMF-011 goods
//   move in/out, PMF-054 contractor registration), the "register at
//   least 2 hours within working hours" rule, and the process
//   (fill in the form -> print A4 -> hand-sign -> Admin approves ->
//   submit to Building Management). Simple keyword emphasis:
//   "nhà thầu" highlights PMF-054; "vận chuyển"/"chuyển đồ"/
//   "chuyển hàng" highlights PMF-011.
//
// Telegram Bot API flow (same pattern as telegram.js):
//   POST /webhook/telegram-admin — updates from Telegram. Verified
//     with the secret token (header X-Telegram-Bot-Api-Secret-Token)
//     when TELEGRAM_ADMIN_WEBHOOK_SECRET is set. Answers 200
//     immediately and processes the update asynchronously.
//
// Env vars (never hardcode, never commit):
//   TELEGRAM_ADMIN_BOT_TOKEN      — bot token from @BotFather.
//   TELEGRAM_ADMIN_WEBHOOK_SECRET — optional secret token set when
//                                   calling setWebhook; Telegram sends
//                                   it back in the
//                                   X-Telegram-Bot-Api-Secret-Token
//                                   header.
//
// The module is wired from server.js. It shares the telegram_messages
// log table with the cashback bot (chat_id, chat_title, sender_id,
// message_text, reply_text); if that table is missing the log insert
// fails silently and never crashes the bot.
const db = require('./db');

// Short link to the public mPlaza registration form (never the
// muse.ai link — users should not see it).
const FORM_LINK = 'https://is.gd/lNPNXf';

// HUB uniform registration form (WinCommerce Southern Admin).
// Keyword "đồng phục" gets this link + short instructions.
const UNIFORM_FORM_LINK = 'https://nguyentanthanh1501-debug.github.io/form-dk-dong-phuc-hub/';
const UNIFORM_API = 'https://script.google.com/macros/s/AKfycbzHcWhwrjszil5mvamD5LNIz3wPBKIC71ObbxycdVEznNudAMO_W5ytvgWuWEZDVJbnbA/exec';

// The fetch implementation is swappable so tests can stub the Telegram
// Bot API without touching the network.
let httpFetch = fetch;
function setHttpFetch(fn) { httpFetch = fn; }

// ---- Send one reply through the Telegram Bot API ----
async function sendMessage(chatId, text, replyToMessageId) {
  const token = process.env.TELEGRAM_ADMIN_BOT_TOKEN || '';
  if (!token) throw new Error('Chưa cấu hình TELEGRAM_ADMIN_BOT_TOKEN.');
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

// ---- Reply text ----
const GUIDE_BODY =
  'Bạn cần đăng ký vận chuyển hàng hóa ra/vào tòa nhà hoặc đăng ký nhà thầu vào thi công? Mở link này để điền phiếu:\n' +
  '👉 ' + FORM_LINK + '\n\n' +
  'Trong link có 2 mẫu phiếu:\n' +
  '1️⃣ Phiếu vận chuyển hàng hóa, vật tư, thiết bị, tài sản (PMF-011)\n' +
  '2️⃣ Phiếu đăng ký nhà thầu (PMF-054)\n\n' +
  '⚠️ Lưu ý: đăng ký trước ít nhất 2 tiếng trong giờ hành chính trước khi bắt đầu vận chuyển.\n\n' +
  'Quy trình:\n' +
  '1. Điền đầy đủ thông tin vào mẫu phiếu trên link\n' +
  '2. In phiếu khổ A4\n' +
  '3. Gửi phiếu cho Bộ phận Hành chính duyệt\n' +
  '4. Nộp phiếu cho Ban quản lý tòa nhà — có 2 cách:\n' +
  '   • Cách 1: nộp trực tiếp tại văn phòng Ban quản lý, tầng 4 tòa nhà mPlaza, trong giờ hành chính.\n' +
  '   • Cách 2 (không khuyến khích): gửi bản scan phiếu cho Phòng Hành chính để Hành chính gửi yêu cầu cho Ban quản lý.\n\n' +
  'Bạn cần hỗ trợ thêm thì nhắn lại giúp mình nhé!\n\n' +
  '👕 HUB cần đăng ký đồng phục thì nhắn "đồng phục" để nhận link đăng ký nhé.';

const UNIFORM_GUIDE =
  'HUB đăng ký đồng phục qua link này nhé:\n' +
  '👉 ' + UNIFORM_FORM_LINK + '\n\n' +
  'Cách đăng ký:\n' +
  '1. Chọn mã/tên HUB, nhập người liên hệ, SĐT và địa chỉ giao hàng\n' +
  '2. Chọn dòng áo (WinMart+ / Winlife / Win ON), chọn Áo Thun Nam và/hoặc Nữ\n' +
  '3. Nhập tồn kho tại HUB và số lượng đăng ký theo từng size M–5XL\n' +
  '4. Bấm "Gửi đăng ký", in đơn đặt hàng để ký xác nhận\n\n' +
  'Hành chính sẽ duyệt đơn và gửi nhà cung cấp.\n\n' +
  '📦 Kiểm tra tồn kho: nhắn "tồn kho <mã HUB>", ví dụ: tồn kho 3234\n\n' +
  'Bạn cần hỗ trợ thêm thì nhắn lại giúp mình nhé!';

// HUB nhắn "tồn kho <mã HUB>" -> bot tra tồn kho đồng phục của HUB và báo lại.
async function buildInventoryReply(text) {
  const m = String(text || '').match(/(?:tồn kho|ton kho)\s*([A-Za-z0-9]+)?/i);
  if (!m) return null;
  const head = 'Chào bạn, mình là bot của Bộ phận Hành chính tòa nhà mPlaza 🏢\n\n';
  const ma = (m[1] || '').trim();
  if (!ma) {
    return head + 'Bạn nhắn theo mẫu "tồn kho <mã HUB>" để mình tra tồn kho đồng phục nhé. Ví dụ: tồn kho 3234';
  }
  try {
    const [resTK, resHub] = await Promise.all([
      httpFetch(UNIFORM_API + '?action=tonkho&hub=' + encodeURIComponent(ma), { signal: AbortSignal.timeout(20000) }),
      httpFetch(UNIFORM_API + '?action=hubs', { signal: AbortSignal.timeout(20000) }),
    ]);
    const dataTK = await resTK.json();
    const dataHub = await resHub.json().catch(() => ({}));
    const hub = (dataHub.hubs || []).find((h) => String(h.ma).trim().toLowerCase() === ma.toLowerCase());
    if (!hub) return head + 'Mình không tìm thấy HUB mã "' + ma + '". Bạn kiểm tra lại mã HUB rồi nhắn lại nhé.';
    const items = dataTK.tonkho || dataTK.items || [];
    if (!items.length) {
      return head + '📦 Tồn kho đồng phục — ' + hub.ten + ' (mã ' + hub.ma + ')\n\nHUB chưa có dữ liệu tồn kho. HUB đăng ký đồng phục và nhập tồn kho tại link này nhé:\n👉 ' + UNIFORM_FORM_LINK;
    }
    const sizes = ['M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL'];
    const byLoai = {};
    for (const it of items) {
      if (!byLoai[it.loaiAo]) byLoai[it.loaiAo] = {};
      byLoai[it.loaiAo][it.size] = Number(it.tonKho) || 0;
    }
    let tong = 0;
    const lines = Object.keys(byLoai).map((loai) => {
      const parts = sizes.filter((s) => byLoai[loai][s] != null).map((s) => { tong += byLoai[loai][s]; return s + ': ' + byLoai[loai][s]; });
      return '• ' + loai + '\n  ' + parts.join(' | ');
    });
    return head + '📦 Tồn kho đồng phục — ' + hub.ten + ' (mã ' + hub.ma + ')\n\n' + lines.join('\n') + '\n\nTổng tồn kho: ' + tong + ' áo.\nSố liệu theo lần cập nhật gần nhất của HUB/Hành chính.';
  } catch (e) {
    console.error('admin bot inventory error:', e.message);
    return head + 'Mình chưa tra được tồn kho lúc này, bạn thử lại sau ít phút nhé.';
  }
}

function buildReply(text) {
  const lower = String(text || '').toLowerCase();
  const head = 'Chào bạn, mình là bot của Bộ phận Hành chính tòa nhà mPlaza 🏢\n\n';
  if (lower.includes('đồng phục') || lower.includes('dong phuc')) {
    return head + UNIFORM_GUIDE;
  }
  if (lower.includes('nhà thầu') || lower.includes('nha thau')) {
    return head +
      'Bạn cần đăng ký nhà thầu vào thi công thì dùng Phiếu đăng ký nhà thầu (PMF-054) trong link dưới đây nhé.\n\n' +
      GUIDE_BODY;
  }
  if (lower.includes('vận chuyển') || lower.includes('van chuyen') ||
      lower.includes('chuyển đồ') || lower.includes('chuyen do') ||
      lower.includes('chuyển hàng') || lower.includes('chuyen hang')) {
    return head +
      'Bạn cần vận chuyển hàng hóa ra/vào tòa nhà thì dùng Phiếu vận chuyển hàng hóa (PMF-011) trong link dưới đây nhé.\n\n' +
      GUIDE_BODY;
  }
  return head + GUIDE_BODY;
}

// ---- One incoming message ----
async function processUpdate(update, deps) {
  const msg = update && update.message;
  if (!msg) return null; // edited_message, channel_post, etc. — ignore
  if (msg.from && msg.from.is_bot) return null; // ignore other bots
  const chat = msg.chat || {};
  if (chat.type !== 'private' && chat.type !== 'group' && chat.type !== 'supergroup') {
    return null; // channel chats and anything else — ignore
  }
  const text = String(msg.text || msg.caption || '').trim();
  if (!text) return null; // sticker/photo without caption — stay silent

  const chatId = chat.id;
  const chatTitle = chat.title || '';
  const senderId = msg.from && msg.from.id != null ? String(msg.from.id) : '';
  const reply = (await buildInventoryReply(text)) || buildReply(text);

  try {
    await sendMessage(chatId, reply, msg.message_id);
  } catch (e) {
    console.error('admin bot send error:', e.message);
  }
  try {
    await db.query(
      `INSERT INTO telegram_messages (chat_id, chat_title, sender_id, message_text, reply_text)
       VALUES ($1, $2, $3, $4, $5)`,
      [String(chatId), chatTitle, senderId, text, reply]
    );
  } catch (e) {
    // Table missing (or any DB hiccup) must never crash the bot.
    console.error('admin bot log error:', e.message);
  }
  return reply;
}

// ---- Webhook entry (POST /webhook/telegram-admin) ----
function handleWebhook(req, res, deps) {
  // Verify the secret token when one is configured (Telegram sends it in
  // the X-Telegram-Bot-Api-Secret-Token header). No secret configured
  // means accept (webhook URL itself is unguessable enough for a small bot).
  const secret = process.env.TELEGRAM_ADMIN_WEBHOOK_SECRET || '';
  if (secret) {
    const got = req.headers['x-telegram-bot-api-secret-token'] || '';
    if (got !== secret) return res.sendStatus(403);
  }
  // Answer immediately — Telegram retries slow webhooks.
  res.sendStatus(200);
  processUpdate(req.body || {}, deps).catch((e) =>
    console.error('admin bot process error:', e.message)
  );
}

module.exports = { handleWebhook, processUpdate, setHttpFetch, buildReply, buildInventoryReply, FORM_LINK, UNIFORM_FORM_LINK };
