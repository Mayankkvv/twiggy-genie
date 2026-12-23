import { Router } from 'express';
import { z } from 'zod';
import User from '../models/User.js';
import { ALLERGENS, CITIES, CITY_CENTERS, DIETS } from '../config/constants.js';
import { requireAuth, serializeUser } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

const updateProfileSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    city: z.enum(CITIES).optional(),
    address: z.string().trim().min(3).max(250).optional(),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    diet: z.enum(DIETS).optional(),
    allergens: z.array(z.enum(ALLERGENS)).optional(),
    budget: z.coerce.number().min(50).max(50000).optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'Provide at least one profile field to update.',
  });

router.get('/', async (req, res) => {
  res.json({ ok: true, user: serializeUser(req.user) });
});

async function handleProfileUpdate(req, res) {
  const data = updateProfileSchema.parse(req.body || {});
  const updates = {};

  if (data.name !== undefined) updates.name = data.name;
  if (data.city !== undefined) {
    updates['profile.city'] = data.city;
    if (data.lat === undefined || data.lng === undefined) {
      updates['profile.location'] = CITY_CENTERS[data.city] || CITY_CENTERS.Bengaluru;
    }
  }
  if (data.lat !== undefined && data.lng !== undefined) {
    updates['profile.location'] = { lat: data.lat, lng: data.lng };
  }
  if (data.address !== undefined) updates['profile.address'] = data.address;
  if (data.diet !== undefined) updates['profile.diet'] = data.diet;
  if (data.allergens !== undefined) updates['profile.allergens'] = [...new Set(data.allergens)];
  if (data.budget !== undefined) updates['profile.budget'] = data.budget;

  const updated = await User.findByIdAndUpdate(
    req.user._id,
    { $set: updates },
    { returnDocument: 'after', runValidators: true }
  ).lean();

  res.json({ ok: true, user: serializeUser(updated) });
}

router.patch('/', handleProfileUpdate);
router.put('/', handleProfileUpdate);

export default router;