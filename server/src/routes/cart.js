import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import {
  addToCart,
  clearCart,
  removeFromCart,
  updateCartItem,
  viewCart,
} from '../services/cart.js';

const router = Router();
router.use(requireAuth);

const addItemSchema = z.object({
  maxTotal: z.number().nonnegative().optional(),
  dishId: z.string().trim().min(1, 'dishId is required.'),
  quantity: z.coerce.number().int().min(1).max(50).default(1),
  clearIfDifferentRestaurant: z.boolean().optional().default(false),
});

const updateItemSchema = z.object({
  maxTotal: z.number().nonnegative().optional(),
  quantity: z.coerce.number().int().min(0).max(50),
});

router.get('/', async (req, res) => {
  const cart = await viewCart({ user: req.user });
  res.json({ ok: true, cart });
});

router.post('/items', async (req, res) => {
  const data = addItemSchema.parse(req.body || {});
  const cart = await addToCart({
    maxTotal: data.maxTotal,
    user: req.user,
    dishId: data.dishId,
    quantity: data.quantity,
    clearIfDifferentRestaurant: data.clearIfDifferentRestaurant,
    source: 'rest',
  });
  res.status(201).json({ ok: true, cart });
});

router.patch('/items/:dishId', async (req, res) => {
  const data = updateItemSchema.parse(req.body || {});
  const cart = await updateCartItem({
    maxTotal: data.maxTotal,
    user: req.user,
    dishId: req.params.dishId,
    quantity: data.quantity,
    source: 'rest',
  });
  res.json({ ok: true, cart });
});

router.delete('/items/:dishId', async (req, res) => {
  const cart = await removeFromCart({ user: req.user, dishId: req.params.dishId });
  res.json({ ok: true, cart });
});

router.delete('/', async (req, res) => {
  const cart = await clearCart({ user: req.user });
  res.json({ ok: true, cart });
});

export default router;
