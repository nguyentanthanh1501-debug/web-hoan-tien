// auth.js — password hashing, session tokens, auth middleware.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('./db');

const SESSION_COOKIE = 'session';
const SESSION_DAYS = 30;

function hashPassword(password) {
  return bcrypt.hashSync(password, 10);
}

function verifyPassword(password, hash) {
  if (!hash) return false;
  try {
    return bcrypt.compareSync(password, hash);
  } catch {
    return false;
  }
}

function normalizePhone(phone) {
  return String(phone || '').replace(/[\s.\-()]/g, '').trim();
}

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 3600 * 1000);
  await db.query(
    'INSERT INTO sessions (token, user_id, expires_at) VALUES ($1, $2, $3)',
    [token, userId, expires]
  );
  return token;
}

async function getUserByToken(token) {
  if (!token) return null;
  const row = await db.one(
    `SELECT u.* FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token = $1 AND s.expires_at > now() AND u.is_active = TRUE`,
    [token]
  );
  return row;
}

async function destroySession(token) {
  if (!token) return;
  await db.query('DELETE FROM sessions WHERE token = $1', [token]);
}

function setSessionCookie(res, token) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: SESSION_DAYS * 24 * 3600 * 1000,
    path: '/',
  });
}

function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

// Public user shape — never includes password_hash.
function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    name: u.name,
    phone: u.phone,
    avatar_url: u.avatar_url,
    zalo_id: u.zalo_id,
    is_admin: u.is_admin,
    created_at: u.created_at,
  };
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ ok: false, error: 'Bạn cần đăng nhập trước.' });
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ ok: false, error: 'Bạn cần đăng nhập trước.' });
  if (!req.user.is_admin) return res.status(403).json({ ok: false, error: 'Chỉ quản trị viên mới dùng được mục này.' });
  next();
}

module.exports = {
  SESSION_COOKIE,
  hashPassword,
  verifyPassword,
  normalizePhone,
  createSession,
  getUserByToken,
  destroySession,
  setSessionCookie,
  clearSessionCookie,
  publicUser,
  requireAuth,
  requireAdmin,
};
