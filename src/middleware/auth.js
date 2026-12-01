const jwt = require('jsonwebtoken');
const { getJwtSecret } = require('../utils/security');

function extractToken(req) {
  const header = req.headers.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    const token = header.slice(7).trim();
    return token.length > 0 && token.length <= 2048 ? token : null;
  }
  return null;
}

function verifyJwt(token) {
  const payload = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
  if (!payload || !Number.isSafeInteger(payload.id) || payload.id < 1) {
    throw new Error('Invalid token payload');
  }
  return payload;
}

function requireAuth(req, res, next) {
  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({ message: 'Silakan masuk terlebih dahulu.' });
  }
  try {
    req.user = verifyJwt(token);
    next();
  } catch (err) {
    if (err.status === 500) return next(err);
    return res.status(401).json({ message: 'Sesi tidak valid atau telah berakhir.' });
  }
}

function optionalAuth(req, _res, next) {
  const token = extractToken(req);
  if (token) {
    try {
      req.user = verifyJwt(token);
    } catch {
      req.user = null;
    }
  }
  next();
}

module.exports = { requireAuth, optionalAuth };
