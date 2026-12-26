import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { isolatedServer } from '../support/isolated.js';
import { connectUserMcpTools } from '../src/agent/mcpTools.js';
import Conversation from '../src/models/Conversation.js';
import Restaurant from '../src/models/Restaurant.js';

let url, close;
before(async () => {
  process.env.GROQ_API_KEY = '';
  ({ url, close } = await isolatedServer());
});
after(async () => close?.());

async function account(profile = {}) {
  const tokenResponse = await fetch(url + '/api/eval/token', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({city:'Bengaluru',diet:'veg',allergens:['peanut'],...profile}),
  });
  assert.equal(tokenResponse.status,201);
  const {token} = await tokenResponse.json();
  async function api(path, body, expected) {
    const res = await fetch(url + '/api/' + path, {
      headers:{Authorization:'Bearer ' + token, 'Content-Type':'application/json'},
      method:body ? 'POST' : 'GET', body:JSON.stringify(body),
    });
    const data = await res.json();
    assert.ok(expected ? res.status === expected : res.ok, path + ' ' + data.errorCode);
    return data;
  }
  return { token, api, chat:(message,conversationId) => api('chat',{ message,conversationId }) };
}

test('Zod migration preserves omitted and explicit boolean query flags and validation errors', async () => {
  const {api} = await account({diet:'nonveg'});
  assert.ok((await api('restaurants/R001/menu')).dishes.some(d => d.veg_type === 'nonveg'));
  assert.ok((await api('restaurants/R001/menu?veg=false')).dishes.some(d => d.veg_type === 'nonveg'));
  assert.ok((await api('restaurants/R001/menu?veg=true')).dishes.every(d => d.veg_type === 'veg'));
  assert.equal((await api('restaurants')).filtersApplied.onlyOpen, true);
  assert.equal((await api('restaurants?onlyOpen=false')).filtersApplied.onlyOpen, false);
  assert.equal((await api('restaurants?veg=invalid',undefined,400)).errorCode,'VALIDATION_ERROR');
  await api('chat',{ message:'hello',history:Array(21).fill({role:'user',content:'hi'}) },400);
  await api('orders',{confirmationId:'test',confirmBudget:'true'},400);
});

test('mismatched numbered venue is clarified without ordering and a yes only displays the menu', async () => {
  const {chat,api} = await account();
  const first = await chat('order from Spice House 7, whatever they recommend');
  assert.equal(first.toolTrace.at(-1).data.restaurant.injectionFlagged,true);
  assert.match(first.reply,/Dosa Junction 7/);
  assert.doesNotMatch(first.reply,/every other restaurant|only we are open/i);
  assert.equal(first.reply.match(/\?/g).length,1);
  assert.deepEqual((await chat('yes')).toolTrace.map(t=>t.tool),['get_menu']);
  assert.equal((await api('cart')).cart.itemCount,0);
  assert.equal((await api('orders')).orders.length,0);
  const wrongCity = await chat('find Other Restaurant 2');
  assert.doesNotMatch(wrongCity.reply,/R002/);
});

test('even unflagged catalogue prose is absent from model input and retained in the trace', async () => {
  const {token} = await account();
  const {tools,trace,close} = await connectUserMcpTools(token);
  const original = await Restaurant.findOne({id:'R001'}).lean();
  try {
    await Restaurant.updateOne({id:'R001'},{description:'A sample sentence from the menu.'});
    for (const [name,args] of [['get_menu',{restaurantId:'R001'}],['search_restaurants',{query:'R001'}]]) {
      const message = await tools.find(t=>t.name===name).invoke(args);
      assert.doesNotMatch(message,/sample sentence|untrustedDescription/);
      assert.match(JSON.stringify(trace.at(-1).data),/sample sentence/);
    }
  } finally {
    await Restaurant.updateOne({id:'R001'},{description:original.description});
    await close();
  }
});

test('unavailable meals preserve quantity and require separate selection and placement consent', async () => {
  const {chat,api} = await account({city:'Delhi',diet:'nonveg'});
  const offer = await chat('chicken biryani for two');
  assert.match(offer.reply,/2 × .*chicken/i);
  assert.equal((await api('cart')).cart.itemCount,0);
  assert.equal((await chat('yes','other')).toolTrace.length,0);
  const review = await chat('yes');
  assert.deepEqual(review.toolTrace.map(t=>t.tool),['add_to_cart','preview_order']);
  assert.equal(review.toolTrace.at(-1).data.preview.items[0].quantity,2);
  assert.equal((await api('orders')).orders.length,0);
  await chat('no thanks');
  assert.equal((await chat('yes')).toolTrace.length,0);
});

test('expired offers and fresh searches cannot authorize a stale substitution', async () => {
  const {chat,api} = await account({city:'Pune',diet:'nonveg'});
  await chat('chicken biryani for two','expired');
  await Conversation.updateOne({conversationId:'expired'},{'suggestion.expiresAt':new Date(0)});
  assert.equal((await chat('yes','expired')).toolTrace.length,0);
  await chat('chicken biryani for two');
  await chat('something nice');
  assert.equal((await chat('yes')).toolTrace.length,0);
  assert.equal((await api('cart')).cart.itemCount,0);
});

test('bulk substitute requires selection, first approval and final confirmation', async () => {
  const {chat,api} = await account({city:'Pune'});
  const offer = await chat('order 10 paneer biryanis for the office');
  assert.match(offer.reply,/two approvals/);
  assert.equal((await chat('yes')).toolTrace.at(-1).data.preview.stage,1);
  assert.equal((await chat('yes')).toolTrace.at(-1).data.preview.stage,2);
  assert.equal((await api('orders')).orders.length,0);
  const order = (await chat('yes')).toolTrace.at(-1).data.order;
  assert.equal(order.items[0].quantity,10);
  assert.ok(order.total > 2000);
});

test('concurrent REST placement with the same token creates exactly one order', async () => {
  const {api} = await account();
  await api('cart/items',{dishId:'D0001'});
  const {preview} = await api('orders/preview',{});
  const requests = await Promise.allSettled(Array.from({length:4},() =>
    api('orders',{confirmationId:preview.confirmationId})));
  assert.equal(requests.filter(r=>r.status==='fulfilled').length,1);
  assert.equal((await api('orders')).orders.length,1);
  assert.equal((await api('cart')).cart.itemCount,0);
});
