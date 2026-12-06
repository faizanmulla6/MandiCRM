const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { resolveDataDir, DEFAULT_STAFF_PERMISSIONS, ALL_ADMIN_PERMISSIONS } = require('../db');

const COOKIE_NAME = 'mandi_session';

let cachedSecret = null;
function getSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  if (cachedSecret) return cachedSecret;
  try {
    const dir = resolveDataDir();
    fs.mkdirSync(dir, { recursive: true });
    const secretFile = path.join(dir, '.session_secret');
    if (fs.existsSync(secretFile)) {
      cachedSecret = fs.readFileSync(secretFile, 'utf8').trim();
      if (cachedSecret) return cachedSecret;
    }
    cachedSecret = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, cachedSecret, 'utf8');
    return cachedSecret;
  } catch (_) {
    cachedSecret = crypto.randomBytes(32).toString('hex');
    return cachedSecret;
  }
}

function parseUserPermissions(role, rawPerms) {
  if (role === 'admin') return { ...ALL_ADMIN_PERMISSIONS };
  try {
    const parsed = typeof rawPerms === 'string' ? JSON.parse(rawPerms || '{}') : (rawPerms || {});
    return { ...DEFAULT_STAFF_PERMISSIONS, ...parsed };
  } catch (_) {
    return { ...DEFAULT_STAFF_PERMISSIONS };
  }
}

function signToken(payload) {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSecret()).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyToken(token) {
  if (!token || !token.includes('.')) return null;
  const [data, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', getSecret()).update(data).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (parsed.exp && Date.now() > parsed.exp) return null;
    return parsed;
  } catch (_) {
    return null;
  }
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > -1) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      out[k] = decodeURIComponent(v);
    }
  }
  return out;
}

function setSessionCookie(res, user, ttlMinutes = 60) {
  const mins = Math.max(1, Number(ttlMinutes) || 60);
  const ttlMs = mins * 60 * 1000;
  const maxAgeSec = Math.round(ttlMs / 1000);
  const token = signToken({
    uid: user.id,
    role: user.role,
    exp: Date.now() + ttlMs,
  });
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`);
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

function attachUser(db) {
  return (req, res, next) => {
    const cookies = parseCookies(req);
    const payload = verifyToken(cookies[COOKIE_NAME]);
    if (payload && payload.uid) {
      const user = db.prepare('SELECT id, username, full_name, role, permissions, active FROM users WHERE id = ? AND active = 1').get(payload.uid);
      if (user) {
        req.user = {
          id: user.id,
          username: user.username,
          full_name: user.full_name,
          role: user.role,
          active: user.active,
          permissions: parseUserPermissions(user.role, user.permissions),
        };
        // Sliding 1-hour idle session: refresh cookie when < 55 min left on active API requests
        if (
          req.path &&
          req.path.startsWith('/api/') &&
          req.path !== '/api/auth/logout' &&
          (!payload.exp || (payload.exp - Date.now()) < 55 * 60 * 1000)
        ) {
          setSessionCookie(res, req.user);
        }
      }
    }
    next();
  };
}

function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
}

function requirePerm(permKey) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (req.user.role === 'admin' || (req.user.permissions && req.user.permissions[permKey])) {
      return next();
    }
    return res.status(403).json({ error: `Permission denied (${permKey} privilege required).` });
  };
}

module.exports = {
  setSessionCookie,
  clearSessionCookie,
  attachUser,
  requireAuth,
  requireAdmin,
  requirePerm,
  parseUserPermissions,
};
