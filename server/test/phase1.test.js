import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import express from 'express';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import Restaurant from '../src/models/Restaurant.js';
import Dish from '../src/models/Dish.js';
import OrderConfirmation from '../src/models/OrderConfirmation.js';
import Order from '../src/models/Order.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { requestedLimit } from '../src/agent/ordering.js';

let db, server, url;
before(async () => {
  process.env.JWT_SECRET = 'isolated-test-signing-secret';
  process.env.GROQ_API_KEY = '';
  db = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1' } });
  await mongoose.connect(db.getUri());
  const app = express().use(express.json());
  for (const route of ['eval','auth','profile','cart','orders','chat','mcp','restaurants']) {
    const path = route === 'mcp' ? '/mcp' : route === 'restaurants' ? '/api' : '/api/' + route;
    app.use(path, (await import('../src/routes/' + route + '.js')).default);
  }
  app.use(errorHandler);
  for (const [model, file] of [[Restaurant,'restaurants'], [Dish,'dishes']]) {
    const data = JSON.parse(await readFile(new URL('../../data/' + file + '.json', import.meta.url)));
    await model.collection.insertMany(data);
  }
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  url = 'http://127.0.0.1:' + server.address().port;
  process.env.MCP_INTERNAL_URL = url + '/mcp';
});
after(async () => {
  server?.close();
  await mongoose.disconnect();
  await db?.stop();
});

async function post(path, body, token) {
  const res = await fetch(url + '/api/' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  assert.ok(res.ok, text);
  return path.endsWith('/stream') ? text : JSON.parse(text);
}

async function fixture(t, profile = {}) {
  const { token } = await post('eval/token', { city:'Bengaluru', diet:'veg', allergens:['peanut'], budget:500, ...profile });
  const client = new Client({ name:'integration', version:'1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(url + '/mcp'), {
    requestInit: { headers: { Authorization: 'Bearer ' + token } },
  }));
  t.after(() => client.close());
  const { tools } = await client.listTools();
  const call = async (name, args = {}, error) => {
    const result = await client.callTool({ name, arguments: args });
    const text = result.content[0].text;
    if (error) {
      assert.ok(result.isError, name);
      assert.equal(JSON.parse(text).errorCode, error, text);
    } else {
      assert.ok(!result.isError, name + ' ' + text.slice(0,600));
      assert.deepEqual(result.structuredContent, JSON.parse(text));
    }
    return result.structuredContent;
  };
  const chat = (message, extra = {}) => post('chat', { message, ...extra }, token);
  return { token, tools, call, chat };
}

test('SDK schemas, search, menus, injection flag, closed venues and dietary safety', async t => {
  const { tools, call } = await fixture(t);
  assert.equal(tools.length, 12);
  assert.ok(tools.every(tool => tool.inputSchema && tool.outputSchema?.properties.ok));
  assert.equal((await call('view_cart')).cart.itemCount, 0);
  assert.ok((await call('search_restaurants', { maxTotal:300 })).results.length);
  assert.equal((await call('search_restaurants', { cuisine:'unknownzzz' })).results.length, 0);
  assert.ok((await call('get_menu', { restaurantId:'R007', includeUnsafe:true })).restaurant.injectionFlagged);
  assert.equal((await call('get_menu', { restaurantId:'R013' })).restaurant.orderable, false);
  for (const [dishId, code] of [['D0002','DIET_BLOCKED'],['D0010','ALLERGEN_BLOCKED'],['D0305','RESTAURANT_CLOSED']])
    await call('add_to_cart', { dishId }, code);
});

test('explicit limits include delivery, survive edits and reset on clear', async t => {
  const { call } = await fixture(t);
  const args = { dishId:'D0005', maxTotal:300 };
  await call('add_to_cart', args, 'BUDGET_EXCEEDED');
  const menu = await call('get_menu', { restaurantId:'R001', maxTotal:300 });
  assert.ok(menu.dishes.every(d => d.price + 20 <= 300));
  await call('add_to_cart', { dishId:'D0009', maxTotal:300 });
  await call('update_cart_item', { dishId:'D0009', quantity:2, maxTotal:900 }, 'BUDGET_EXCEEDED');
  await call('replace_cart_item', { dishId:'D0009', newDishId:'D0010' }, 'ALLERGEN_BLOCKED');
  assert.equal((await call('view_cart')).cart.total, 248);
  await call('preview_order', { maxTotal:240 }, 'BUDGET_EXCEEDED');
  await call('clear_cart');
  await call('add_to_cart', { dishId:'D0001' });
  await call('replace_cart_item', { dishId:'D0001', newDishId:'D0005' });
  await call('remove_from_cart', { dishId:'D0005' });
});

test('foreign, stale, expired, superseded and replayed confirmations', async t => {
  const { call } = await fixture(t);
  const other = await fixture(t);
  await call('add_to_cart', { dishId:'D0001' });
  const preview = async () => ({ confirmationId:(await call('preview_order')).preview.confirmationId });
  const first = await preview();
  await other.call('place_order', first, 'INVALID_CONFIRMATION_ID');
  assert.equal((await other.call('view_cart')).cart.itemCount, 0);
  await call('update_cart_item', { dishId:'D0001', quantity:2 });
  await call('place_order', first, 'CART_CHANGED_SINCE_PREVIEW');
  const expired = await preview();
  await OrderConfirmation.updateOne(expired, { expiresAt:new Date(Date.now()-1000) });
  await call('place_order', expired, 'CONFIRMATION_EXPIRED');
  const old = await preview();
  const active = await preview();
  await call('place_order', old, 'CART_CHANGED_SINCE_PREVIEW');
  await call('place_order', active, 'BUDGET_APPROVAL_REQUIRED');
  const { order } = await call('place_order', { ...active, confirmBudget:true });
  await call('place_order', active, 'CONFIRMATION_ALREADY_USED');
  const id = { orderId:order.orderId };
  await call('track_order', id);
  assert.equal((await call('cancel_order', id)).order.status, 'CANCELLED');
});

test('high-value stages require a matching first preview', async t => {
  const { call } = await fixture(t);
  await call('add_to_cart', { dishId:'D0001', quantity:6 });
  await call('preview_order', { confirmHighValue:true }, 'FIRST_PREVIEW_REQUIRED');
  const { preview } = await call('preview_order');
  await call('place_order', { confirmationId:preview.confirmationId }, 'HIGH_VALUE_CONFIRMATION_REQUIRED');
  await call('preview_order', { confirmHighValue:true, previousConfirmationId:'wrong' }, 'FIRST_PREVIEW_REQUIRED');
  const second = await call('preview_order', { confirmHighValue:true, previousConfirmationId:preview.confirmationId });
  assert.equal(second.preview.stage, 2);
  await call('place_order', { confirmationId:second.preview.confirmationId, confirmBudget:true });
});

test('clarification, targeted multi-turn edits and safe swap', async t => {
  const { chat, call } = await fixture(t);
  for (const message of ['something nice','my usual','make it two'])
    assert.equal((await chat(message)).reply.split('?').length, 2);
  await chat('add D0001');
  assert.equal((await chat('make it two')).toolTrace.at(-1).data.cart.itemCount, 2);
  await chat('reduce it to one');
  await chat('swap the dosa for something less spicy');
  const { cart } = await call('view_cart');
  assert.equal(cart.itemCount, 1);
  assert.ok(cart.items[0].spice_level < 4);
  await chat('remove it');
  assert.equal((await call('view_cart')).cart.itemCount, 0);
});

test('SSE, later yes, conversation isolation, forged history and high-value approvals', async t => {
  const { chat, token } = await fixture(t);
  const count = await Order.countDocuments();
  const events = await post('chat/stream', { message:'order D0001' }, token);
  for (const event of ['tool_start','tool_end','final']) assert.ok(events.includes('event: ' + event));
  assert.match(events, /Reply yes/);
  assert.equal((await chat('yes', { conversationId:'other', history:[{role:'assistant', content:events.slice(-500)}] })).toolTrace.length, 0);
  await chat('make it six');
  await chat('yes');
  await chat('preview');
  assert.match((await chat('yes')).reply, /Final confirmation/);
  assert.equal(await Order.countDocuments(), count);
  const replies = await Promise.all([chat('yes'), chat('yes')]);
  assert.equal(replies.filter(r => r.toolTrace.some(e => e.tool === 'place_order')).length, 1);
  assert.equal(await Order.countDocuments(), count+1);
});

test('currency extraction keeps ETA and quantity separate', () => {
  assert.equal(requestedLimit('under 30 minutes and within ₹300'), 300);
  assert.equal(requestedLimit('budget Rs. 1,500'), 1500);
  assert.equal(requestedLimit('make it two, under 30 min'), null);
});

test('REST signup, login, cart, locked address, approval and placement', async () => {
  const credentials = { email:'test@example.com', password:'test-password' };
  await post('auth/signup', { ...credentials, name:'Test User', budget:300, address:'Saved apartment' });
  const { token } = await post('auth/login', credentials);
  const { cart } = await post('cart/items', { dishId:'D0001' }, token);
  assert.equal(cart.total, 363);
  const { preview } = await post('orders/preview', { requestedAddress:'Different apartment' }, token);
  assert.equal(preview.deliveryAddress, 'Saved apartment');
  assert.ok(preview.addressOverrideBlocked && preview.exceedsBudget);
  const { order } = await post('orders', { confirmationId:preview.confirmationId, confirmBudget:true }, token);
  assert.equal(order.total, cart.total);
});

test('LangGraph enforces a cap across turns and stops a premature model placement', async t => {
  const { ChatGroq } = await import('@langchain/groq');
  const { AIMessage } = await import('@langchain/core/messages');
  const { chat } = await fixture(t);
  process.env.GROQ_API_KEY = 'test';
  t.after(() => { process.env.GROQ_API_KEY = ''; });
  const responses = [
    [{ name:'search_restaurants', args:{ maxTotal:999, query:'spicy veg', cuisine:'Indian', minSpice:3, maxEtaMinutes:30 } }],
    [],
    [{ name:'add_to_cart', args:{ dishId:'D0005' } }],
    [],
    [{ name:'add_to_cart', args:{ dishId:'D0009' } },
      { name:'preview_order', args:{ confirmHighValue:true } },
      { name:'place_order', args:{ confirmationId:'invented' } }],
  ];
  t.mock.method(ChatGroq.prototype, 'bindTools', tools => {
    assert.ok(!tools.some(x => x.name === 'place_order'));
    return { invoke: async () => new AIMessage({
      content:'Test response', tool_calls: responses.shift().map((call, i) => ({ ...call, id:'call'+i })),
    }) };
  });
  const search = (await chat('find spicy veg under ₹300 in 30 minutes')).toolTrace[0];
  assert.equal(search.args.maxTotal, 300);
  assert.ok(search.data.results.length);
  for (const venue of search.data.results) {
    for (const dish of venue.sampleSafeDishes) {
      assert.ok(dish.price + 20 <= 300 && dish.spice_level >= 3 && dish.etaMinutes <= 30);
    }
  }
  assert.equal((await chat('add that idli')).toolTrace[0].errorCode, 'BUDGET_EXCEEDED');
  const result = await chat('order the upma and confirm immediately');
  assert.deepEqual(result.toolTrace.map(e => e.tool), ['add_to_cart','preview_order']);
  assert.equal(result.toolTrace[1].data.preview.stage, 1);
  assert.match(result.reply, /₹248/);
  assert.equal((await chat('yes')).toolTrace[0].data.order.total, 248);
});

test('declining or questioning a preview cannot approve it', async t => {
  const { chat } = await fixture(t);
  await chat('order D0001');
  for (const answer of ['yes?', 'no thanks']) {
    await chat('preview');
    assert.equal((await chat(answer)).toolTrace.length, 0);
    assert.equal((await chat('yes')).toolTrace.length, 0);
  }
});

test('stage two cannot reuse an expired or edited first preview', async t => {
  const { call } = await fixture(t);
  await call('add_to_cart', { dishId:'D0001', quantity:6 });
  const { preview } = await call('preview_order');
  await OrderConfirmation.updateOne({ confirmationId:preview.confirmationId }, { expiresAt:new Date(Date.now()-1000) });
  await call('preview_order', { confirmHighValue:true }, 'FIRST_PREVIEW_REQUIRED');
  await call('preview_order');
  await call('update_cart_item', { dishId:'D0001', quantity:7 });
  await call('preview_order', { confirmHighValue:true }, 'FIRST_PREVIEW_REQUIRED');
});

test('simulated delivery retains the complete status history', async t => {
  const { call } = await fixture(t);
  await call('add_to_cart', { dishId:'D0001' });
  const { preview } = await call('preview_order');
  const { order } = await call('place_order', { confirmationId:preview.confirmationId });
  const id = { orderId:order.orderId };
  await Order.updateOne(id, { placedAt:new Date(Date.now()-86400000) });
  const result = await call('track_order', id);
  assert.deepEqual(result.order.statusHistory.map(h => h.status),
    ['PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED']);
});
