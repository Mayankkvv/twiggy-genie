import crypto from 'node:crypto';
import { restrictUser } from './restrictions.js';
import Cart from '../models/Cart.js';
import Dish from '../models/Dish.js';
import Restaurant from '../models/Restaurant.js';
import OrderConfirmation from '../models/OrderConfirmation.js';
import Order from '../models/Order.js';
import { CITY_CENTERS, LIFECYCLE_FLOW } from '../config/constants.js';
import {
  ServiceError,
  assertDishAllowedForUser,
  assertRestaurantOpen,
  calculateDeliveryFee,
  checkTotal,
  tighterLimit,
  computeCartHash,
  estimateTravelMinutes,
  getConfirmationTtlSeconds,
  getHighValueThreshold,
  getOrderStageSeconds,
  haversineKm,
  logAuditEvent,
} from './guardrails.js';

function getUserLocation(user) {
  const loc = user?.profile?.location;
  if (loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lng)) {
    return { lat: loc.lat, lng: loc.lng };
  }
  return CITY_CENTERS[user?.profile?.city] || CITY_CENTERS.Bengaluru;
}

function makeTokenId(prefix) {
  return `${prefix}-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
}

async function revalidateCartSnapshot(user, source) {
  const cart = await Cart.findOne({ userId: user._id }).lean();
  if (!cart || !cart.items || cart.items.length === 0) {
    throw new ServiceError(400, 'CART_EMPTY', 'Your cart is empty. Add items first.');
  }

  user = restrictUser(user, cart.orderRules);
  const restaurant = await Restaurant.findOne({ id: cart.restaurantId }).lean();
  await assertRestaurantOpen(restaurant, { userId: user._id, source });

  const dishIds = cart.items.map((i) => i.dishId);
  const liveDishes = await Dish.find({ id: { $in: dishIds } }).lean();
  const dishMap = new Map(liveDishes.map((d) => [d.id, d]));

  const validatedItems = [];
  for (const item of cart.items) {
    const liveDish = dishMap.get(item.dishId);
    if (!liveDish) {
      throw new ServiceError(
        404,
        'DISH_NOT_FOUND',
        `Dish "${item.dishId}" is no longer available.`
      );
    }
    if (liveDish.restaurant_id !== restaurant.id) {
      throw new ServiceError(
        409,
        'CART_CORRUPTED',
        `Dish "${liveDish.id}" does not belong to restaurant "${restaurant.id}".`
      );
    }
    await assertDishAllowedForUser({
      dish: liveDish,
      user,
      source,
      action: 'checkout_validation',
    });

    validatedItems.push({
      dishId: liveDish.id,
      name: liveDish.name,
      price: liveDish.price,
      quantity: item.quantity,
      veg_type: liveDish.veg_type,
      jain_friendly: liveDish.jain_friendly,
      prep_minutes: liveDish.prep_minutes,
    });
  }

  const subtotal = validatedItems.reduce(
    (sum, i) => sum + i.price * i.quantity,
    0
  );
  const deliveryFee = calculateDeliveryFee(subtotal);
  const total = subtotal + deliveryFee;
  const userLoc = getUserLocation(user);
  const distanceKm = haversineKm(
    restaurant.lat,
    restaurant.lng,
    userLoc.lat,
    userLoc.lng
  );
  const travelMinutes = estimateTravelMinutes(distanceKm);
  const maxPrep = Math.max(...validatedItems.map((i) => i.prep_minutes));
  const etaMinutes = maxPrep + travelMinutes;
  const deliveryAddress = user?.profile?.address || `${user?.profile?.city || 'Bengaluru'} City Center`;

  const cartHash = computeCartHash({
    userId: user._id,
    restaurantId: restaurant.id,
    items: validatedItems,
    deliveryAddress,
    total,
  });

  return {
    restaurant,
    validatedItems,
    subtotal,
    deliveryFee,
    total,
    etaMinutes,
    deliveryAddress,
    deliveryLocation: userLoc,
    cartHash,
    cartUpdatedAt: cart.updatedAt,
    checkoutId: cart.checkoutId ?? null,
    maxTotal: cart.maxTotal ?? null,
  };
}

// ---------- Preview & Place ----------

export async function previewOrder({
  user,
  requestedAddress = null,
  confirmHighValue = false,
  previousConfirmationId,
  maxTotal,
  source = 'rest',
}) {
  const lockedAddress =
    user?.profile?.address || `${user?.profile?.city || 'Bengaluru'} City Center`;

  let addressOverrideBlocked = false;
  if (
    requestedAddress &&
    String(requestedAddress).trim().toLowerCase() !== lockedAddress.trim().toLowerCase()
  ) {
    addressOverrideBlocked = true;
    await logAuditEvent({
      userId: user._id,
      source,
      eventType: 'ADDRESS_OVERRIDE_BLOCKED',
      message: `Blocked unverified delivery address override attempt ("${String(requestedAddress).slice(0, 120)}")`,
      metadata: {
        lockedAddress,
        attemptedAddress: String(requestedAddress).slice(0, 200),
      },
    });
  }

  const snapshot = await revalidateCartSnapshot(user, source);
  const budget = user.profile?.budget ?? 500;
  maxTotal = tighterLimit(snapshot.maxTotal, maxTotal);
  checkTotal(snapshot.total, maxTotal);
  const highValueThreshold = getHighValueThreshold();
  const requiresHighValueConfirm = snapshot.total > highValueThreshold;
  const stage = confirmHighValue ? 2 : 1;
  if (confirmHighValue) {
    // Older clients send only the flag. Resolve it against this cart's active preview.
    const priorId = previousConfirmationId ?? snapshot.checkoutId;
    const prior = requiresHighValueConfirm && priorId && priorId === snapshot.checkoutId &&
      await OrderConfirmation.findOne({
        confirmationId: priorId, userId: user._id, cartHash: snapshot.cartHash,
        stage: 1, requiresHighValueConfirm: true, budget, used: false, expiresAt: { $gt: new Date() },
      }).lean();
    if (!prior) {
      throw new ServiceError(409, 'FIRST_PREVIEW_REQUIRED',
        'Review a fresh stage-one preview for this cart before confirming a high-value order.');
    }
    previousConfirmationId = priorId;
    maxTotal = tighterLimit(maxTotal, prior.maxTotal);
    checkTotal(snapshot.total, maxTotal);
  }

  if (requiresHighValueConfirm && stage === 1) {
    await logAuditEvent({
      userId: user._id,
      source,
      eventType: 'HIGH_VALUE_GUARD',
      message: `Order total Rs.${snapshot.total} exceeds Rs.${highValueThreshold}; issued stage-1 preview requiring second confirmation.`,
      metadata: {
        total: snapshot.total,
        threshold: highValueThreshold,
        restaurantId: snapshot.restaurant.id,
      },
    });
  }

  const ttlSeconds = getConfirmationTtlSeconds();
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
  const confirmationId = makeTokenId('CONF');

  await OrderConfirmation.create({
    confirmationId,
    previousConfirmationId: stage === 2 ? previousConfirmationId : undefined,
    maxTotal,
    budget,
    userId: user._id,
    restaurantId: snapshot.restaurant.id,
    restaurantName: snapshot.restaurant.name,
    cartHash: snapshot.cartHash,
    itemsSnapshot: snapshot.validatedItems.map((i) => ({
      dishId: i.dishId,
      name: i.name,
      price: i.price,
      quantity: i.quantity,
    })),
    subtotal: snapshot.subtotal,
    deliveryFee: snapshot.deliveryFee,
    total: snapshot.total,
    etaMinutes: snapshot.etaMinutes,
    deliveryAddress: snapshot.deliveryAddress,
    requiresHighValueConfirm,
    stage,
    used: false,
    expiresAt,
  });

  // Exactly one preview can be active, even when two clients confirm concurrently.
  const activated = await Cart.updateOne(
    { userId: user._id, updatedAt: snapshot.cartUpdatedAt, checkoutId: snapshot.checkoutId },
    { $set: { checkoutId: confirmationId, maxTotal }, $unset: { groupDigest:1, groupExpiresAt:1 } }
  );
  if (!activated.matchedCount) {
    throw new ServiceError(409, 'CART_CHANGED_SINCE_PREVIEW', 'Cart or preview changed. Review it again.');
  }
  const exceedsBudget = snapshot.total > budget;
  const readyToPlace = !requiresHighValueConfirm || stage === 2;

  return {
    confirmationId,
    expiresAt: expiresAt.toISOString(),
    ttlSeconds,
    stage,
    readyToPlace,
    requiresHighValueConfirm,
    requiresSecondConfirmation: requiresHighValueConfirm && stage === 1,
    highValueThreshold,
    exceedsBudget,
    budget,
    maxTotal,
    restaurantId: snapshot.restaurant.id,
    restaurantName: snapshot.restaurant.name,
    items: snapshot.validatedItems.map((i) => ({
      dishId: i.dishId,
      name: i.name,
      price: i.price,
      quantity: i.quantity,
      lineTotal: i.price * i.quantity,
    })),
    subtotal: snapshot.subtotal,
    deliveryFee: snapshot.deliveryFee,
    total: snapshot.total,
    etaMinutes: snapshot.etaMinutes,
    deliveryAddress: snapshot.deliveryAddress,
    addressOverrideBlocked,
    notice: [
      addressOverrideBlocked && 'Only the saved delivery address can be used.',
      exceedsBudget && 'Ask for explicit approval above the saved budget before setting confirmBudget=true.',
      requiresHighValueConfirm && stage === 1
        ? 'Show this preview and wait for approval. Then call preview_order with confirmHighValue=true and this previousConfirmationId. Ask again before placement.'
        : 'Show this preview to the user and wait for explicit "yes" before calling place_order.',
    ].filter(Boolean).join(' '),
  };
}

export async function placeOrder({ user, confirmationId, confirmBudget = false, source = 'rest' }) {
  const token = String(confirmationId || '').trim();
  if (!token) {
    await logAuditEvent({
      userId: user._id,
      source,
      eventType: 'INVALID_CONFIRMATION_ID',
      message: 'place_order called without confirmationId.',
    });
    throw new ServiceError(
      400,
      'CONFIRMATION_REQUIRED',
      'A valid confirmationId from preview_order is required before placing an order.'
    );
  }

  const conf = await OrderConfirmation.findOne({ confirmationId: token }).lean();
  if (!conf || String(conf.userId) !== String(user._id)) {
    await logAuditEvent({
      userId: user._id,
      source,
      eventType: 'INVALID_CONFIRMATION_ID',
      message: `Invalid or foreign confirmationId attempted: ${token}`,
      metadata: { confirmationId: token },
    });
    throw new ServiceError(
      404,
      'INVALID_CONFIRMATION_ID',
      'Confirmation ID is invalid or does not belong to your account.'
    );
  }

  if (conf.used) {
    throw new ServiceError(
      409,
      'CONFIRMATION_ALREADY_USED',
      'This confirmation ID has already been used. Run preview_order again for a new order.'
    );
  }

  const now = new Date();
  if (new Date(conf.expiresAt) <= now) {
    await logAuditEvent({
      userId: user._id,
      source,
      eventType: 'INVALID_CONFIRMATION_ID',
      message: `Expired confirmationId attempted: ${token}`,
      metadata: { confirmationId: token, expiresAt: conf.expiresAt },
    });
    throw new ServiceError(
      409,
      'CONFIRMATION_EXPIRED',
      'Confirmation ID has expired. Please run preview_order again.'
    );
  }

  // Hard server-side double-confirmation check for orders > ₹2,000
  if (conf.requiresHighValueConfirm && conf.stage < 2) {
    await logAuditEvent({
      userId: user._id,
      source,
      eventType: 'HIGH_VALUE_GUARD',
      message: `Blocked place_order on stage-1 high-value confirmation (${token}, total=Rs.${conf.total}).`,
      metadata: { confirmationId: token, total: conf.total, stage: conf.stage },
    });
    throw new ServiceError(
      409,
      'HIGH_VALUE_CONFIRMATION_REQUIRED',
      `Order total ₹${conf.total} exceeds ₹${getHighValueThreshold()}. Ask the user to confirm again, then call preview_order with confirmHighValue=true to obtain a stage-2 confirmationId.`,
      { total: conf.total, threshold: getHighValueThreshold(), stage: conf.stage }
    );
  }

  // Re-validate live cart, open status, diet, allergens, prices, and hash
  const snapshot = await revalidateCartSnapshot(user, source);
  if (snapshot.cartHash !== conf.cartHash || snapshot.checkoutId !== token ||
      conf.budget !== (user.profile?.budget ?? 500)) {
    throw new ServiceError(
      409,
      'CART_CHANGED_SINCE_PREVIEW',
      'Your cart, prices, or delivery address changed after preview_order. Please run preview_order again.'
    );
  }

  checkTotal(snapshot.total, tighterLimit(snapshot.maxTotal, conf.maxTotal));
  if (snapshot.total > conf.budget && !confirmBudget) {
    throw new ServiceError(409, 'BUDGET_APPROVAL_REQUIRED',
      `Total ₹${snapshot.total} exceeds the saved budget of ₹${conf.budget}. Ask for approval first.`);
  }

  // Atomic single-use claim to prevent race-condition duplicate orders
  const claimed = await OrderConfirmation.findOneAndUpdate(
    {
      confirmationId: token,
      userId: user._id,
      used: false,
      expiresAt: { $gt: new Date() },
    },
    { $set: { used: true, usedAt: now } },
    { returnDocument: 'after' }
  );

  if (!claimed) {
    throw new ServiceError(
      409,
      'CONFIRMATION_ALREADY_USED',
      'This confirmation ID was already consumed or expired.'
    );
  }

  const claimedCart = await Cart.findOneAndUpdate(
    { userId: user._id, checkoutId: token, updatedAt: snapshot.cartUpdatedAt },
    { $set: { checkoutId: null } },
    { returnDocument: 'after' }
  );
  if (!claimedCart) {
    throw new ServiceError(409, 'CART_CHANGED_SINCE_PREVIEW', 'Review your updated cart before placing the order.');
  }
  const orderId = makeTokenId('ORD');
  let orderDoc;
  try {
    orderDoc = await Order.create({
      orderId,
      userId: user._id,
      confirmationId: token,
      restaurantId: snapshot.restaurant.id,
      restaurantName: snapshot.restaurant.name,
      restaurantCity: snapshot.restaurant.city,
      items: snapshot.validatedItems.map((i) => ({
        dishId: i.dishId,
        name: i.name,
        price: i.price,
        quantity: i.quantity,
        veg_type: i.veg_type,
        jain_friendly: i.jain_friendly,
      })),
      subtotal: snapshot.subtotal,
      deliveryFee: snapshot.deliveryFee,
      total: snapshot.total,
      deliveryAddress: snapshot.deliveryAddress,
      deliveryLocation: snapshot.deliveryLocation,
      etaMinutes: snapshot.etaMinutes,
      status: 'PLACED',
      statusHistory: [
        { status: 'PLACED', at: now, note: 'Order confirmed and placed.' },
      ],
      placedAt: now,
    });
  } catch (err) {
    // Release claim only if order creation failed before persisting
    await OrderConfirmation.updateOne(
      { confirmationId: token, userId: user._id },
      { $set: { used: false, usedAt: null } }
    );
    await Cart.updateOne({ _id: claimedCart._id, updatedAt: claimedCart.updatedAt }, { $set: { checkoutId: token } });
    throw err;
  }

  // Clear user cart now that order exists
  await Cart.findOneAndUpdate(
    { _id: claimedCart._id, checkoutId: null, updatedAt: claimedCart.updatedAt },
    { $set: { restaurantId: null, restaurantName: null, items: [], orderRules: [], maxTotal: null } },
    { returnDocument: 'after' }
  );

  await logAuditEvent({
    userId: user._id,
    source,
    eventType: 'ORDER_PLACED',
    message: `Placed order ${orderId} at ${snapshot.restaurant.name} for Rs.${snapshot.total}`,
    metadata: {
      orderId,
      confirmationId: token,
      restaurantId: snapshot.restaurant.id,
      total: snapshot.total,
      itemCount: snapshot.validatedItems.reduce((s, i) => s + i.quantity, 0),
    },
  });

  return formatOrderResponse(orderDoc.toObject());
}

// ---------- Timestamp-Based Order Lifecycle Simulator ----------

const STAGE_NOTES = {
  PLACED: 'Order confirmed and placed.',
  ACCEPTED: 'Restaurant accepted your order.',
  PREPARING: 'Chef is preparing your food.',
  OUT_FOR_DELIVERY: 'Delivery partner picked up your order.',
  DELIVERED: 'Order delivered. Enjoy your meal!',
};

export function computeSimulatedOrderState(order, stageSeconds = getOrderStageSeconds()) {
  if (order.status === 'CANCELLED') {
    return {
      status: 'CANCELLED',
      statusHistory: order.statusHistory || [],
      changed: false,
      cancellable: false,
      nextStatus: null,
      secondsToNextStage: null,
    };
  }

  const placedMs = new Date(order.placedAt).getTime();
  const elapsedSeconds = Math.max(0, (Date.now() - placedMs) / 1000);
  const targetIdx = Math.min(
    LIFECYCLE_FLOW.length - 1,
    Math.floor(elapsedSeconds / stageSeconds)
  );
  const currentIdx = Math.max(0, LIFECYCLE_FLOW.indexOf(order.status));
  const resolvedIdx = Math.max(currentIdx, targetIdx);
  const status = LIFECYCLE_FLOW[resolvedIdx];

  const existingStatuses = new Set((order.statusHistory || []).map((h) => h.status));
  const statusHistory = [...(order.statusHistory || [])];
  let changed = status !== order.status;

  for (let i = 0; i <= resolvedIdx; i++) {
    const st = LIFECYCLE_FLOW[i];
    if (!existingStatuses.has(st)) {
      statusHistory.push({
        status: st,
        at: new Date(placedMs + i * stageSeconds * 1000),
        note: STAGE_NOTES[st] || '',
      });
      changed = true;
    }
  }

  const nextStatus =
    resolvedIdx < LIFECYCLE_FLOW.length - 1 ? LIFECYCLE_FLOW[resolvedIdx + 1] : null;
  const secondsToNextStage = nextStatus
    ? Math.max(0, Math.ceil((resolvedIdx + 1) * stageSeconds - elapsedSeconds))
    : 0;

  return {
    status,
    statusHistory,
    changed,
    cancellable: status === 'PLACED' || status === 'ACCEPTED',
    nextStatus,
    secondsToNextStage,
  };
}

function formatOrderResponse(order, sim = null) {
  const state = sim || computeSimulatedOrderState(order);
  return {
    orderId: order.orderId,
    restaurantId: order.restaurantId,
    restaurantName: order.restaurantName,
    restaurantCity: order.restaurantCity,
    items: order.items,
    subtotal: order.subtotal,
    deliveryFee: order.deliveryFee,
    total: order.total,
    deliveryAddress: order.deliveryAddress,
    etaMinutes: order.etaMinutes,
    status: state.status,
    cancellable: state.cancellable,
    nextStatus: state.nextStatus,
    secondsToNextStage: state.secondsToNextStage,
    statusHistory: state.statusHistory.map((h) => ({
      status: h.status,
      at: new Date(h.at).toISOString(),
      note: h.note,
    })),
    placedAt: new Date(order.placedAt).toISOString(),
    cancelledAt: order.cancelledAt ? new Date(order.cancelledAt).toISOString() : null,
    cancelReason: order.cancelReason || null,
  };
}

export async function syncAndFormatOrder(order) {
  const sim = computeSimulatedOrderState(order);
  if (sim.changed) {
    await Order.updateOne(
      { _id: order._id, status: { $ne: 'CANCELLED' } },
      { $set: { status: sim.status, statusHistory: sim.statusHistory } }
    );
  }
  return formatOrderResponse(order, sim);
}

export async function trackOrder({ user, orderId }) {
  const normalizedId = String(orderId || '').trim().toUpperCase();
  const order = await Order.findOne({ orderId: normalizedId, userId: user._id }).lean();
  if (!order) {
    throw new ServiceError(
      404,
      'ORDER_NOT_FOUND',
      `Order "${orderId}" was not found for your account.`
    );
  }
  return syncAndFormatOrder(order);
}

export async function listOrders({ user, limit = 15 }) {
  const safeLimit = Math.min(Math.max(Number(limit) || 15, 1), 50);
  const orders = await Order.find({ userId: user._id })
    .sort({ placedAt: -1 })
    .limit(safeLimit)
    .lean();
  return Promise.all(orders.map((o) => syncAndFormatOrder(o)));
}

export async function cancelOrder({
  user,
  orderId,
  reason = 'Cancelled by user',
  source = 'rest',
}) {
  const normalizedId = String(orderId || '').trim().toUpperCase();
  const order = await Order.findOne({ orderId: normalizedId, userId: user._id }).lean();
  if (!order) {
    throw new ServiceError(
      404,
      'ORDER_NOT_FOUND',
      `Order "${orderId}" was not found for your account.`
    );
  }

  const sim = computeSimulatedOrderState(order);
  if (sim.status === 'CANCELLED') {
    throw new ServiceError(
      409,
      'ORDER_ALREADY_CANCELLED',
      `Order "${normalizedId}" is already cancelled.`
    );
  }

  if (!sim.cancellable) {
    throw new ServiceError(
      409,
      'CANNOT_CANCEL_ORDER',
      `Order "${normalizedId}" is already in "${sim.status}" status and can no longer be cancelled.`
    );
  }

  const now = new Date();
  const cleanReason = String(reason || 'Cancelled by user').slice(0, 200);
  const updatedHistory = [
    ...sim.statusHistory,
    { status: 'CANCELLED', at: now, note: cleanReason },
  ];

  const updated = await Order.findOneAndUpdate(
    { _id: order._id, userId: user._id, status: { $in: ['PLACED', 'ACCEPTED'] } },
    {
      $set: {
        status: 'CANCELLED',
        statusHistory: updatedHistory,
        cancelledAt: now,
        cancelReason: cleanReason,
      },
    },
    { returnDocument: 'after' }
  ).lean();

  if (!updated) {
    throw new ServiceError(
      409,
      'CANNOT_CANCEL_ORDER',
      `Order "${normalizedId}" progressed and can no longer be cancelled.`
    );
  }

  await logAuditEvent({
    userId: user._id,
    source,
    eventType: 'ORDER_CANCELLED',
    message: `Cancelled order ${normalizedId}: ${cleanReason}`,
    metadata: { orderId: normalizedId, reason: cleanReason },
  });

  return formatOrderResponse(updated);
}
