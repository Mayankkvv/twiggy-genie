import { Router } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { restrictUser } from '../services/restrictions.js';
import Cart from '../models/Cart.js';
import User from '../models/User.js';
import { getMenu } from '../services/restaurants.js';
import { addToCart } from '../services/cart.js';
import { ServiceError } from '../services/guardrails.js';

const router = Router();
router.use(requireAuth);
const digest = key => createHash('sha256').update(key).digest('hex');
const invite = z.string().regex(/^[a-f0-9]{48}$/);
const inactive = () => new ServiceError(410, 'INVITE_CLOSED', 'This group link has expired or closed.');

router.post('/', async (req, res) => {
  const key = randomBytes(24).toString('hex');
  const groupExpiresAt = new Date(Date.now() + 30 * 60_000);
  const result = await Cart.updateOne(
    { userId:req.user._id, 'items.0':{ $exists:true } },
    { $set:{ groupDigest:digest(key), groupExpiresAt, checkoutId:null } }
  );
  if (!result.matchedCount) throw new ServiceError(409, 'CART_EMPTY', 'Add a dish to start a group.');
  res.json({ key, groupExpiresAt });
});

router.delete('/', async (req, res) => {
  await Cart.updateOne({ userId:req.user._id }, { $unset:{ groupDigest:1, groupExpiresAt:1 } });
  res.json({ ok:true });
});

// The capability travels in a POST body, never in server URLs. Expose only the shared menu.
async function sharedMenu(req) {
  const groupDigest = digest(invite.parse(req.body?.key));
  const cart = await Cart.findOne({ groupDigest, groupExpiresAt:{ $gt:new Date() } }).lean();
  if (!cart) throw inactive();
  const account = await User.findById(cart.userId).lean();
  const owner = account && restrictUser(account, cart.orderRules);
  if (!owner || owner.profile.city !== req.user.profile.city) throw inactive();
  const [host, guest] = await Promise.all([owner, req.user].map(user =>
    getMenu({ user, restaurantId:cart.restaurantId })));
  if (!host.restaurant.orderable) throw inactive();
  const allowed = new Set(host.dishes.filter(d => d.safeForUser).map(d => d.id));
  const dishes = guest.dishes.filter(d => d.safeForUser && allowed.has(d.id));
  return { cart, owner, dishes };
}

router.post('/menu', async (req, res) => {
  const { cart, dishes } = await sharedMenu(req);
  res.json({ restaurantName:cart.restaurantName, dishes });
});

router.post('/items', async (req, res) => {
  const { cart, owner, dishes } = await sharedMenu(req);
  const dishId = z.string().parse(req.body.dishId);
  if (!dishes.some(d => d.id === dishId)) {
    throw new ServiceError(409, 'GROUP_DISH_BLOCKED', 'Choose a dish from the shared menu.');
  }
  try {
    await addToCart({ user:owner, dishId, quantity:1, sharedCart:cart });
  } catch (error) {
    // Never expose host profile, budget, cart or checkout details to a guest.
    if (!(error instanceof ServiceError)) throw error;
    throw new ServiceError(409, 'GROUP_CHANGED', 'The group changed or reached a limit. Refresh the menu.');
  }
  res.json({ ok:true });
});

export default router;
