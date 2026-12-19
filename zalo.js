// zalo.js — real Zalo OAuth login (oauth.zaloapp.com v4).
// Flow: member clicks "Đăng nhập bằng Zalo" -> Zalo authorize page ->
// callback with ?code&state -> server exchanges the code for an access
// token using the App Secret -> reads Zalo id, display name and avatar.
// Zalo does NOT share the phone number via OAuth, so members add a contact
// phone on the Account page afterwards.
const crypto = require('crypto');
const dns = require('dns');
const fs = require('fs');
const https = require('https');
const path = require('path');

const AUTH_URL = 'https://oauth.zaloapp.com/v4/permission';
const TOKEN_URL = 'https://oauth.zaloapp.com/v4/access_token';
const PROFILE_URL = 'https://graph.zalo.me/v2.0/me';
// Zalo's oauth edge IPs rotate every ~30s (short TTL), so NO IP is ever
// hardcoded: 198.18.25.169 answered on 06/12 but was dead by 10/12, and
// the live edge (202.83.2.14) takes ~8s to answer, so timeouts stay
// generous (30s). Before each token exchange, resolve the CURRENT edge
// IPs over DNS-over-HTTPS and connect to one of them via a per-request
// `lookup` (shape-correct: array when Node asks for all:true, single
// address otherwise — returning a string for all:true is what broke
// login on Node 20 with "Invalid IP address: undefined"). When DoH is
// unavailable, fall back to the system resolver.
const TOKEN_HOST = 'oauth.zaloapp.com';
const DOH_URLS = [
  'https://dns.google/resolve?name=oauth.zaloapp.com&type=A',
  'https://cloudflare-dns.com/dns-query?name=oauth.zaloapp.com&type=A',
];

async function resolveEdgeIps() {
  for (const url of DOH_URLS) {
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/dns-json' },
        signal: AbortSignal.timeout(5000),
      });
      const data = await res.json().catch(() => ({}));
      const ips = (data.Answer || [])
        .filter((a) => a.type === 1 && /^(\d+\.){3}\d+$/.test(a.data || ''))
        .map((a) => a.data);
      if (ips.length) return [...new Set(ips)];
    } catch (e) {
      console.error('zalo DoH failed for', url, ':', e.message);
    }
  }
  return [];
}

// A dns.lookup function that answers oauth.zaloapp.com from the given
// IPs and passes every other host to the system resolver.
function lookupForIps(ips) {
  const origLookup = dns.lookup.bind(dns);
  return function (hostname, options, callback) {
    if (typeof options === 'function') {
      callback = options;
      options = {};
    }
    if (typeof options === 'number') options = { family: options };
    options = options || {};
    if (hostname === TOKEN_HOST) {
      if (options.all) {
        return callback(null, ips.map((ip) => ({ address: ip, family: 4 })));
      }
      return callback(null, ips[0], 4);
    }
    return origLookup(hostname, options, callback);
  };
}

// Build the callback URL exactly once from a single origin.
// Priority: ZALO_CALLBACK_URL env > PUBLIC_URL env > request origin.
// (Never concatenate two origins — that was a bug in the old site.)
function getCallbackUrl(req) {
  if (process.env.ZALO_CALLBACK_URL) return process.env.ZALO_CALLBACK_URL;
  if (process.env.PUBLIC_URL) {
    return process.env.PUBLIC_URL.replace(/\/+$/, '') + '/auth/zalo/callback';
  }
  if (req) {
    const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
    const host = req.get('host');
    return `${proto}://${host}/auth/zalo/callback`;
  }
  throw new Error('Chưa cấu hình Callback URL. Đặt ZALO_CALLBACK_URL hoặc PUBLIC_URL.');
}

function buildAuthUrl(appId, redirectUri, state) {
  const u = new URL(AUTH_URL);
  u.searchParams.set('app_id', appId);
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('state', state);
  return u.toString();
}

function newState() {
  return crypto.randomBytes(24).toString('hex');
}

// Fetch with retry: Zalo's API can be slow/unreachable from some networks
// (Railway -> Zalo took ~8s in a plain curl test), so a single 15s fetch
// is not enough. Retry network failures up to 3 times with a 30s timeout.
async function fetchWithRetry(url, options, attempts) {
  const tries = attempts || 3;
  let lastErr = null;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, {
        ...options,
        signal: AbortSignal.timeout(30000),
      });
      return res;
    } catch (e) {
      lastErr = e;
      // Only retry network-level failures ("fetch failed"); an HTTP error
      // response is not an exception and returns normally above.
      const cause = e.cause ? ' (' + (e.cause.code || e.cause.message) + ')' : '';
      console.error(`zalo fetch attempt ${i + 1}/${tries} failed:`, e.message + cause);
      if (i < tries - 1) await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
    }
  }
  throw lastErr;
}

// POST via https.request. An optional `lookup` (from lookupForIps)
// pins the connection to freshly resolved edge IPs; without it the
// system resolver is used.
function postTokenRequest(appId, appSecret, code, lookup) {
  return new Promise((resolve, reject) => {
    const body = new URLSearchParams({
      app_id: appId,
      code,
      // Zalo requires grant_type=authorization_code; without it the API
      // answers "Invalid grant type" (this was hidden behind the network
      // errors until the transport started working on 10/12).
      grant_type: 'authorization_code',
    }).toString();
    const req = https.request(
      {
        hostname: TOKEN_HOST,
        port: 443,
        path: '/v4/access_token',
        method: 'POST',
        lookup,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(body),
          secret_key: appSecret,
        },
        timeout: 30000,
      },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, data: JSON.parse(data) });
          } catch {
            resolve({ status: res.statusCode, data: {} });
          }
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('Token request timed out')));
    req.on('error', reject);
    req.end(body);
  });
}

async function exchangeCode(appId, appSecret, code) {
  let lastErr = null;
  let cachedIps = null;
  let cacheAt = 0;
  for (let i = 0; i < 3; i++) {
    try {
      // Fresh edge IPs per attempt (Zalo rotates them every ~30s). On a
      // failed attempt the cache is dropped so the next attempt
      // re-resolves instead of retrying a dead edge.
      if (!cachedIps || Date.now() - cacheAt > 20000) {
        cachedIps = await resolveEdgeIps().catch(() => []);
        cacheAt = Date.now();
      }
      const lookup = cachedIps.length ? lookupForIps(cachedIps) : undefined;
      const { status, data } = await postTokenRequest(appId, appSecret, code, lookup);
      if (status !== 200 || !data.access_token) {
        const msg = data.error_description || data.error_name || data.error || `Zalo trả về lỗi HTTP ${status}`;
        throw new Error('Zalo không cấp được mã đăng nhập: ' + msg);
      }
      return data.access_token;
    } catch (e) {
      lastErr = e;
      cachedIps = null;
      // A Zalo API error (not a network error) must not be retried.
      if (e.message.startsWith('Zalo không cấp được mã đăng nhập')) throw e;
      console.error(`zalo token attempt ${i + 1}/3 failed:`, e.message);
      if (i < 2) await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
    }
  }
  throw lastErr;
}

async function getProfile(accessToken) {
  const u = new URL(PROFILE_URL);
  u.searchParams.set('fields', 'id,name,picture');
  const res = await fetchWithRetry(u.toString(), { headers: { access_token: accessToken } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.id) {
    const detail = data.error_description || data.message || data.error_name || data.error || res.status;
    throw new Error('Không đọc được thông tin tài khoản Zalo: ' + detail);
  }
  return {
    id: String(data.id),
    name: data.name || 'Thành viên Zalo',
    avatar: data.picture && data.picture.data ? data.picture.data.url : null,
  };
}

// Download the avatar to public/avatars/zalo_<id>.jpg so it keeps working
// even if Zalo changes the picture URL. Returns the local path, or the
// remote URL when the download fails.
async function saveAvatar(zaloId, remoteUrl, avatarsDir) {
  if (!remoteUrl) return null;
  try {
    const res = await fetchWithRetry(remoteUrl, {}, 2);
    if (!res.ok) return remoteUrl;
    const buf = Buffer.from(await res.arrayBuffer());
    const fileName = `zalo_${zaloId}.jpg`;
    fs.mkdirSync(avatarsDir, { recursive: true });
    fs.writeFileSync(path.join(avatarsDir, fileName), buf);
    return `/avatars/${fileName}`;
  } catch {
    return remoteUrl;
  }
}

module.exports = {
  getCallbackUrl,
  buildAuthUrl,
  newState,
  exchangeCode,
  getProfile,
  saveAvatar,
  resolveEdgeIps,
};
