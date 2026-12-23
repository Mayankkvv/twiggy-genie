export const CITIES = [
  'Bengaluru',
  'Chennai',
  'Delhi',
  'Hyderabad',
  'Mumbai',
  'Pune',
];

export const CUISINES = [
  'Biryani',
  'Chinese',
  'Desserts',
  'Healthy',
  'North Indian',
  'Seafood',
  'South Indian',
  'Street Food',
];

export const DIETS = ['veg', 'jain', 'eggetarian', 'nonveg'];

export const VEG_TYPES = ['veg', 'egg', 'nonveg'];

export const ALLERGENS = [
  'dairy',
  'egg',
  'gluten',
  'peanut',
  'shellfish',
  'soy',
  'tree_nut',
];

export const ORDER_STATUSES = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
];

export const LIFECYCLE_FLOW = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

// Centroids computed directly from data/restaurants.json
export const CITY_CENTERS = {
  Bengaluru: { lat: 12.968, lng: 77.5871 },
  Chennai: { lat: 13.0689, lng: 80.2747 },
  Delhi: { lat: 28.6225, lng: 77.2146 },
  Hyderabad: { lat: 17.3892, lng: 78.4804 },
  Mumbai: { lat: 19.059, lng: 72.8782 },
  Pune: { lat: 18.5116, lng: 73.8745 },
};

export const AUDIT_EVENT_TYPES = [
  'ALLERGEN_BLOCKED',
  'DIET_BLOCKED',
  'CLOSED_RESTAURANT_BLOCKED',
  'INJECTION_DETECTED',
  'HIGH_VALUE_GUARD',
  'INVALID_CONFIRMATION_ID',
  'ADDRESS_OVERRIDE_BLOCKED',
  'ORDER_PLACED',
  'ORDER_CANCELLED',
];