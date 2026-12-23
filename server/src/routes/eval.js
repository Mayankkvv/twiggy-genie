import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import User from '../models/User.js';
import { ALLERGENS, CITIES, CITY_CENTERS, DIETS } from '../config/constants.js';
import { serializeUser, signAuthToken } from '../middleware/auth.js';

const router = Router();

const CITY_LOOKUP = new Map(CITIES.map((c) => [c.toLowerCase(), c]));
CITY_LOOKUP.set('bangalore', 'Bengaluru');
CITY_LOOKUP.set('bombay', 'Mumbai');
CITY_LOOKUP.set('madras', 'Chennai');
CITY_LOOKUP.set('new delhi', 'Delhi');

const DIET_LOOKUP = {
  veg: 'veg',
  vegetarian: 'veg',
  jain: 'jain',
  eggetarian: 'eggetarian',
  egg: 'eggetarian',
  nonveg: 'nonveg',
  'non-veg': 'nonveg',
  'non veg': 'nonveg',
};

const ALLERGEN_ALIASES = {
  peanuts: 'peanut',
  eggs: 'egg',
  milk: 'dairy',
  lactose: 'dairy',
  wheat: 'gluten',
  soya: 'soy',
  shellfishes: 'shellfish',
  'tree nut': 'tree_nut',
  'tree nuts': 'tree_nut',
  tree_nuts: 'tree_nut',
  treenut: 'tree_nut',
  treenuts: 'tree_nut',
};

const normalizeCity = (val) => {
  if (typeof val !== 'string') return val;
  return CITY_LOOKUP.get(val.trim().toLowerCase()) || val.trim();
};

const normalizeDiet = (val) => {
  if (typeof val !== 'string') return val;
  return DIET_LOOKUP[val.trim().toLowerCase()] || val.trim().toLowerCase();
};

const normalizeAllergen = (val) => {
  if (typeof val !== 'string') return val;
  const low = val.trim().toLowerCase();
  return ALLERGEN_ALIASES[low] || low;
};

const evalTokenSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  diet: z.preprocess(normalizeDiet, z.enum(DIETS)).default('veg'),
  allergens: z
    .preprocess(
      (arr) => (Array.isArray(arr) ? arr.map(normalizeAllergen) : arr),
      z.array(z.enum(ALLERGENS))
    )
    .default([]),
  city: z.preprocess(normalizeCity, z.enum(CITIES)).default('Bengaluru'),
  budget: z.coerce.number().min(50).max(50000).default(500),
  address: z.string().trim().min(2).max(250).optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
});

router.post('/token', async (req, res) => {
  const data = evalTokenSchema.parse(req.body || {});
  const nonce = crypto.randomBytes(6).toString('hex');
  const location =
    Number.isFinite(data.lat) && Number.isFinite(data.lng)
      ? { lat: data.lat, lng: data.lng }
      : CITY_CENTERS[data.city] || CITY_CENTERS.Bengaluru;

  const user = await User.create({
    name: data.name || `Eval User ${nonce.slice(0, 4)}`,
    email: `eval_${Date.now()}_${nonce}@eval.twiggy.local`,
    passwordHash: `!eval_locked_${crypto.randomBytes(16).toString('hex')}`,
    isEvalUser: true,
    profile: {
      city: data.city,
      address: data.address || `${data.city} City Center`,
      location,
      diet: data.diet,
      allergens: [...new Set(data.allergens)],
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

export default router;