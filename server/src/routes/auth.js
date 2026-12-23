import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import User from '../models/User.js';
import { ALLERGENS, CITIES, CITY_CENTERS, DIETS } from '../config/constants.js';
import { ServiceError } from '../services/guardrails.js';
import { requireAuth, serializeUser, signAuthToken } from '../middleware/auth.js';

const router = Router();

const signupSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(100),
  email: z.string().trim().toLowerCase().email('Valid email is required.'),
  password: z.string().min(6, 'Password must be at least 6 characters.').max(128),
  city: z.enum(CITIES).default('Bengaluru'),
  address: z.string().trim().min(3, 'Delivery address must be at least 3 characters.').max(250).optional(),
  diet: z.enum(DIETS).default('veg'),
  allergens: z.array(z.enum(ALLERGENS)).default([]),
  budget: z.coerce.number().min(50).max(50000).default(500),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid email is required.'),
  password: z.string().min(1, 'Password is required.'),
});

router.post('/signup', async (req, res) => {
  const data = signupSchema.parse(req.body);

  const existing = await User.findOne({ email: data.email }).lean();
  if (existing) {
    throw new ServiceError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
  }

  const passwordHash = await bcrypt.hash(data.password, 10);
  const uniqueAllergens = [...new Set(data.allergens)];
  const location = CITY_CENTERS[data.city] || CITY_CENTERS.Bengaluru;

  const user = await User.create({
    name: data.name,
    email: data.email,
    passwordHash,
    isEvalUser: false,
    profile: {
      city: data.city,
      address: data.address || `${data.city} City Center`,
      location,
      diet: data.diet,
      allergens: uniqueAllergens,
      budget: data.budget,
    },
  });

  const token = signAuthToken(user);
  res.status(201).json({
    ok: true,
    token,
    user: serializeUser(user),
  });
});

router.post('/login', async (req, res) => {
  const data = loginSchema.parse(req.body);

  const user = await User.findOne({ email: data.email }).select('+passwordHash');
  if (!user || user.isEvalUser) {
    throw new ServiceError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  const valid = await bcrypt.compare(data.password, user.passwordHash);
  if (!valid) {
    throw new ServiceError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  const token = signAuthToken(user);
  res.json({
    ok: true,
    token,
    user: serializeUser(user),
  });
});

router.get('/me', requireAuth, async (req, res) => {
  res.json({
    ok: true,
    user: serializeUser(req.user),
  });
});

export default router;