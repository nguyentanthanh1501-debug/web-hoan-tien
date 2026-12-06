// zalo.js — real Zalo OAuth login (oauth.zaloapp.com v4).
// Flow: member clicks "Đăng nhập bằng Zalo" -> Zalo authorize page ->
// callback with ?code&state -> server exchanges the code for an access
// token using the App Secret -> reads Zalo id, display name and avatar.
// Zalo does NOT share the phone number via OAuth, so members add a contact
// phone on the Account page afterwards.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const AUTH_URL = 'https://oauth.zaloapp.com/v4/permission';
const TOKEN_URL = 'https://oauth.zaloapp.com/v4/access_token';
const PROFILE_URL = 'https://graph.zalo.me/v2.0/me';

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

async function exchangeCode(appId, appSecret, code) {
  const body = new URLSearchParams({
    app_id: appId,
    app_secret: appSecret,
    code,
  });
  const res = await fetchWithRetry(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    const msg = data.error_description || data.error || `Zalo trả về lỗi HTTP ${res.status}`;
    throw new Error('Zalo không cấp được mã đăng nhập: ' + msg);
  }
  return data.access_token;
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
