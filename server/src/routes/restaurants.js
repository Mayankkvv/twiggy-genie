import { withBagRules } from '../services/restrictions.js';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import {
  getMenu,
  searchDishesAcrossCity,
  searchRestaurants,
} from '../services/restaurants.js';

const router = Router();

const boolParam = (defaultVal) =>
  z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .default(defaultVal);

const searchQuerySchema = z.object({
  city: z.string().trim().optional(),
  cuisine: z.string().trim().optional(),
  q: z.string().trim().optional(),
  query: z.string().trim().optional(),
  veg: boolParam(false),
  maxTotal: z.coerce.number().nonnegative().optional(),
  maxPrice: z.coerce.number().min(1).optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  maxEtaMinutes: z.coerce.number().min(1).optional(),
  minSpice: z.coerce.number().min(0).max(5).optional(),
  maxSpice: z.coerce.number().min(0).max(5).optional(),
  onlyOpen: boolParam(true),
  limit: z.coerce.number().int().min(1).max(30).default(10),
});

const menuQuerySchema = z.object({
  q: z.string().trim().optional(),
  query: z.string().trim().optional(),
  veg: boolParam(false),
  maxTotal: z.coerce.number().nonnegative().optional(),
  maxPrice: z.coerce.number().min(1).optional(),
  minSpice: z.coerce.number().min(0).max(5).optional(),
  maxSpice: z.coerce.number().min(0).max(5).optional(),
  maxEtaMinutes: z.coerce.number().min(1).optional(),
  includeUnsafe: boolParam(false),
});

const dishSearchSchema = z.object({
  city: z.string().trim().optional(),
  cuisine: z.string().trim().optional(),
  q: z.string().trim().optional(),
  query: z.string().trim().optional(),
  veg: boolParam(false),
  maxTotal: z.coerce.number().nonnegative().optional(),
  maxPrice: z.coerce.number().min(1).optional(),
  minSpice: z.coerce.number().min(0).max(5).optional(),
  maxSpice: z.coerce.number().min(0).max(5).optional(),
  maxEtaMinutes: z.coerce.number().min(1).optional(),
  sortBy: z.enum(['rating', 'price', 'eta', 'spice_asc', 'spice_desc']).default('rating'),
  limit: z.coerce.number().int().min(1).max(30).default(15),
});

router.get('/restaurants', requireAuth, async (req, res) => {
  const params = searchQuerySchema.parse(req.query);
  const data = await searchRestaurants({
    user: await withBagRules(req.user),
    city: params.city,
    cuisine: params.cuisine,
    query: params.query || params.q,
    maxPrice: params.maxPrice,
    veg: params.veg,
    maxTotal: params.maxTotal,
    minRating: params.minRating,
    maxEtaMinutes: params.maxEtaMinutes,
    minSpice: params.minSpice,
    maxSpice: params.maxSpice,
    onlyOpen: params.onlyOpen,
    limit: params.limit,
    source: 'rest',
  });
  res.json({ ok: true, ...data });
});

router.get('/restaurants/:id/menu', requireAuth, async (req, res) => {
  const params = menuQuerySchema.parse(req.query);
  const data = await getMenu({
    user: await withBagRules(req.user),
    restaurantId: req.params.id,
    query: params.query || params.q,
    maxPrice: params.maxPrice,
    veg: params.veg,
    maxTotal: params.maxTotal,
    minSpice: params.minSpice,
    maxSpice: params.maxSpice,
    maxEtaMinutes: params.maxEtaMinutes,
    includeUnsafe: params.includeUnsafe,
    source: 'rest',
  });
  res.json({ ok: true, ...data });
});

router.get('/dishes/search', requireAuth, async (req, res) => {
  const params = dishSearchSchema.parse(req.query);
  const data = await searchDishesAcrossCity({
    user: await withBagRules(req.user),
    city: params.city,
    cuisine: params.cuisine,
    query: params.query || params.q,
    maxPrice: params.maxPrice,
    veg: params.veg,
    maxTotal: params.maxTotal,
    minSpice: params.minSpice,
    maxSpice: params.maxSpice,
    maxEtaMinutes: params.maxEtaMinutes,
    sortBy: params.sortBy,
    limit: params.limit,
  });
  res.json({ ok: true, ...data });
});

export default router;
