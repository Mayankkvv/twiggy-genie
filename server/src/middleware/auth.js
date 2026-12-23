import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { ServiceError } from '../services/guardrails.js';

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error('JWT_SECRET is missing or too short (minimum 16 chars) in server/.env');
  }
  return secret;
}

export function signAuthToken(user) {
  return jwt.sign(
    {
      sub: String(user._id),
      isEvalUser: Boolean(user.isEvalUser),
    },
    getJwtSecret(),
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
}

export function serializeUser(user) {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    isEvalUser: Boolean(user.isEvalUser),
    profile: {
      city: user.profile?.city,
      address: user.profile?.address,
      location: user.profile?.location,
      diet: user.profile?.diet,
      allergens: user.profile?.allergens || [],
      budget: user.profile?.budget ?? 500,
    },
    createdAt: user.createdAt,
  };
}

export async function authenticateBearerToken(token) {
  if (!token || typeof token !== 'string') {
    throw new ServiceError(401, 'AUTH_REQUIRED', 'Missing Bearer authorization token.');
  }

  let payload;
  try {
    payload = jwt.verify(token.trim(), getJwtSecret());
  } catch (err) {
    const code = err.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN';
    throw new ServiceError(401, code, 'Invalid or expired authorization token.');
  }

  const user = await User.findById(payload.sub).lean();
  if (!user) {
    throw new ServiceError(401, 'USER_NOT_FOUND', 'Account associated with this token no longer exists.');
  }

  return user;
}

export function extractBearerToken(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

export async function requireAuth(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    throw new ServiceError(
      401,
      'AUTH_REQUIRED',
      'Authorization header must be in the format: Bearer <token>'
    );
  }
  req.user = await authenticateBearerToken(token);
  req.authToken = token;
  next();
}