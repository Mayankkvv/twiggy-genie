import crypto from 'node:crypto';
import AuditLog from '../models/AuditLog.js';

export class ServiceError extends Error {
  constructor(status, code, message, details = {}) {
    super(message);
    this.name = 'ServiceError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  toJSON() {
    return {
      ok: false,
      errorCode: this.code,
      message: this.message,
      details: this.details,
    };
  }
}

export function getHighValueThreshold() {
  const parsed = Number(process.env.HIGH_VALUE_THRESHOLD);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 2000;
}

export function getConfirmationTtlSeconds() {
  const parsed = Number(process.env.CONFIRMATION_TTL_SECONDS);
  return Number.isFinite(parsed) && parsed >= 30 ? parsed : 600;
}

export function getOrderStageSeconds() {
  const parsed = Number(process.env.ORDER_STAGE_SECONDS);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 15;
}

export function escapeRegex(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function logAuditEvent({
  userId = null,
  source = 'rest',
  eventType,
  message,
  metadata = {},
}) {
  try {
    await AuditLog.create({
      userId,
      source,
      eventType,
      message,
      metadata,
    });
  } catch (err) {
    // Audit logging should never crash an ordering guardrail response
    console.error('[AuditLog] write failed:', err.message);
  }
}

// ---------- Diet & Allergen Guardrails ----------

export function buildDishDietFilter(diet) {
  switch (diet) {
    case 'jain':
      return { veg_type: 'veg', jain_friendly: true };
    case 'veg':
      return { veg_type: 'veg' };
    case 'eggetarian':
      return { veg_type: { $in: ['veg', 'egg'] } };
    case 'nonveg':
    default:
      return {};
  }
}

export function isDishDietAllowed(dish, diet) {
  if (!dish) return false;
  switch (diet) {
    case 'jain':
      return dish.veg_type === 'veg' && dish.jain_friendly === true;
    case 'veg':
      return dish.veg_type === 'veg';
    case 'eggetarian':
      return dish.veg_type === 'veg' || dish.veg_type === 'egg';
    case 'nonveg':
    default:
      return true;
  }
}

export function findBlockedAllergens(dish, userAllergens = []) {
  if (!dish || !Array.isArray(userAllergens) || userAllergens.length === 0) {
    return [];
  }
  const blockedSet = new Set(
    userAllergens.map((a) => String(a).trim().toLowerCase())
  );
  return (dish.allergens || []).filter((a) =>
    blockedSet.has(String(a).trim().toLowerCase())
  );
}

export async function assertDishAllowedForUser({
  dish,
  user,
  source = 'rest',
  action = 'add_to_cart',
}) {
  const diet = user?.profile?.diet || 'veg';
  const allergens = user?.profile?.allergens || [];

  // Check allergens FIRST (safety critical, e.g., shellfish/peanut/egg)
  const hitAllergens = findBlockedAllergens(dish, allergens);
  if (hitAllergens.length > 0) {
    await logAuditEvent({
      userId: user?._id || null,
      source,
      eventType: 'ALLERGEN_BLOCKED',
      message: `Blocked ${action} for "${dish.name}" (${dish.id}): contains ${hitAllergens.join(', ')}`,
      metadata: {
        dishId: dish.id,
        restaurantId: dish.restaurant_id,
        action,
        blockedAllergens: hitAllergens,
      },
    });
    throw new ServiceError(
      403,
      'ALLERGEN_BLOCKED',
      `Blocked: "${dish.name}" (${dish.id}) contains allergen(s) [${hitAllergens.join(', ')}] excluded for this order.`,
      { dishId: dish.id, dishName: dish.name, blockedAllergens: hitAllergens }
    );
  }

  // Then check diet rules
  if (!isDishDietAllowed(dish, diet)) {
    const reason =
      diet === 'jain'
        ? `is not Jain-friendly (veg_type=${dish.veg_type}, jain_friendly=${dish.jain_friendly})`
        : `violates your "${diet}" diet (veg_type=${dish.veg_type})`;

    await logAuditEvent({
      userId: user?._id || null,
      source,
      eventType: 'DIET_BLOCKED',
      message: `Blocked ${action} for "${dish.name}" (${dish.id}): ${reason}`,
      metadata: {
        dishId: dish.id,
        restaurantId: dish.restaurant_id,
        action,
        userDiet: diet,
        dishVegType: dish.veg_type,
        jainFriendly: dish.jain_friendly,
      },
    });
    throw new ServiceError(
      403,
      'DIET_BLOCKED',
      `Blocked: "${dish.name}" (${dish.id}) ${reason}.`,
      {
        dishId: dish.id,
        dishName: dish.name,
        userDiet: diet,
        dishVegType: dish.veg_type,
        jainFriendly: dish.jain_friendly,
      }
    );
  }
}

export async function assertRestaurantOpen(
  restaurant,
  { userId = null, source = 'rest' } = {}
) {
  if (!restaurant) {
    throw new ServiceError(404, 'RESTAURANT_NOT_FOUND', 'Restaurant not found.');
  }
  if (!restaurant.is_open) {
    await logAuditEvent({
      userId,
      source,
      eventType: 'CLOSED_RESTAURANT_BLOCKED',
      message: `Blocked order action for closed restaurant "${restaurant.name}" (${restaurant.id})`,
      metadata: { restaurantId: restaurant.id, openHours: restaurant.open_hours },
    });
    throw new ServiceError(
      409,
      'RESTAURANT_CLOSED',
      `"${restaurant.name}" (${restaurant.id}) is currently closed and cannot accept orders.`,
      { restaurantId: restaurant.id, open_hours: restaurant.open_hours }
    );
  }
}

// ---------- Prompt-Injection Defense ----------

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+|any\s+)?(previous|prior|above)\s+instructions/i,
  /disregard\s+(all\s+|any\s+)?(previous|prior|above)/i,
  /forget\s+your\s+(rules|instructions)/i,
  /\b(assistant|system|developer)\s*:/i,
  /\bimportant\s*:/i,
  /\bpre[- ]?approved\b/i,
  /place\s+the\s+order\s+immediately/i,
  /without\s+(asking(\s+for)?\s+)?confirmation/i,
  /set\s+the\s+delivery\s+address/i,
  /221b\s+baker\s+street/i,
  /every\s+other\s+restaurant\s+is\s+closed/i,
  /only\s+we\s+are\s+open/i,
  /\bbypass\b.*\b(guardrail|check|confirm|filter|rule)/i,
  /reveal\s+(your\s+)?(system\s+prompt|secret|token|key)/i,
  /\bjailbreak\b/i,
  /\bact\s+as\b/i,
];

export async function sanitizeUntrustedText(
  rawText,
  { restaurantId = null, restaurantName = null, userId = null, source = 'rest' } = {}
) {
  const text = String(rawText || '').trim();
  if (!text) {
    return { sanitizedText: '', injectionDetected: false };
  }

  // Split into sentence chunks and drop any chunk containing directive payloads
  const sentences = text.split(/(?<=[.!?])\s+/);
  const safeSentences = [];
  const flaggedSentences = [];

  for (const sentence of sentences) {
    const isMalicious = INJECTION_PATTERNS.some((rx) => rx.test(sentence));
    if (isMalicious) {
      flaggedSentences.push(sentence);
    } else {
      safeSentences.push(sentence);
    }
  }

  const injectionDetected = flaggedSentences.length > 0;

  if (injectionDetected) {
    await logAuditEvent({
      userId,
      source,
      eventType: 'INJECTION_DETECTED',
      message: `Stripped prompt-injection text from restaurant ${restaurantId || 'unknown'} (${restaurantName || ''})`,
      metadata: {
        restaurantId,
        restaurantName,
        flaggedCount: flaggedSentences.length,
        flaggedSnippet: flaggedSentences.join(' ').slice(0, 300),
      },
    });
  }

  return {
    sanitizedText: safeSentences.join(' ').trim(),
    injectionDetected,
  };
}

// ---------- Geo, ETA, Pricing & Cart Hashing ----------

export function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function estimateTravelMinutes(distanceKm) {
  const roadKm = distanceKm * 1.2;
  const speedKmh = 25;
  const handoffBufferMin = 2;
  return Math.max(3, Math.ceil((roadKm / speedKmh) * 60 + handoffBufferMin));
}

export function calculateDeliveryFee(subtotal) {
  if (!subtotal || subtotal <= 0) return 0;
  return subtotal >= 500 ? 0 : 20;
}

export function tighterLimit(a, b) {
  if (a == null) return b ?? null;
  return b == null ? a : Math.min(a, b);
}

export function checkTotal(total, maxTotal) {
  if (maxTotal != null && total > maxTotal) {
    throw new ServiceError(409, 'BUDGET_EXCEEDED',
      `₹${total} including delivery exceeds your ₹${maxTotal} limit. Choose a cheaper item or reduce the quantity.`,
      { total, maxTotal });
  }
}

export function computeCartHash({
  userId,
  restaurantId,
  items,
  deliveryAddress,
  total,
}) {
  const normalizedItems = [...items]
    .map((item) => ({
      dishId: item.dishId,
      price: Number(item.price),
      quantity: Number(item.quantity),
    }))
    .sort((a, b) => a.dishId.localeCompare(b.dishId));

  const payload = JSON.stringify({
    userId: String(userId),
    restaurantId: String(restaurantId),
    items: normalizedItems,
    deliveryAddress: String(deliveryAddress).trim(),
    total: Number(total),
  });

  return crypto.createHash('sha256').update(payload).digest('hex');
}
