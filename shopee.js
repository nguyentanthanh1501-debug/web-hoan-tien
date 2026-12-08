// shopee.js — resolve Shopee short links and stamp the owner's affiliate code.
//
// Conversion rules (owner's confirmed rules):
// - Product / collection / page links: clean path + 3 params
//   ?utm_medium=affiliates&utm_source=<affiliate_id>&mmp_pid=<affiliate_id>
// - Voucher / search links: KEEP evcode, promotionId, signature, source,
//   keyword, voucherCode, then add the same 3 affiliate params.
// - s.shopee.vn short links are resolved to the real URL first.
// - Links that are not Shopee links are rejected.
const KEEP_PARAMS = [
  'evcode',
  'promotionId',
  'signature',
  'source',
  'keyword',
  'voucherCode',
  'utm_campaign',
  'utm_content',
];

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

// Follow redirects manually (up to 10 hops) and return the final URL.
async function resolveUrl(input) {
  let current = input;
  for (let i = 0; i < 10; i++) {
    let res;
    try {
      res = await fetch(current, {
        method: 'GET',
        redirect: 'manual',
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      break;
    }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) break;
      try {
        current = new URL(loc, current).toString();
      } catch {
        break;
      }
      continue;
    }
    break;
  }
  return current;
}

function isShopeeHost(host) {
  return /(^|\.)shopee\.vn$/i.test(host) || /(^|\.)s\.shopee\.vn$/i.test(host) || /(^|\.)vn\.shp\.ee$/i.test(host);
}

// Shopee short-link hosts that must be resolved to the real URL first.
function isShopeeShortHost(host) {
  return /(^|\.)s\.shopee\.vn$/i.test(host) || /(^|\.)vn\.shp\.ee$/i.test(host);
}

function isTikTokHost(host) {
  return /(^|\.)tiktok\.com$/i.test(host) || /(^|\.)vt\.tiktok\.com$/i.test(host);
}

function isLazadaHost(host) {
  return /(^|\.)lazada\./i.test(host);
}

// Which shopping platform a link belongs to:
// 'shopee' | 'tiktok' | 'lazada' | 'other' | null (blank / unparsable).
// Used to show a friendly "coming soon" note for Lazada/TikTok instead of
// a confusing error — the affiliate code only covers Shopee for now.
function detectPlatform(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  let url;
  try {
    url = new URL(raw.startsWith('http') ? raw : 'https://' + raw);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (isShopeeHost(host)) return 'shopee';
  if (isTikTokHost(host)) return 'tiktok';
  if (isLazadaHost(host)) return 'lazada';
  return 'other';
}

// Convert one Shopee link. Returns { affiliate_url, resolved_url }.
// Throws an Error with a Vietnamese message when the link is not usable.
async function convertShopeeLink(input, affiliateId) {
  const raw = String(input || '').trim();
  if (!raw) throw new Error('Bạn chưa nhập link Shopee.');
  let url;
  try {
    url = new URL(raw.startsWith('http') ? raw : 'https://' + raw);
  } catch {
    throw new Error('Link không hợp lệ. Bạn dán lại link Shopee nhé.');
  }
  if (!isShopeeHost(url.hostname)) {
    throw new Error('Link này không phải link Shopee.');
  }

  // Resolve short links (s.shopee.vn, vn.shp.ee) to the real destination first.
  let resolved = url.toString();
  if (isShopeeShortHost(url.hostname)) {
    resolved = await resolveUrl(url.toString());
  }

  let finalUrl;
  try {
    finalUrl = new URL(resolved);
  } catch {
    throw new Error('Không mở được link này. Bạn kiểm tra lại link nhé.');
  }
  if (!isShopeeHost(finalUrl.hostname)) {
    throw new Error('Link rút gọn này không dẫn tới Shopee.');
  }

  const path = finalUrl.pathname;
  const isVoucherOrSearch =
    /voucher|search|\/flash_sale|\/daily_discover/i.test(path) ||
    finalUrl.searchParams.has('evcode') ||
    finalUrl.searchParams.has('promotionId') ||
    finalUrl.searchParams.has('voucherCode');

  const out = new URL(finalUrl.origin + path);
  if (isVoucherOrSearch) {
    // Keep the voucher/search params that make the deal work.
    for (const key of KEEP_PARAMS) {
      const v = finalUrl.searchParams.get(key);
      if (v !== null) out.searchParams.set(key, v);
    }
  }
  out.searchParams.set('utm_medium', 'affiliates');
  out.searchParams.set('utm_source', affiliateId);
  out.searchParams.set('mmp_pid', affiliateId);

  return { affiliate_url: out.toString(), resolved_url: resolved };
}

module.exports = { convertShopeeLink, resolveUrl, isShopeeHost, isTikTokHost, isLazadaHost, detectPlatform };
