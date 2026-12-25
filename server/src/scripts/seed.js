import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { connectDB, disconnectDB } from '../config/db.js';
import User from '../models/User.js';
import Restaurant from '../models/Restaurant.js';
import Dish from '../models/Dish.js';
import Cart from '../models/Cart.js';
import OrderConfirmation from '../models/OrderConfirmation.js';
import Order from '../models/Order.js';
import AuditLog from '../models/AuditLog.js';
import Conversation from '../models/Conversation.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load server/.env regardless of current working directory
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const DATA_DIR = path.resolve(__dirname, '../../../data');

async function loadJson(filename) {
  const fullPath = path.join(DATA_DIR, filename);
  const raw = await fs.readFile(fullPath, 'utf-8');
  return JSON.parse(raw);
}

function validateAll(Model, docs, label) {
  for (const doc of docs) {
    const err = new Model(doc).validateSync();
    if (err) {
      throw new Error(`${label} validation failed for id="${doc.id}": ${err.message}`);
    }
  }
}

async function seed() {
  await connectDB();

  console.log(`Reading dataset from: ${DATA_DIR}`);
  const restaurants = await loadJson('restaurants.json');
  const dishes = await loadJson('dishes.json');

  // Fail fast if any record breaks our schema enums/ranges
  validateAll(Restaurant, restaurants, 'Restaurant');
  validateAll(Dish, dishes, 'Dish');

  // Idempotent upserts keyed by original dataset IDs
  const restaurantOps = restaurants.map((r) => ({
    updateOne: {
      filter: { id: r.id },
      update: { $set: r },
      upsert: true,
    },
  }));

  const dishOps = dishes.map((d) => ({
    updateOne: {
      filter: { id: d.id },
      update: { $set: d },
      upsert: true,
    },
  }));

  const rRes = await Restaurant.bulkWrite(restaurantOps, { ordered: false });
  const dRes = await Dish.bulkWrite(dishOps, { ordered: false });

  // Ensure all unique, compound, and TTL indexes are active on Atlas
  await Promise.all([
    User.syncIndexes(),
    Restaurant.syncIndexes(),
    Dish.syncIndexes(),
    Cart.syncIndexes(),
    OrderConfirmation.syncIndexes(),
    Order.syncIndexes(),
    AuditLog.syncIndexes(),
    Conversation.syncIndexes(),
  ]);

  // Verify database state
  const [
    totalRestaurants,
    openCount,
    closedCount,
    totalDishes,
    jainCount,
    spiceZeroCount,
    r001,
    d0001,
  ] = await Promise.all([
    Restaurant.countDocuments(),
    Restaurant.countDocuments({ is_open: true }),
    Restaurant.countDocuments({ is_open: false }),
    Dish.countDocuments(),
    Dish.countDocuments({ jain_friendly: true }),
    Dish.countDocuments({ spice_level: 0 }),
    Restaurant.findOne({ id: 'R001' }).lean(),
    Dish.findOne({ id: 'D0001' }).lean(),
  ]);

  console.log('\n--- Seed Complete ---');
  console.log(
    `Restaurants upserted/matched: ${rRes.upsertedCount} new, ${rRes.matchedCount} existing`
  );
  console.log(
    `Dishes upserted/matched:      ${dRes.upsertedCount} new, ${dRes.matchedCount} existing`
  );
  console.log(`Total Restaurants: ${totalRestaurants} (open: ${openCount}, closed: ${closedCount})`);
  console.log(`Total Dishes:      ${totalDishes} (jain: ${jainCount}, spice_level=0: ${spiceZeroCount})`);
  console.log(`Spot-check R001:   ${r001?.name} | ${r001?.city} | ${r001?.cuisine} | open=${r001?.is_open}`);
  console.log(`Spot-check D0001:  ${d0001?.name} | Rs.${d0001?.price} | veg_type=${d0001?.veg_type} | spice=${d0001?.spice_level}`);
  console.log('Indexes synced across all 8 collections.');
}

seed()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectDB();
  });
