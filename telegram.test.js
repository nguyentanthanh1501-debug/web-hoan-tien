// telegram.test.js — tests for the cashback Telegram group bot (telegram.js).
// Plain node, no test framework (the repo has none): run with
//   node telegram.test.js
// Exit code 0 = all pass, 1 = any failure.
//
// Covers the TikTok Shop affiliate fix (08/12/2026): the bot rebuilds
// Nguyễn's affiliate link from the product ID + his identifiers
// (u_code / user_id / unique_id), and TikTok replies carry TikTok tips
// (not the Shopee "app Shopee" tip). Also guards the Shopee path.
delete process.env.DATABASE_URL; // force pg-mem (in-memory DB) for tests
const db = require('./db');
const telegram = require('./telegram');
const shopee = require('./shopee');

process.env.TELEGRAM_BOT_TOKEN = 'test-token';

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
telegram.setHttpFetch(async (url, opts) => {
  sentCalls.push({ url, body: JSON.parse(opts.body) });
  return { ok: true, json: async () => ({ ok: true }) };
});

// Short links created during a test (capture the TARGET url, not the code).
const createdShortLinks = [];

// Fake deps for processUpdate / buildLinkReplies. resolveUrl is stubbed
// (no network); getOrCreateShortLink records its target instead of the DB.
function makeDeps(resolveMap) {
  return {
    settings: {
      getSettings: async () => ({
        affiliate_id: 'an_17332580339',
        customer_share: '80',
        tax_rate: '10',
        fee_rate: '5',
      }),
      commissionFactor: () => 0.684,
    },
    shopee: {
      resolveUrl: async (u) => (resolveMap && resolveMap[u]) || u,
      convertShopeeLink: shopee.convertShopeeLink,
    },
    origin: () => 'https://example.test',
    getOrCreateShortLink: async (url, title) => {
      createdShortLinks.push({ url, title });
      return { code: 'CODE' + createdShortLinks.length, affiliate_url: url, title };
    },
    productTitleFromUrl: (url) => {
      try {
        const seg = new URL(url).pathname.split('/').filter(Boolean).pop() || '';
        return seg || 'Sản phẩm';
      } catch { return 'Sản phẩm'; }
    },
    // Mirror of server.js buildBotReply (Shopee-flavoured) — the Shopee
    // path must keep using it; the TikTok path must NOT.
    buildBotReply: ({ title, shortUrl, estimate }) => [
      'Link hoàn tiền đây ạ ✨', title, shortUrl,
      '💰 Hoàn tiền ước tính: sẽ chốt theo giá sau khi áp mã giảm giá',
      '🌟 Số tiền hoàn thực tế sẽ chốt theo giá sau khi áp mã giảm giá nha ạ.',
      '⚠️ Mẹo nhỏ để không bị rớt hoàn tiền:',
      '1️⃣ Làm sạch giỏ: Nếu đã có sẵn món này trong giỏ, nhớ xoá đi và thoát hẳn app Shopee trước khi bấm link.',
      '2️⃣ Mua liền tay: Bấm link → Thêm vào giỏ hoặc Mua ngay và thanh toán luôn (tránh lướt sang Live hay Video khác trước khi chốt đơn).',
    ].join('\n'),
  };
}

function groupMsg(text) {
  return {
    message: {
      message_id: 99,
      chat: { id: -100123, type: 'supergroup', title: 'Test Group' },
      from: { id: 7, is_bot: false },
      text,
    },
  };
}

// A customer's TikTok share link for the Chinsu product (NOT Nguyễn's —
// it carries another user's identifiers, so the bot must replace them).
const CUSTOMER_TIKTOK_URL =
  'https://www.tiktok.com/view/product/1738534050123581307' +
  '?u_code=CUSTOMER999&unique_id=nguoikhac&user_id=9999999999999999999' +
  '&utm_campaign=client_share&utm_medium=ios&utm_source=copy';
const CUSTOMER_TIKTOK_SHORT = 'https://vt.tiktok.com/ZS95QvnXGTXuy-XLzUV/';

async function main() {
  await db.init(); // pg-mem locally: creates telegram_messages table

  console.log('1. extractTikTokProductId — các dạng URL sản phẩm');
  check('/view/product/<id>', telegram.extractTikTokProductId('https://www.tiktok.com/view/product/1738534050123581307?u_code=X') === '1738534050123581307');
  check('/product/<id> (shop.tiktok.com)', telegram.extractTikTokProductId('https://shop.tiktok.com/product/1234567890123456789') === '1234567890123456789');
  check('?product_id=<id>', telegram.extractTikTokProductId('https://www.tiktok.com/view/product?product_id=555666777') === '555666777');
  check('ec_search_share_params JSON', telegram.extractTikTokProductId(
    'https://www.tiktok.com/view/product/1738534050123581307?ec_search_share_params=' +
    encodeURIComponent(JSON.stringify({ product_id: '1738534050123581307', req_id: 'abc' }))
  ) === '1738534050123581307');
  check('trang cá nhân -> null', telegram.extractTikTokProductId('https://www.tiktok.com/@pam68258') === null);
  check('URL hỏng -> null', telegram.extractTikTokProductId('not a url') === null);

  console.log('2. buildTikTokAffiliateLink — đúng 3 mã của Nguyễn');
  {
    const link = telegram.buildTikTokAffiliateLink('1738534050123581307');
    const u = new URL(link);
    check('đúng product ID + host', u.origin + u.pathname === 'https://www.tiktok.com/view/product/1738534050123581307', link);
    check('u_code của Nguyễn', u.searchParams.get('u_code') === 'EHM35B2HM7MK55');
    check('user_id của Nguyễn', u.searchParams.get('user_id') === '7450153653316879380');
    check('unique_id pam68258', u.searchParams.get('unique_id') === 'pam68258');
  }

  console.log('3. buildTikTokReply — mẹo TikTok, không nhắc Shopee');
  {
    const reply = telegram.buildTikTokReply({ title: 'Nước Mắm', shortUrl: 'https://example.test/s/ABC', estimate: null });
    check('có "app TikTok"', reply.includes('app TikTok'));
    check('không có "Shopee"', !reply.includes('Shopee'), reply);
    check('giữ format (tiêu đề + link ngắn)', reply.includes('Nước Mắm') && reply.includes('https://example.test/s/ABC'));
    check('có dòng ước tính chung', reply.includes('sẽ chốt theo giá sau khi áp mã giảm giá'));
  }

  console.log('4. processUpdate — link TikTok rút gọn của khách -> link affiliate của Nguyễn');
  sentCalls.length = 0;
  createdShortLinks.length = 0;
  {
    const deps = makeDeps({ [CUSTOMER_TIKTOK_SHORT]: CUSTOMER_TIKTOK_URL });
    await telegram.processUpdate(groupMsg(CUSTOMER_TIKTOK_SHORT), deps);
    check('bot trả lời 1 tin', sentCalls.length === 1, `calls=${sentCalls.length}`);
    const text = sentCalls.length ? sentCalls[0].body.text : '';
    check('tạo đúng 1 link ngắn', createdShortLinks.length === 1, `links=${createdShortLinks.length}`);
    const target = createdShortLinks.length ? createdShortLinks[0].url : '';
    const tu = (() => { try { return new URL(target); } catch { return null; } })();
    check('link ngắn trỏ tới tiktok.com/view/product', !!tu && tu.origin + tu.pathname === 'https://www.tiktok.com/view/product/1738534050123581307', target);
    check('mã u_code của Nguyễn (không phải của khách)', !!tu && tu.searchParams.get('u_code') === 'EHM35B2HM7MK55', target);
    check('mã user_id của Nguyễn', !!tu && tu.searchParams.get('user_id') === '7450153653316879380', target);
    check('unique_id pam68258', !!tu && tu.searchParams.get('unique_id') === 'pam68258', target);
    check('không còn mã của khách', !target.includes('CUSTOMER999') && !target.includes('nguoikhac'), target);
    check('tin trả lời có "app TikTok"', text.includes('app TikTok'));
    check('tin trả lời KHÔNG nhắc "Shopee"', !text.includes('Shopee'), text);
    check('tin trả lời có link ngắn của web', text.includes('https://example.test/s/CODE1'), text);
  }

  console.log('5. processUpdate — link TikTok /video/ bị bỏ qua');
  sentCalls.length = 0;
  createdShortLinks.length = 0;
  {
    const deps = makeDeps({});
    await telegram.processUpdate(
      groupMsg('https://www.tiktok.com/@pam68258/video/1738534050123581307'), deps);
    check('không tạo link ngắn cho video', createdShortLinks.length === 0, `links=${createdShortLinks.length}`);
    const text = sentCalls.length ? sentCalls[0].body.text : '';
    check('bot báo chưa đổi được link', sentCalls.length === 1 && text.includes('chưa đổi được link'), text.slice(0, 60));
  }

  console.log('6. processUpdate — link TikTok không đọc được mã SP -> giữ link gốc, vẫn mẹo TikTok');
  sentCalls.length = 0;
  createdShortLinks.length = 0;
  {
    const deps = makeDeps({});
    await telegram.processUpdate(groupMsg('https://www.tiktok.com/@pam68258'), deps);
    check('tạo 1 link ngắn (fallback)', createdShortLinks.length === 1, `links=${createdShortLinks.length}`);
    const target = createdShortLinks.length ? createdShortLinks[0].url : '';
    check('link ngắn trỏ về link gốc', target === 'https://www.tiktok.com/@pam68258', target);
    const text = sentCalls.length ? sentCalls[0].body.text : '';
    check('tin trả lời có "app TikTok"', text.includes('app TikTok'));
    check('tin trả lời KHÔNG nhắc "Shopee"', !text.includes('Shopee'), text);
  }

  console.log('7. processUpdate — link Shopee vẫn đổi đúng mã + mẹo Shopee (hồi quy)');
  sentCalls.length = 0;
  createdShortLinks.length = 0;
  {
    const deps = makeDeps({});
    await telegram.processUpdate(
      groupMsg('https://shopee.vn/product/53118009/42652626297'), deps);
    check('tạo 1 link ngắn', createdShortLinks.length === 1, `links=${createdShortLinks.length}`);
    const target = createdShortLinks.length ? createdShortLinks[0].url : '';
    check('link Shopee gắn mã an_17332580339', target.includes('utm_source=an_17332580339') && target.includes('mmp_pid=an_17332580339'), target);
    const text = sentCalls.length ? sentCalls[0].body.text : '';
    check('tin Shopee vẫn nhắc "app Shopee"', text.includes('app Shopee'));
  }

  console.log('8. processUpdate — "xemhh" vẫn trả link dashboard');
  sentCalls.length = 0;
  {
    const deps = makeDeps({});
    await telegram.processUpdate(groupMsg('xemhh'), deps);
    const text = sentCalls.length ? sentCalls[0].body.text : '';
    check('trả link /tai-khoan', sentCalls.length === 1 && text.includes('/tai-khoan'), text.slice(0, 80));
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error('Test crashed:', e);
  process.exit(1);
});
