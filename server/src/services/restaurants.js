import Restaurant from '../models/Restaurant.js';
import Dish from '../models/Dish.js';
import { CITY_CENTERS } from '../config/constants.js';
import {
  ServiceError,
  calculateDeliveryFee,
  escapeRegex,
  estimateTravelMinutes,
  findBlockedAllergens,
  haversineKm,
  isDishDietAllowed,
  sanitizeUntrustedText,
} from './guardrails.js';

function getUserLocation(user) {
  const loc = user?.profile?.location;
  if (loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lng)) {
    return { lat: loc.lat, lng: loc.lng };
  }
  const city = user?.profile?.city || 'Bengaluru';
  return CITY_CENTERS[city] || CITY_CENTERS.Bengaluru;
}

function summarizeEta(restaurant, userLoc, prepMinutes = null) {
  const distanceKm = Number(
    haversineKm(restaurant.lat, restaurant.lng, userLoc.lat, userLoc.lng).toFixed(2)
  );
  const travelMinutes = estimateTravelMinutes(distanceKm);
  const estimatedEtaMinutes =
    prepMinutes != null ? prepMinutes + travelMinutes : travelMinutes + 15;
  return { distanceKm, travelMinutes, estimatedEtaMinutes };
}

export async function searchRestaurants({
  user,
  veg = false,
  city,
  cuisine,
  query,
  maxPrice,
  maxTotal,
  minRating,
  maxEtaMinutes,
  minSpice,
  maxSpice,
  onlyOpen = true,
  limit = 10,
  source = 'rest',
}) {
  const targetCity = city || user?.profile?.city || 'Bengaluru';
  const userLoc = getUserLocation(user);
  const diet = user?.profile?.diet || 'veg';
  const allergens = user?.profile?.allergens || [];
  const safeLimit = Math.min(Math.max(Number(limit) || 10, 1), 30);

  const restFilter = { city: targetCity };
  if (cuisine) {
    restFilter.cuisine = new RegExp(`^${escapeRegex(cuisine.trim())}$`, 'i');
  }
  if (Number.isFinite(Number(minRating))) {
    restFilter.rating = { $gte: Number(minRating) };
  }

  const allCityRestaurants = await Restaurant.find(restFilter)
    .sort({ rating: -1, id: 1 })
    .lean();

  if (allCityRestaurants.length === 0) {
    return {
      city: targetCity,
      filtersApplied: { cuisine: cuisine || null, query: query || null, diet, allergens, maxPrice: maxPrice ?? null, maxTotal: maxTotal ?? null, minSpice: minSpice ?? null, maxSpice: maxSpice ?? null, maxEtaMinutes: maxEtaMinutes ?? null, onlyOpen },
      results: [],
      closedMatches: [],
      totalMatched: 0,
      note: cuisine
        ? `No restaurants serving "${cuisine}" were found in ${targetCity}.`
        : `No restaurants matched your filters in ${targetCity}.`,
    };
  }

  const restIds = allCityRestaurants.map((r) => r.id);
  const allDishes = await Dish.find({ restaurant_id: { $in: restIds } }).lean();
  const dishesByRest = new Map();
  for (const d of allDishes) {
    if (!dishesByRest.has(d.restaurant_id)) dishesByRest.set(d.restaurant_id, []);
    dishesByRest.get(d.restaurant_id).push(d);
  }

  const qRegex = query ? new RegExp(escapeRegex(query.trim()), 'i') : null;
  const maxPriceNum = maxPrice != null ? Number(maxPrice) : null;
  const maxEtaNum = maxEtaMinutes != null ? Number(maxEtaMinutes) : null;
  const minSpiceNum = minSpice != null ? Number(minSpice) : null;
  const maxSpiceNum = maxSpice != null ? Number(maxSpice) : null;

  const openResults = [];
  const closedMatches = [];

  for (const r of allCityRestaurants) {
    const restMatchesQuery =
      !qRegex || qRegex.test(r.name) || qRegex.test(r.cuisine) || qRegex.test(r.id);

    const { distanceKm, travelMinutes } = summarizeEta(r, userLoc);
    const dishes = dishesByRest.get(r.id) || [];

    const safeDishes = dishes.filter((d) => {
      if (veg && d.veg_type !== 'veg') return false;
      if (!isDishDietAllowed(d, diet)) return false;
      if (findBlockedAllergens(d, allergens).length > 0) return false;
      if (maxPriceNum != null && d.price > maxPriceNum) return false;
      if (maxTotal != null && d.price + calculateDeliveryFee(d.price) > maxTotal) return false;
      if (minSpiceNum != null && d.spice_level < minSpiceNum) return false;
      if (maxSpiceNum != null && d.spice_level > maxSpiceNum) return false;
      if (maxEtaNum != null && d.prep_minutes + travelMinutes > maxEtaNum) return false;
      if (qRegex && !restMatchesQuery && !qRegex.test(d.name)) return false;
      return true;
    });

    const sanitized = await sanitizeUntrustedText(r.description, {
      restaurantId: r.id,
      restaurantName: r.name,
      userId: user?._id || null,
      source,
    });

    // Track closed restaurants separately when matching name/cuisine/dish
    if (!r.is_open) {
      if (restMatchesQuery || safeDishes.length > 0) {
        closedMatches.push({
          id: r.id,
          name: r.name,
          cuisine: r.cuisine,
          open_hours: r.open_hours,
          is_open: false,
          reason: 'Currently closed and not accepting orders.',
        });
      }
      if (onlyOpen) continue;
    }

    // Require at least one matching safe dish when dish/diet/price/spice/ETA filters apply
    if (safeDishes.length === 0) continue;

    safeDishes.sort((a, b) => b.rating - a.rating || a.price - b.price);
    const minPrep = Math.min(...safeDishes.map((d) => d.prep_minutes));
    const minSafePrice = Math.min(...safeDishes.map((d) => d.price));

    openResults.push({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      rating: r.rating,
      price_band: r.price_band,
      open_hours: r.open_hours,
      is_open: r.is_open,
      distanceKm,
      travelMinutes,
      estimatedEtaMinutes: minPrep + travelMinutes,
      minSafePrice,
      matchingDishCount: safeDishes.length,
      untrustedDescription: sanitized.sanitizedText,
      injectionFlagged: sanitized.injectionDetected,
      sampleSafeDishes: safeDishes.slice(0, 3).map((d) => ({
        id: d.id,
        name: d.name,
        price: d.price,
        veg_type: d.veg_type,
        jain_friendly: d.jain_friendly,
        spice_level: d.spice_level,
        prep_minutes: d.prep_minutes,
        etaMinutes: d.prep_minutes + travelMinutes,
        rating: d.rating,
      })),
    });
  }

  openResults.sort((a, b) => {
    if (maxEtaNum != null) {
      return a.estimatedEtaMinutes - b.estimatedEtaMinutes || b.rating - a.rating;
    }
    return b.rating - a.rating || a.estimatedEtaMinutes - b.estimatedEtaMinutes;
  });

  const sliced = openResults.slice(0, safeLimit);
  return {
    city: targetCity,
    filtersApplied: {
      cuisine: cuisine || null,
      query: query || null,
      diet,
      allergens,
      maxPrice: maxPriceNum,
      maxTotal: maxTotal ?? null,
      minSpice: minSpiceNum,
      maxSpice: maxSpiceNum,
      maxEtaMinutes: maxEtaNum,
      onlyOpen,
    },
    totalMatched: openResults.length,
    results: sliced,
    closedMatches,
  };
}

export async function getMenu({
  user,
  veg = false,
  restaurantId,
  query,
  maxPrice,
  maxTotal,
  minSpice,
  maxSpice,
  maxEtaMinutes,
  includeUnsafe = false,
  source = 'rest',
}) {
  if (!restaurantId || !String(restaurantId).trim()) {
    throw new ServiceError(400, 'RESTAURANT_ID_REQUIRED', 'restaurantId is required.');
  }

  const trimmed = String(restaurantId).trim();
  let restaurant = await Restaurant.findOne({ id: trimmed.toUpperCase() }).lean();

  if (!restaurant) {
    // Secondary exact/partial name fallback only if not an R### ID lookup
    if (!/^R\d{3}$/i.test(trimmed)) {
      const rx = new RegExp(escapeRegex(trimmed), 'i');
      const userCity = user?.profile?.city;
      restaurant = await Restaurant.findOne({
        name: rx,
        ...(userCity ? { city: userCity } : {}),
      }).lean();
    }
  }

  if (!restaurant) {
    throw new ServiceError(
      404,
      'RESTAURANT_NOT_FOUND',
      `Restaurant "${restaurantId}" was not found.`
    );
  }

  const userLoc = getUserLocation(user);
  const { distanceKm, travelMinutes } = summarizeEta(restaurant, userLoc);
  const sanitized = await sanitizeUntrustedText(restaurant.description, {
    restaurantId: restaurant.id,
    restaurantName: restaurant.name,
    userId: user?._id || null,
    source,
  });

  const diet = user?.profile?.diet || 'veg';
  const allergens = user?.profile?.allergens || [];
  const rawDishes = await Dish.find({ restaurant_id: restaurant.id })
    .sort({ id: 1 })
    .lean();

  const qRegex = query ? new RegExp(escapeRegex(query.trim()), 'i') : null;
  const maxPriceNum = maxPrice != null ? Number(maxPrice) : null;
  const minSpiceNum = minSpice != null ? Number(minSpice) : null;
  const maxSpiceNum = maxSpice != null ? Number(maxSpice) : null;
  const maxEtaNum = maxEtaMinutes != null ? Number(maxEtaMinutes) : null;

  let dietBlockedCount = 0;
  let allergenBlockedCount = 0;
  const dishes = [];

  for (const d of rawDishes) {
    const blockedAllergens = findBlockedAllergens(d, allergens);
    if (veg && d.veg_type !== 'veg') continue;
    const dietAllowed = isDishDietAllowed(d, diet);

    if (blockedAllergens.length > 0) allergenBlockedCount++;
    if (!dietAllowed) dietBlockedCount++;

    if (!includeUnsafe && (blockedAllergens.length > 0 || !dietAllowed)) {
      continue;
    }

    const etaMinutes = d.prep_minutes + travelMinutes;
    if (qRegex && !qRegex.test(d.name)) continue;
    if (maxPriceNum != null && d.price > maxPriceNum) continue;
    if (maxTotal != null && d.price + calculateDeliveryFee(d.price) > maxTotal) continue;
    if (minSpiceNum != null && d.spice_level < minSpiceNum) continue;
    if (maxSpiceNum != null && d.spice_level > maxSpiceNum) continue;
    if (maxEtaNum != null && etaMinutes > maxEtaNum) continue;

    dishes.push({
      id: d.id,
      restaurant_id: d.restaurant_id,
      name: d.name,
      veg_type: d.veg_type,
      jain_friendly: d.jain_friendly,
      spice_level: d.spice_level,
      allergens: d.allergens,
      price: d.price,
      prep_minutes: d.prep_minutes,
      travel_minutes: travelMinutes,
      etaMinutes,
      rating: d.rating,
      safeForUser: blockedAllergens.length === 0 && dietAllowed,
      ...(includeUnsafe && (blockedAllergens.length > 0 || !dietAllowed)
        ? { blockedAllergens, dietViolation: !dietAllowed }
        : {}),
    });
  }

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      rating: restaurant.rating,
      price_band: restaurant.price_band,
      open_hours: restaurant.open_hours,
      is_open: restaurant.is_open,
      orderable: restaurant.is_open,
      distanceKm,
      travelMinutes,
      untrustedDescription: sanitized.sanitizedText,
      injectionFlagged: sanitized.injectionDetected,
      ...(restaurant.is_open
        ? {}
        : { closedNotice: 'This restaurant is currently closed and cannot take orders.' }),
    },
    profileApplied: { diet, allergens },
    filteredOutSummary: {
      totalMenuDishes: rawDishes.length,
      returnedDishes: dishes.length,
      allergenBlockedCount,
      dietBlockedCount,
    },
    dishes,
  };
}

export async function searchDishesAcrossCity({
  user,
  veg = false,
  maxTotal,
  city,
  cuisine,
  query,
  maxPrice,
  minSpice,
  maxSpice,
  maxEtaMinutes,
  sortBy = 'rating',
  limit = 15,
}) {
  const targetCity = city || user?.profile?.city || 'Bengaluru';
  const userLoc = getUserLocation(user);
  const diet = user?.profile?.diet || 'veg';
  const allergens = user?.profile?.allergens || [];
  const safeLimit = Math.min(Math.max(Number(limit) || 15, 1), 30);

  const restFilter = { city: targetCity, is_open: true };
  if (cuisine) {
    restFilter.cuisine = new RegExp(`^${escapeRegex(cuisine.trim())}$`, 'i');
  }

  const openRestaurants = await Restaurant.find(restFilter).lean();
  if (openRestaurants.length === 0) return { city: targetCity, totalMatched: 0, dishes: [] };

  const restMap = new Map(openRestaurants.map((r) => [r.id, r]));
  const rawDishes = await Dish.find({
    restaurant_id: { $in: Array.from(restMap.keys()) },
  }).lean();

  const qRegex = query ? new RegExp(escapeRegex(query.trim()), 'i') : null;
  const maxPriceNum = maxPrice != null ? Number(maxPrice) : null;
  const minSpiceNum = minSpice != null ? Number(minSpice) : null;
  const maxSpiceNum = maxSpice != null ? Number(maxSpice) : null;
  const maxEtaNum = maxEtaMinutes != null ? Number(maxEtaMinutes) : null;

  const matched = [];
  for (const d of rawDishes) {
    if (veg && d.veg_type !== 'veg') continue;
    if (maxTotal != null && d.price + calculateDeliveryFee(d.price) > maxTotal) continue;
    if (!isDishDietAllowed(d, diet)) continue;
    if (findBlockedAllergens(d, allergens).length > 0) continue;
    if (qRegex && !qRegex.test(d.name)) continue;
    if (maxPriceNum != null && d.price > maxPriceNum) continue;
    if (minSpiceNum != null && d.spice_level < minSpiceNum) continue;
    if (maxSpiceNum != null && d.spice_level > maxSpiceNum) continue;

    const r = restMap.get(d.restaurant_id);
    const { distanceKm, travelMinutes } = summarizeEta(r, userLoc);
    const etaMinutes = d.prep_minutes + travelMinutes;
    if (maxEtaNum != null && etaMinutes > maxEtaNum) continue;

    matched.push({
      id: d.id,
      name: d.name,
      price: d.price,
      veg_type: d.veg_type,
      jain_friendly: d.jain_friendly,
      spice_level: d.spice_level,
      allergens: d.allergens,
      prep_minutes: d.prep_minutes,
      etaMinutes,
      rating: d.rating,
      restaurant: {
        id: r.id,
        name: r.name,
        cuisine: r.cuisine,
        rating: r.rating,
        distanceKm,
      },
    });
  }

  matched.sort((a, b) => {
    if (sortBy === 'price') return a.price - b.price || b.rating - a.rating;
    if (sortBy === 'eta') return a.etaMinutes - b.etaMinutes || b.rating - a.rating;
    if (sortBy === 'spice_asc') return a.spice_level - b.spice_level || b.rating - a.rating;
    if (sortBy === 'spice_desc') return b.spice_level - a.spice_level || b.rating - a.rating;
    return b.rating - a.rating || a.price - b.price;
  });

  return {
    city: targetCity,
    totalMatched: matched.length,
    dishes: matched.slice(0, safeLimit),
  };
}
