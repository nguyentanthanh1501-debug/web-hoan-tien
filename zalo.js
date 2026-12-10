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
// Railway's DNS resolver returns a broken edge for oauth.zaloapp.com
// (202.83.2.14, TCP times out), while public DNS returns 198.18.25.169,
// which answers. Patch dns.lookup globally so every request in this
// process (fetch, https) resolves oauth.zaloapp.com to the good edge.
// This is more robust than a per-request `lookup` option, which behaves
// differently across Node versions (v20 rejected it with
// "Invalid IP address: undefined").
const TOKEN_EDGE_IP = '198.18.25.169';
const _origLookup = dns.lookup.bind(dns);
dns.lookup = function (hostname, options, callback) {
  if (typeof options === 'function') {
    callback = options;
    options = {};
  }
  if (typeof options === 'number') options = { family: options };
  options = options || {};
  if (hostname === 'oauth.zaloapp.com') {
    // Node 20's https.request/fetch ask for ALL addresses (options.all)
    // and expect an array of {address, family}. Returning a single
    // string makes them fail with "Invalid IP address: undefined" —
    // the exact error that broke Zalo login on Railway (Node 20).
    if (options.all) {
      return callback(null, [{ address: TOKEN_EDGE_IP, family: 4 }]);
    }
    return callback(null, TOKEN_EDGE_IP, 4);
  }
  return _origLookup(hostname, options, callback);
};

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

// POST via https.request (not fetch): https.request resolves the host
// through dns.lookup, which is patched above to the working edge.
// fetch (undici) ignores that patch on Node 20, so it keeps hitting the
// broken edge and failing with "fetch failed".
function postTokenRequest(appId, appSecret, code) {
  return new Promise((resolve, reject) => {
    const body = new URLSearchParams({ app_id: appId, app_secret: appSecret, code }).toString();
    const req = https.request(
      {
        hostname: 'oauth.zaloapp.com',
        port: 443,
        path: '/v4/access_token',
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(body),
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
  for (let i = 0; i < 3; i++) {
    try {
      const { status, data } = await postTokenRequest(appId, appSecret, code);
      if (status !== 200 || !data.access_token) {
        const msg = data.error_description || data.error_name || data.error || `Zalo trả về lỗi HTTP ${status}`;
        throw new Error('Zalo không cấp được mã đăng nhập: ' + msg);
      }
      return data.access_token;
    } catch (e) {
      lastErr = e;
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
  u.searchParams.set('access_token', accessToken);
  u.searchParams.set('fields', 'id,name,picture');
  const res = await fetchWithRetry(u.toString(), {});
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.id) {
    throw new Error('Không đọc được thông tin tài khoản Zalo.');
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
};
