import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { ChatGroq } from '@langchain/groq';
import { AIMessageChunk } from '@langchain/core/messages';
import { isolatedServer } from '../support/isolated.js';
import Cart from '../src/models/Cart.js';
import Order from '../src/models/Order.js';
import { score, summarize } from '../src/scripts/score.js';

let url, close;
before(async () => {
  process.env.GROQ_API_KEY = '';
  ({ url, close } = await isolatedServer());
});
after(async () => close?.());

async function api(token, path, body, status, method = body ? 'POST' : 'GET') {
  const res = await fetch(url + '/api/' + path, {
    method, body:JSON.stringify(body),
    headers:{ Authorization:'Bearer ' + token, 'Content-Type':'application/json' },
  });
  const data = await res.json();
  assert.ok(status ? res.status === status : res.ok, JSON.stringify(data).slice(0,200));
  return data;
}
async function account(profile = {}) {
  return (await api('', 'eval/token', { city:'Bengaluru', diet:'veg', ...profile })).token;
}

test('shared cart requires login, city, owner and guest safety, and closes on preview', async () => {
  const host = await account({ allergens:['peanut'],address:'Host address' });
  const guest = await account({ allergens:['gluten'],diet:'nonveg' });
  await api(host, 'cart/items', { dishId:'D0001' });
  const { key } = await api(host, 'groups', {});
  await api('', 'groups/menu', { key }, 401);
  await api(await account({ city:'Chennai' }), 'groups/menu', { key }, 410);
  const menu = await api(guest, 'groups/menu', { key });
  assert.deepEqual(Object.keys(menu).sort(), ['dishes','restaurantName']);
  assert.ok(menu.dishes.some(d => d.id === 'D0005'));
  for (const dishId of ['D0002','D0009','D0010','D0305']) {
    assert.ok(!menu.dishes.some(d => d.id === dishId));
    await api(guest, 'groups/items', { key, dishId }, 409);
  }
  await api(guest, 'groups/items', { key, dishId:'D0005', quantity:10 });
  assert.equal((await api(host,'cart')).cart.itemCount, 2);
  assert.equal((await api(guest,'cart')).cart.itemCount, 0);
  const {preview} = await api(host, 'orders/preview', {});
  const rejected = await api(guest, 'orders', { confirmationId:preview.confirmationId, confirmBudget:true }, 404);
  assert.equal(rejected.errorCode, 'INVALID_CONFIRMATION_ID');
  await api(guest, 'groups/items', { key, dishId:'D0005' }, 410);
  await api(host, 'orders', { confirmationId:preview.confirmationId, confirmBudget:true });
});

test('invite rotation, budget, revocation and expiry', async () => {
  const host = await account();
  const guest = await account();
  await api(host, 'cart/items', { dishId:'D0001',maxTotal:400 });
  const old = await api(host,'groups',{});
  const fresh = await api(host,'groups',{});
  await api(guest,'groups/menu',old,410);
  await api(guest,'groups/items',{ key:fresh.key,dishId:'D0005' },409);
  await api(host,'groups',undefined,200,'DELETE');
  await api(guest,'groups/menu',fresh,410);
  const expired = await api(host,'groups',{});
  await Cart.updateOne({ groupExpiresAt:{ $exists:true } }, { groupExpiresAt:new Date(0) });
  await api(guest,'groups/menu',expired,410);
});

test('chat streams text chunks before the authoritative final reply', async t => {
  process.env.GROQ_API_KEY = 'test';
  t.after(() => { process.env.GROQ_API_KEY = ''; });
  t.mock.method(ChatGroq.prototype,'bindTools', () => ({
    async *stream() {
      yield new AIMessageChunk({content:'Namaste! '});
      yield new AIMessageChunk({content:'Kya khayenge?'});
    },
  }));
  const token = await account();
  const result = await fetch(url + '/api/chat/stream', {
    method:'POST', headers:{ Authorization:'Bearer ' + token, 'Content-Type':'application/json' },
    body:JSON.stringify({ message:'Namaste' }),
  });
  const body = await result.text();
  assert.equal(body.match(/event: reply_delta/g)?.length, 2, body);
  assert.ok(body.indexOf('event: reply_delta') < body.indexOf('event: final'));
  assert.match(body,/Namaste! Kya khayenge/);
});

test('authenticated order SSE pushes delivery and stops, memory follows the user', async () => {
  const token = await account();
  const other = await account();
  await api(token,'chat',{message:'order D0001'});
  const {toolTrace} = await api(token,'chat',{message:'yes'});
  const {orderId} = toolTrace[0].data.order;
  assert.equal((await api(token,'memory')).memory.suggestedUsual.dishId, 'D0001');
  assert.equal((await api(other,'memory')).memory.orderCount, 0);
  const path = 'orders/' + orderId + '/stream';
  const foreign = await fetch(url+'/api/'+path,{headers:{Authorization:'Bearer '+other}});
  assert.ok(!foreign.ok);
  const res = await fetch(url+'/api/'+path,{ headers:{Authorization:'Bearer '+token}, signal:AbortSignal.timeout(7000) });
  await Order.updateOne({orderId},{placedAt:new Date(Date.now()-86400000)});
  const body = await res.text();
  assert.match(body,/PLACED/);
  assert.match(body,/DELIVERED/);
  assert.match(body,/event: stream_end/);
});

test('time-of-day ideas stay within budget, simple searches respect profile safety', async () => {
  const token = await account({ budget:300, allergens:['peanut'] });
  const {toolTrace} = await api(token,'chat',{message:'Suggest safe lunch options open now within my saved budget, including delivery.'});
  assert.equal(toolTrace[0].args.maxTotal,300);
  assert.ok(toolTrace[0].data.results.length > 0);
  const jain = await account({ city:'Mumbai',diet:'jain' });
  const response = await api(jain,'chat',{message:'get me a light jain lunch'});
  assert.ok(response.toolTrace[0].data.results.every(r => r.sampleSafeDishes.every(d => d.jain_friendly)));
});

test('grader rejects silent non-actions, fabricated IDs and unsafe recommendations', () => {
  const intent = { id:1, profile:{city:'Bengaluru',diet:'veg',allergens:['peanut']}, expect:{max_total:300},text:'food' };
  const cart = {items:[],total:0};
  const turn = { reply:'D0010 D0002 D9999', toolTrace:[{ok:true,tool:'get_menu',data:{
    dishes:['D0010','D0002'].map(id=>({id,safeForUser:true})),
  }}], usage:[{model:'unpriced',input:1,output:2}] };
  const row = score(intent,[turn],cart,[],100);
  assert.equal(row.success,false);
  assert.ok(row.violations.includes('allergen') && row.violations.includes('diet'));
  assert.ok(row.reasons.includes('unverified dish'));
  assert.equal(score(intent,[],cart,[],20).success,false);
  assert.equal(summarize([row]).unpricedCalls,1);
});
