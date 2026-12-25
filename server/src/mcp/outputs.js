import { z } from 'zod';
import { DIETS, ORDER_STATUSES, VEG_TYPES } from '../config/constants.js';

const str = z.string();
const num = z.number();
const bool = z.boolean();
const ok = z.literal(true);
const diet = z.enum(DIETS);
const allergens = z.array(str);
const dish = z.object({
  id: str, name: str, price: num, veg_type: z.enum(VEG_TYPES), jain_friendly: bool,
  spice_level: num, prep_minutes: num, rating: num, etaMinutes: num,
});
const venue = z.object({
  id: str, name: str, city: str, cuisine: str, open_hours: str, is_open: bool,
});
const restaurant = venue.extend({
  rating: num, price_band: num, distanceKm: num, travelMinutes: num,
  untrustedDescription: str, injectionFlagged: bool,
});
const totals = {
  restaurantId: str, restaurantName: str, subtotal: num, deliveryFee: num,
  total: num, etaMinutes: num,
};
const line = z.object({ dishId: str, name: str, price: num, quantity: num, lineTotal: num });
const budget = { budget: num, exceedsBudget: bool, highValueThreshold: num, requiresHighValueConfirm: bool };
const cart = {
  ok,
  cart: z.object({
    ...totals, ...budget, restaurantId: str.nullable(), restaurantName: str.nullable(),
    restaurantIsOpen: bool.optional(), travelMinutes: num.nullable(), etaMinutes: num.nullable(),
    itemCount: num, maxTotal: num.nullable().optional(), groupExpiresAt: str.optional(),
    items: z.array(line.extend({
      veg_type: z.enum(VEG_TYPES), jain_friendly: bool, spice_level: num, allergens, prep_minutes: num,
    })),
  }),
};
const status = z.enum(ORDER_STATUSES);
const order = {
  ok,
  order: z.object({
    ...totals, orderId: str, restaurantCity: str, deliveryAddress: str, status,
    items: z.array(line.omit({ lineTotal: true }).extend({ veg_type: z.enum(VEG_TYPES), jain_friendly: bool })),
    cancellable: bool, nextStatus: status.nullable(), secondsToNextStage: num.nullable(),
    statusHistory: z.array(z.object({ status, at: str, note: str })),
    placedAt: str, cancelledAt: str.nullable(), cancelReason: str.nullable(),
  }),
};

export const outputs = {
  search_restaurants: {
    ok, city: str, totalMatched: num, note: str.optional(),
    filtersApplied: z.object({
      cuisine: str.nullable(), query: str.nullable(), diet, allergens, maxPrice: num.nullable(),
      maxTotal: num.nullable(), minSpice: num.nullable(), maxSpice: num.nullable(),
      maxEtaMinutes: num.nullable(), onlyOpen: bool,
    }),
    results: z.array(restaurant.extend({
      estimatedEtaMinutes: num, minSafePrice: num, matchingDishCount: num, sampleSafeDishes: z.array(dish),
    })),
    closedMatches: z.array(venue.omit({ city: true }).extend({ reason: str })),
  },
  get_menu: {
    ok, restaurant: restaurant.extend({ orderable: bool, closedNotice: str.optional() }),
    profileApplied: z.object({ diet, allergens }),
    filteredOutSummary: z.object({
      totalMenuDishes: num, returnedDishes: num, allergenBlockedCount: num, dietBlockedCount: num,
    }),
    dishes: z.array(dish.extend({
      restaurant_id: str, allergens, travel_minutes: num, safeForUser: bool,
      blockedAllergens: allergens.optional(), dietViolation: bool.optional(),
    })),
  },
  add_to_cart: cart, view_cart: cart, update_cart_item: cart, remove_from_cart: cart,
  replace_cart_item: cart, clear_cart: cart,
  preview_order: {
    ok,
    preview: z.object({
      ...totals, ...budget, maxTotal: num.nullable(), items: z.array(line), confirmationId: str,
      expiresAt: str, ttlSeconds: num, stage: z.number().int().min(1).max(2), readyToPlace: bool,
      requiresSecondConfirmation: bool, deliveryAddress: str, addressOverrideBlocked: bool, notice: str,
    }),
  },
  place_order: order, track_order: order, cancel_order: order,
};
