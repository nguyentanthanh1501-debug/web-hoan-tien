// admin.test.js — tests for the "Chuyên Viên Hành Chính mPlaza" bot (admin.js).
// Plain node, no test framework (the repo has none): run with
//   node admin.test.js
// Exit code 0 = all pass, 1 = any failure.
const db = require('./db');
const admin = require('./admin');

process.env.TELEGRAM_ADMIN_BOT_TOKEN = 'test-admin-token';
process.env.TELEGRAM_ADMIN_WEBHOOK_SECRET = 'test-admin-secret';

let passed = 0;
let failed = 0;
function check(name, cond, extra) {
  if (cond) {
    passed++;
    console.log(`  PASS ${name}`);
  } else {
    failed++;
    console.log(`  FAIL ${name}${extra ? ' — ' + extra : ''}`);
  }
}

// Capture Telegram Bot API calls instead of hitting the network.
const sentCalls = [];
admin.setHttpFetch(async (url, opts) => {
  sentCalls.push({ url, body: JSON.parse(opts.body) });
  return { ok: true, json: async () => ({ ok: true }) };
});

function fakeRes() {
  return {
    statusCode: null,
    sendStatus(code) { this.statusCode = code; return this; },
  };
}
function fakeReq(headers, body) {
  return { headers: headers || {}, body: body || {} };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  await db.init(); // pg-mem locally: creates telegram_messages table

  console.log('1. handleWebhook — secret sai -> 403, không gửi tin');
  sentCalls.length = 0;
  {
    const res = fakeRes();
    admin.handleWebhook(
      fakeReq({ 'x-telegram-bot-api-secret-token': 'sai-roi' }, { message: { message_id: 1, chat: { id: 111, type: 'private' }, from: { id: 1, is_bot: false }, text: 'hi' } }),
      res,
      {}
    );
    await sleep(50);
    check('trả 403', res.statusCode === 403, `got ${res.statusCode}`);
    check('không gọi Telegram API', sentCalls.length === 0, `calls=${sentCalls.length}`);
  }

  console.log('2. handleWebhook — secret đúng -> 200 và trả lời');
  sentCalls.length = 0;
  {
    const res = fakeRes();
    admin.handleWebhook(
      fakeReq({ 'x-telegram-bot-api-secret-token': 'test-admin-secret' }, { message: { message_id: 2, chat: { id: 222, type: 'private' }, from: { id: 2, is_bot: false }, text: '/start' } }),
      res,
      {}
    );
    await sleep(100);
    check('trả 200', res.statusCode === 200, `got ${res.statusCode}`);
    check('đã gửi 1 tin nhắn', sentCalls.length === 1, `calls=${sentCalls.length}`);
    const text = sentCalls[0] ? sentCalls[0].body.text : '';
    check('trả lời có link is.gd', text.includes('https://is.gd/lNPNXf'), text.slice(0, 80));
    check('trả lời có quy định 2 tiếng', text.includes('2 tiếng'), 'thiếu "2 tiếng"');
    check('trả lời nhắc PMF-011', text.includes('PMF-011'));
    check('trả lời nhắc PMF-054', text.includes('PMF-054'));
    check('không dùng link muse.ai', !text.includes('muse.ai'), 'lộ link muse.ai!');
    check('gửi đúng chat_id', sentCalls[0].body.chat_id === 222);
  }

  console.log('3. handleWebhook — không cấu hình secret thì chấp nhận');
  {
    delete process.env.TELEGRAM_ADMIN_WEBHOOK_SECRET;
    sentCalls.length = 0;
    const res = fakeRes();
    admin.handleWebhook(
      fakeReq({}, { message: { message_id: 3, chat: { id: 333, type: 'private' }, from: { id: 3, is_bot: false }, text: 'hi' } }),
      res,
      {}
    );
    await sleep(100);
    check('trả 200', res.statusCode === 200, `got ${res.statusCode}`);
    check('đã gửi 1 tin nhắn', sentCalls.length === 1, `calls=${sentCalls.length}`);
    process.env.TELEGRAM_ADMIN_WEBHOOK_SECRET = 'test-admin-secret';
  }

  console.log('4. processUpdate — tin nhắn từ bot khác -> không trả lời');
  sentCalls.length = 0;
  {
    const out = await admin.processUpdate(
      { message: { message_id: 4, chat: { id: 444, type: 'private' }, from: { id: 9, is_bot: true }, text: 'hi' } },
      {}
    );
    check('trả về null', out === null, `got ${JSON.stringify(out)}`);
    check('không gọi Telegram API', sentCalls.length === 0, `calls=${sentCalls.length}`);
  }

  console.log('5. processUpdate — channel post -> không trả lời');
  sentCalls.length = 0;
  {
    const out = await admin.processUpdate(
      { channel_post: { message_id: 5, chat: { id: -100123, type: 'channel' }, text: 'thông báo' } },
      {}
    );
    check('trả về null', out === null, `got ${JSON.stringify(out)}`);
    check('không gọi Telegram API', sentCalls.length === 0, `calls=${sentCalls.length}`);
  }

  console.log('6. Từ khóa "nhà thầu" -> nhấn mạnh PMF-054');
  sentCalls.length = 0;
  {
    const out = await admin.processUpdate(
      { message: { message_id: 6, chat: { id: 555, type: 'private' }, from: { id: 5, is_bot: false }, text: 'Cho em đăng ký nhà thầu với ạ' } },
      {}
    );
    check('có trả lời', typeof out === 'string' && out.length > 0);
    check('nhấn mạnh PMF-054', out.includes('Phiếu đăng ký nhà thầu (PMF-054)'));
    check('vẫn có link is.gd', out.includes('https://is.gd/lNPNXf'));
  }

  console.log('7. Từ khóa "vận chuyển" -> nhấn mạnh PMF-011');
  {
    const out = await admin.processUpdate(
      { message: { message_id: 7, chat: { id: 666, type: 'private' }, from: { id: 6, is_bot: false }, text: 'Em cần vận chuyển đồ lên tầng 12' } },
      {}
    );
    check('nhấn mạnh PMF-011', out.includes('Phiếu vận chuyển hàng hóa (PMF-011)'));
    check('vẫn có link is.gd', out.includes('https://is.gd/lNPNXf'));
  }

  console.log('8. Tin nhắn trong group -> vẫn trả lời');
  sentCalls.length = 0;
  {
    const out = await admin.processUpdate(
      { message: { message_id: 8, chat: { id: -100777, type: 'supergroup', title: 'Nhóm test' }, from: { id: 7, is_bot: false }, text: 'cho xin link form' } },
      {}
    );
    check('có trả lời', typeof out === 'string' && out.length > 0);
    check('đã gửi vào group', sentCalls.length === 1, `calls=${sentCalls.length}`);
  }

  console.log('9. Log tin nhắn ghi vào bảng telegram_messages');
  {
    const rows = await db.all(
      "SELECT * FROM telegram_messages WHERE chat_id = '222' ORDER BY id DESC LIMIT 1"
    );
    check('có 1 dòng log', rows.length === 1, `rows=${rows.length}`);
    if (rows[0]) {
      check('log lưu đúng message_text', rows[0].message_text === '/start');
      check('log lưu reply_text có link', String(rows[0].reply_text).includes('https://is.gd/lNPNXf'));
      check('log lưu đúng sender_id', rows[0].sender_id === '2', `got ${rows[0].sender_id}`);
    }
  }

  console.log(`\nKết quả: ${passed} pass, ${failed} fail`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error('Test crash:', e);
  process.exit(1);
});
