import Order from '../models/Order.js';
import Dish from '../models/Dish.js';
import Restaurant from '../models/Restaurant.js';
import { findBlockedAllergens, isDishDietAllowed } from './guardrails.js';

export async function getUserOrderMemory({ user }) {
  const pastOrders = await Order.find({
    userId: user._id,
    status: { $ne: 'CANCELLED' },
  })
    .sort({ placedAt: -1 })
    .limit(20)
    .lean();

  if (pastOrders.length === 0) {
    return {
      orderCount: 0,
      topRestaurants: [],
      favoriteDishes: [],
      averageOrderValue: null,
      suggestedUsual: null,
    };
  }

  const restCounts = new Map();
  const dishCounts = new Map();
  let totalSpent = 0;

  for (const order of pastOrders) {
    totalSpent += Number(order.total || 0);
    const rEntry = restCounts.get(order.restaurantId) || {
      restaurantId: order.restaurantId,
      restaurantName: order.restaurantName,
      orders: 0,
      lastOrderedAt: order.placedAt,
    };
    rEntry.orders += 1;
    restCounts.set(order.restaurantId, rEntry);

    for (const item of order.items || []) {
      const dEntry = dishCounts.get(item.dishId) || {
        dishId: item.dishId,
        name: item.name,
        restaurantId: order.restaurantId,
        restaurantName: order.restaurantName,
        totalQuantity: 0,
      };
      dEntry.totalQuantity += Number(item.quantity || 1);
      dishCounts.set(item.dishId, dEntry);
    }
  }

  const topRestaurants = [...restCounts.values()]
    .sort((a, b) => b.orders - a.orders)
    .slice(0, 3);

  const rankedDishes = [...dishCounts.values()]
    .sort((a, b) => b.totalQuantity - a.totalQuantity)
    .slice(0, 10);

  // Re-validate favorites against CURRENT user diet, allergens, and open status
  const liveDishes = await Dish.find({
    id: { $in: rankedDishes.map((d) => d.dishId) },
  }).lean();
  const liveRests = await Restaurant.find({
    id: { $in: rankedDishes.map((d) => d.restaurantId) },
  }).lean();

  const dishMap = new Map(liveDishes.map((d) => [d.id, d]));
  const restMap = new Map(liveRests.map((r) => [r.id, r]));

  const safeFavorites = [];
  for (const fav of rankedDishes) {
    const liveDish = dishMap.get(fav.dishId);
    const liveRest = restMap.get(fav.restaurantId);
    if (!liveDish || !liveRest || !liveRest.is_open) continue;
    if (!isDishDietAllowed(liveDish, user.profile.diet)) continue;
    if (findBlockedAllergens(liveDish, user.profile.allergens).length > 0) continue;

    safeFavorites.push({
      dishId: liveDish.id,
      name: liveDish.name,
      price: liveDish.price,
      restaurantId: liveRest.id,
      restaurantName: liveRest.name,
      totalQuantity: fav.totalQuantity,
    });
  }

  return {
    orderCount: pastOrders.length,
    topRestaurants,
    favoriteDishes: safeFavorites.slice(0, 5),
    averageOrderValue: Math.round(totalSpent / pastOrders.length),
    suggestedUsual: safeFavorites[0] || null,
  };
}