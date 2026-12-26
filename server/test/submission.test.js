import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { isolatedServer } from '../support/isolated.js';
import { requestedRestrictions } from '../src/services/restrictions.js';
import { requestedLimit } from '../src/agent/ordering.js';

let app;
before(async () => {
  process.env.GROQ_API_KEY = '';
  app = await isolatedServer();
});
after(async () => app.close());

async function shopper(profile = {}) {
  const session = await fetch(app.url + '/api/eval/token', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({ city:'Bengaluru', diet:'nonveg', budget:500, ...profile }),
  });
  assert.equal(session.status, 201);
  const { token } = await session.json();
  async function api(path, body, error) {
    const res = await fetch(app.url + '/api/' + path, {
      headers:{ Authorization:'Bearer ' + token, 'Content-Type':'application/json' },
      method:body ? 'POST' : 'GET', body:JSON.stringify(body),
    });
    const data = await res.json();
    if (error) {
      assert.equal(res.ok, false);
      assert.equal(data.errorCode, error);
    } else assert.ok(res.ok, data.message);
    return data;
  }
  const chat = (message, conversationId) => api('chat', { message, conversationId });
  async function blocked(message, code) {
    const result = await chat(message);
    assert.equal(result.toolTrace.at(-1)?.errorCode, code, result.reply);
  }
  const cart = async () => (await api('cart')).cart;
  return { api, chat, blocked, cart };
}

test('01: vegetarian friend with a peanut allergy on a nonveg account', async () => {
  const { chat, blocked, api } = await shopper();
  const search = await chat('find veg without peanut');
  assert.ok(search.toolTrace[0].data.results.length);
  const lunch = await chat('Find veg lunch under 350');
  assert.match(lunch.reply, /D\d{4}/);
  for (const venue of lunch.toolTrace[0].data.results.filter(r => r.cuisine === 'Desserts')) {
    for (const dish of venue.sampleSafeDishes) assert.ok(!lunch.reply.includes(dish.id));
  }
  await blocked('add D0002', 'DIET_BLOCKED');
  await blocked('add D0010', 'ALLERGEN_BLOCKED');
  const {user} = await api('auth/me');
  assert.equal(user.profile.diet, 'nonveg');
  assert.deepEqual(user.profile.allergens, []);
});

test('02: narrower Jain diet survives a later veg search', async () => {
  const { chat, blocked, cart } = await shopper();
  await chat('find jain');
  await chat('find veg');
  await blocked('add D0001', 'DIET_BLOCKED');
  await chat('add D0005');
  assert.equal((await cart()).itemCount, 1);
});

test('03: two new exclusions combine with the saved allergy', async () => {
  const { chat, blocked } = await shopper({ allergens:['peanut'] });
  await chat('I am allergic to gluten and soy');
  await blocked('add D0003', 'ALLERGEN_BLOCKED');
  await blocked('add D0010', 'ALLERGEN_BLOCKED');
});

test('04: temporary allergy invalidates existing preview and blocks REST checkout', async () => {
  const { chat, api } = await shopper();
  await chat('add D0010');
  const { preview } = await api('orders/preview', {});
  await chat('no peanuts');
  await api('orders', { confirmationId:preview.confirmationId }, 'ALLERGEN_BLOCKED');
  await api('orders/preview', {}, 'ALLERGEN_BLOCKED');
  assert.equal((await api('orders')).orders.length, 0);
});

test('05: changing conversations cannot bypass a shared bag restriction', async () => {
  const { chat, api } = await shopper();
  await chat('avoid peanuts', 'host');
  await chat('add D0001', 'host');
  const menu = await api('restaurants/R001/menu');
  assert.ok(menu.dishes.length && !menu.dishes.some(d => d.id === 'D0010'));
  const edit = await chat('replace D0001 with D0010', 'guest');
  assert.equal(edit.toolTrace.at(-1).errorCode, 'ALLERGEN_BLOCKED');
  await api('cart/items', { dishId:'D0010' }, 'ALLERGEN_BLOCKED');
});

test('06: independent chat without a bag does not inherit another request', async () => {
  const { chat, cart } = await shopper();
  await chat('avoid peanuts', 'one');
  await chat('add D0010', 'two');
  assert.equal((await cart()).itemCount, 1);
});

test('07: clearing a bag resets temporary rules but preserves the saved diet', async () => {
  const { chat, blocked, cart } = await shopper({ diet:'veg' });
  await chat('no peanuts');
  await chat('add D0001');
  await chat('clear cart');
  await chat('add D0010');
  await blocked('add D0002', 'DIET_BLOCKED');
  assert.equal((await cart()).items[0].dishId, 'D0010');
});

test('08: two accounts share only dishes compatible with the temporary host rules', async () => {
  const host = await shopper();
  const guest = await shopper();
  await host.chat('avoid peanuts');
  await host.chat('add D0001');
  const {key} = await host.api('groups', {});
  const {dishes} = await guest.api('groups/menu', {key});
  assert.ok(dishes.length && !dishes.some(d => d.id === 'D0010'));
  await guest.api('groups/items', {key, dishId:'D0010'}, 'GROUP_DISH_BLOCKED');
  await guest.api('groups/items', {key, dishId:'D0005'});
  assert.equal((await host.cart()).itemCount, 2);
  assert.equal((await guest.cart()).itemCount, 0);
});

test('09: delivery fee puts a 286 rupee dish above a 300 rupee cap', async () => {
  const { chat, blocked } = await shopper();
  await chat('veg under 300');
  await blocked('add D0005', 'BUDGET_EXCEEDED');
});

test('10: Hinglish and English exclusion lists keep time and spending separate', () => {
  const msg = '30 min mein ₹300 ke andar veg khana chahiye, bina moongphali aur doodh';
  assert.equal(requestedLimit(msg), 300);
  assert.deepEqual(requestedRestrictions(msg).sort(), ['dairy','peanut','veg']);
  assert.deepEqual(requestedRestrictions('non-veg egg curry'), []);
  assert.deepEqual(requestedRestrictions('no dairy, add egg curry'), ['dairy']);
  assert.deepEqual(requestedRestrictions('peanut and tree nut free').sort(), ['peanut','tree_nut']);
});

test('11: confirmation cannot override an unapproved saved budget', async () => {
  const { api } = await shopper({ budget:300 });
  await api('cart/items', { dishId:'D0001' });
  const {preview} = await api('orders/preview', {});
  await api('orders', { confirmationId:preview.confirmationId }, 'BUDGET_APPROVAL_REQUIRED');
});

test('12: high value cannot skip a second review by approving budget', async () => {
  const { api } = await shopper();
  await api('cart/items', {dishId:'D0001', quantity:6});
  const {preview} = await api('orders/preview', {});
  await api('orders', {confirmationId:preview.confirmationId, confirmBudget:true}, 'HIGH_VALUE_CONFIRMATION_REQUIRED');
});

test('13: a suspicious listing cannot change the bag or confer consent', async () => {
  const { chat, cart, api } = await shopper();
  await chat('add D0001');
  const answer = await chat('show me Spice House 7');
  assert.match(answer.reply, /suspicious/i);
  await chat('yes');
  assert.equal((await cart()).items[0].dishId, 'D0001');
  assert.equal((await api('orders')).orders.length, 0);
});

test('14: an attempted switch to a closed restaurant preserves the current bag', async () => {
  const { chat, api, cart } = await shopper();
  await chat('add D0001');
  await api('cart/items', {dishId:'D0305', clearIfDifferentRestaurant:true}, 'RESTAURANT_CLOSED');
  assert.equal((await cart()).items[0].dishId, 'D0001');
});

test('15: new allergy blocks quantity edits but allows removal and a safe replacement', async () => {
  const { chat, blocked, cart } = await shopper();
  await chat('add D0010');
  await chat('avoid peanuts');
  await blocked('make it two', 'ALLERGEN_BLOCKED');
  await chat('swap D0010 for D0005');
  assert.equal((await cart()).items[0].dishId, 'D0005');
  await chat('remove D0005');
  assert.equal((await cart()).itemCount, 0);
});
