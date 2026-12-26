import { restrictUser } from './restrictions.js';
import Cart from '../models/Cart.js';
import Dish from '../models/Dish.js';
import Restaurant from '../models/Restaurant.js';
import { CITY_CENTERS } from '../config/constants.js';
import {
  ServiceError,
  assertDishAllowedForUser,
  assertRestaurantOpen,
  calculateDeliveryFee,
  checkTotal,
  tighterLimit,
  estimateTravelMinutes,
  getHighValueThreshold,
  haversineKm,
} from './guardrails.js';

function getUserLocation(user) {
  const loc = user?.profile?.location;
  if (loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lng)) {
    return { lat: loc.lat, lng: loc.lng };
  }
  return CITY_CENTERS[user?.profile?.city] || CITY_CENTERS.Bengaluru;
}

export async function formatCartResponse(cart, user, restaurantDoc = null) {
  const budget = user?.profile?.budget ?? 500;
  const highValueThreshold = getHighValueThreshold();

  if (!cart || !cart.items || cart.items.length === 0) {
    return {
      restaurantId: null,
      restaurantName: null,
      items: [],
      itemCount: 0,
      subtotal: 0,
      deliveryFee: 0,
      total: 0,
      etaMinutes: null,
      travelMinutes: null,
      budget,
      exceedsBudget: false,
      highValueThreshold,
      requiresHighValueConfirm: false,
    };
  }

  const restaurant =
    restaurantDoc ||
    (cart.restaurantId
      ? await Restaurant.findOne({ id: cart.restaurantId }).lean()
      : null);

  const subtotal = cart.items.reduce(
    (sum, item) => sum + Number(item.price) * Number(item.quantity),
    0
  );
  const deliveryFee = calculateDeliveryFee(subtotal);
  const total = subtotal + deliveryFee;
  const itemCount = cart.items.reduce((sum, item) => sum + Number(item.quantity), 0);

  let travelMinutes = null;
  let etaMinutes = null;
  if (restaurant) {
    const userLoc = getUserLocation(user);
    const dist = haversineKm(restaurant.lat, restaurant.lng, userLoc.lat, userLoc.lng);
    travelMinutes = estimateTravelMinutes(dist);
    const maxPrep = Math.max(...cart.items.map((i) => Number(i.prep_minutes)));
    etaMinutes = maxPrep + travelMinutes;
  }

  return {
    restaurantId: cart.restaurantId,
    restaurantName: restaurant?.name || cart.restaurantName,
    restaurantIsOpen: restaurant ? Boolean(restaurant.is_open) : null,
    maxTotal: cart.maxTotal ?? null,
    groupExpiresAt: cart.groupExpiresAt > new Date() ? cart.groupExpiresAt.toISOString() : undefined,
    items: cart.items.map((item) => ({
      dishId: item.dishId,
      name: item.name,
      price: item.price,
      quantity: item.quantity,
      lineTotal: item.price * item.quantity,
      veg_type: item.veg_type,
      jain_friendly: item.jain_friendly,
      spice_level: item.spice_level,
      allergens: item.allergens,
      prep_minutes: item.prep_minutes,
    })),
    itemCount,
    subtotal,
    deliveryFee,
    total,
    travelMinutes,
    etaMinutes,
    budget,
    exceedsBudget: total > budget,
    highValueThreshold,
    requiresHighValueConfirm: total > highValueThreshold,
  };
}

export async function viewCart({ user }) {
  const cart = await Cart.findOne({ userId: user._id }).lean();
  return formatCartResponse(cart, user);
}

async function saveCart(cart, maxTotal, sharedCart) {
  const limit = tighterLimit(cart.maxTotal, maxTotal);
  const subtotal = cart.items.reduce((sum, line) => sum + line.quantity * line.price, 0);
  checkTotal(subtotal + calculateDeliveryFee(subtotal), limit);
  cart.maxTotal = limit;
  cart.checkoutId = null;
  if (sharedCart) {
    const result = await Cart.updateOne({
      _id: sharedCart._id, userId:sharedCart.userId, restaurantId:sharedCart.restaurantId,
      updatedAt:sharedCart.updatedAt, groupDigest:sharedCart.groupDigest,
      groupExpiresAt:{ $gt:new Date() }, checkoutId:null,
    }, { $set:{ items:cart.items } });
    if (!result.matchedCount) throw new ServiceError(409, 'GROUP_CHANGED', 'Refresh the group.');
    return;
  }
  if (cart.isModified('restaurantId')) {
    cart.groupDigest = undefined;
    cart.groupExpiresAt = undefined;
  }
  await cart.save();
}

export async function addToCart({
  user,
  sharedCart,
  dishId,
  quantity,
  replaceDishId,
  maxTotal,
  clearIfDifferentRestaurant = false,
  source = 'rest',
}) {
  const normalizedDishId = String(dishId || '').trim().toUpperCase();
  const dish = await Dish.findOne({ id: normalizedDishId }).lean();
  if (!dish) {
    throw new ServiceError(
      404,
      'DISH_NOT_FOUND',
      `Dish "${dishId}" was not found.`
    );
  }

  const restaurant = await Restaurant.findOne({ id: dish.restaurant_id }).lean();
  await assertRestaurantOpen(restaurant, { userId: user._id, source });
  let cart = await Cart.findOne({ userId: user._id });
  user = restrictUser(user, cart?.orderRules);
  await assertDishAllowedForUser({ dish, user, source, action: 'add_to_cart' });
  // Change the in-memory copy only. A failed swap must leave the saved cart intact.
  let previous;
  if (replaceDishId) {
    previous = cart?.items.find((item) => item.dishId === replaceDishId.toUpperCase());
    if (!previous) throw new ServiceError(404, 'ITEM_NOT_IN_CART', 'The dish to replace is not in the cart.');
    cart.items = cart.items.filter((item) => item.dishId !== previous.dishId);
  }
  const qty = Number(quantity ?? previous?.quantity ?? 1);
  if (!Number.isInteger(qty) || qty < 1 || qty > 50) {
    throw new ServiceError(400, 'INVALID_QUANTITY', 'Quantity must be a whole number between 1 and 50.');
  }

  if (
    cart &&
    cart.items.length > 0 &&
    cart.restaurantId &&
    cart.restaurantId !== restaurant.id
  ) {
    if (!clearIfDifferentRestaurant) {
      throw new ServiceError(
        409,
        'DIFFERENT_RESTAURANT',
        `Your cart already contains items from "${cart.restaurantName}" (${cart.restaurantId}). Clear the cart first or confirm switching to "${restaurant.name}" (${restaurant.id}).`,
        {
          currentRestaurantId: cart.restaurantId,
          currentRestaurantName: cart.restaurantName,
          newRestaurantId: restaurant.id,
          newRestaurantName: restaurant.name,
        }
      );
    }
    cart.items = [];
  }

  if (!cart) {
    cart = new Cart({
      userId: user._id,
      restaurantId: restaurant.id,
      restaurantName: restaurant.name,
      items: [],
    });
  } else {
    cart.restaurantId = restaurant.id;
    cart.restaurantName = restaurant.name;
  }

  const existing = cart.items.find((item) => item.dishId === dish.id);
  if (existing) {
    const newQty = existing.quantity + qty;
    if (newQty > 50) {
      throw new ServiceError(
        400,
        'MAX_QUANTITY_EXCEEDED',
        'Maximum quantity per dish is 50.'
      );
    }
    existing.quantity = newQty;
    existing.price = dish.price;
    existing.prep_minutes = dish.prep_minutes;
  } else {
    cart.items.push({
      dishId: dish.id,
      name: dish.name,
      price: dish.price,
      veg_type: dish.veg_type,
      jain_friendly: dish.jain_friendly,
      spice_level: dish.spice_level,
      allergens: dish.allergens,
      prep_minutes: dish.prep_minutes,
      quantity: qty,
    });
  }

  if (user.orderRules?.length) cart.orderRules.addToSet(...user.orderRules);
  await saveCart(cart, maxTotal, sharedCart);
  return formatCartResponse(cart.toObject(), user, restaurant);
}

export async function updateCartItem({ user, dishId, quantity, maxTotal, source = 'rest' }) {
  const qty = Number(quantity);
  if (!Number.isInteger(qty) || qty < 0 || qty > 50) {
    throw new ServiceError(
      400,
      'INVALID_QUANTITY',
      'Quantity must be a whole number between 0 and 50.'
    );
  }

  if (qty === 0) {
    return removeFromCart({ user, dishId });
  }

  const normalizedDishId = String(dishId || '').trim().toUpperCase();
  const cart = await Cart.findOne({ userId: user._id });
  if (!cart || cart.items.length === 0) {
    throw new ServiceError(404, 'CART_EMPTY', 'Your cart is empty.');
  }

  const item = cart.items.find((i) => i.dishId === normalizedDishId);
  if (!item) {
    throw new ServiceError(
      404,
      'ITEM_NOT_IN_CART',
      `Dish "${normalizedDishId}" is not in your cart.`
    );
  }

  const dish = await Dish.findOne({ id: normalizedDishId }).lean();
  const restaurant = await Restaurant.findOne({ id: cart.restaurantId }).lean();
  await assertRestaurantOpen(restaurant, { userId: user._id, source });
  user = restrictUser(user, cart.orderRules);
  await assertDishAllowedForUser({ dish, user, source, action: 'update_cart_item' });

  item.quantity = qty;
  item.price = dish.price;
  await saveCart(cart, maxTotal);

  return formatCartResponse(cart.toObject(), user, restaurant);
}

export async function removeFromCart({ user, dishId }) {
  const normalizedDishId = String(dishId || '').trim().toUpperCase();
  const cart = await Cart.findOne({ userId: user._id });
  if (!cart) {
    return formatCartResponse(null, user);
  }

  cart.items = cart.items.filter((i) => i.dishId !== normalizedDishId);
  if (cart.items.length === 0) {
    cart.restaurantId = null;
    cart.restaurantName = null;
    cart.maxTotal = null;
    cart.orderRules = [];
    cart.groupDigest = undefined;
    cart.groupExpiresAt = undefined;
  }

  cart.checkoutId = null;
  await cart.save();
  return formatCartResponse(cart.toObject(), user);
}

export async function clearCart({ user }) {
  await Cart.findOneAndUpdate(
    { userId: user._id },
    { $set: { restaurantId: null, restaurantName: null, items: [], orderRules: [], maxTotal: null, checkoutId: null },
      $unset: { groupDigest:1, groupExpiresAt:1 } },
    { returnDocument: 'after' }
  );
  return formatCartResponse(null, user);
}
