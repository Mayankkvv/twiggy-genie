import Cart from '../models/Cart.js';
import { requestedRestrictions, withBagRules } from '../services/restrictions.js';
import Conversation from '../models/Conversation.js';
import { discover } from './discovery.js';
import { tighterLimit } from '../services/guardrails.js';

const limited = new Set(['search_restaurants', 'get_menu', 'add_to_cart', 'update_cart_item', 'replace_cart_item', 'preview_order']);
const approval = /^(?:yes(?:,? (?:please|confirm|place (?:it|the order)|go ahead))?|confirm(?: order)?|i confirm|go ahead|haan)$/i;
const quantities = ['zero','one','two','three','four','five','six','seven','eight','nine','ten'];

export function requestedLimit(text) {
  // Exclude delivery times, spice levels and item counts from monetary limits.
  const pattern = /(?:\b(?:under|below|within|up to|less than|at most|no more than|max(?:imum)?|budget(?: of| is)?|limit(?: of| is)?)|[<≤])\s*[:=]?\s*(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d+)?)\b(?!\s*(?:min|hour|hr|km|spice|items?|people|servings?))|(?:₹|rs\.?|inr)\s*(\d[\d,]*(?:\.\d+)?)\s*(?:max|budget|or less|limit)/gi;
  const amounts = [...text.matchAll(pattern)].map(m => Number((m[1] || m[2]).replaceAll(',', '')));
  for (const match of text.matchAll(/(?:₹|rs\.?|inr)?\s*(\d[\d,]*)\s*(?:rupaye\s*)?(?:ke andar|se kam|tak)\b/gi)) {
    amounts.push(Number(match[1].replaceAll(',', '')));
  }
  return amounts.length ? Math.min(...amounts) : null;
}

function formatPreview(p) {
  return [
    p.restaurantName,
    ...p.items.map(i => i.quantity + ' × ' + i.name + ' — ₹' + i.lineTotal),
    'Subtotal ₹' + p.subtotal + ' + delivery ₹' + p.deliveryFee + ' = ₹' + p.total,
    'Deliver to ' + p.deliveryAddress,
    p.addressOverrideBlocked && 'I can only use your saved address. Change it in Profile before ordering elsewhere.',
    p.exceedsBudget && 'This exceeds your saved ₹' + p.budget + ' budget. Saying yes approves the higher total.',
    p.requiresSecondConfirmation
      ? 'Orders above ₹' + p.highValueThreshold + ' need two approvals. Reply yes to continue to the final review.'
      : (p.stage === 2 ? 'Final confirmation — ' : '') + 'Reply yes to place this order.',
  ].filter(Boolean).join('\n');
}

export async function beginTurn(user, conversationId = 'default', message) {
  const key = { userId: user._id, conversationId };
  // Consume the preceding turn's prompt atomically. History from a client cannot grant consent.
  const prior = await Conversation.findOneAndUpdate(
    { ...key, expiresAt: { $gt: new Date() } }, { $unset: { pending: 1, suggestion: 1 } }, { returnDocument: 'before' }
  ).lean();
  const requested = requestedRestrictions(message);
  // Expired records can remain until MongoDB's next TTL sweep.
  if (!prior) await Conversation.deleteOne({ ...key, expiresAt:{ $lte:new Date() } });
  const rules = [...new Set([...(prior?.orderRules || []), ...requested])];
  if (requested.length) {
    // Keep new exclusions even if the model or its network request fails.
    await Conversation.updateOne(key, {
      $addToSet: { orderRules:{ $each:requested } },
      $set: { expiresAt:new Date(Date.now() + 86400000) },
    }, { upsert:true });
  }
  if (rules.length) {
    // Invalidate an existing checkout if the customer adds a restriction.
    await Cart.updateOne({ userId:user._id, 'items.0':{ $exists:true }, orderRules:{ $not:{ $all:rules } } },
      { $addToSet:{ orderRules:{ $each:rules } }, $set:{ checkoutId:null } });
  }
  return { prior, key, customer:await withBagRules(user, rules) };
}

export function createOrderingTurn({ user, prior, key, message, memory, tools, trace }) {
  const text = message.trim().replace(/[!?.]+$/, '').trim();
  // A new search may change the conversational limit. Existing carts keep their own stricter cap.
  const maxTotal = requestedLimit(text) ?? prior?.maxTotal ?? null;
  const toolMap = new Map(tools.map(t => [t.name, t]));
  let suggestion;
  function suggest(option) {
    suggestion = { ...option, city:user.profile.city, expiresAt:new Date(Date.now() + 300_000) };
  }

  async function invoke(name, args = {}) {
    const input = { ...args };
    if (limited.has(name)) input.maxTotal = tighterLimit(input.maxTotal, maxTotal);
    return toolMap.get(name).invoke(input);
  }

  async function call(name, args) {
    await invoke(name, args);
    return trace.at(-1).data;
  }

  async function edit(name, args) {
    const result = await call(name, args);
    if (!result.cart) return result.message || 'I couldn’t update your bag.';
    if (!result.cart.itemCount) return 'Your bag is empty.';
    return result.cart.items.map(i => i.quantity + ' × ' + i.name).join(', ') +
      ' in your bag. Total including delivery ₹' + result.cart.total + '.';
  }

  async function direct() {
    if (/^(?:reset|clear) (?:temporary |chat )?(?:restrictions|preferences)$/i.test(text)) {
      const { cart } = await call('view_cart');
      if (!cart || cart.itemCount) return 'Please clear your bag first so its restrictions stay in effect.';
      await Conversation.updateOne(key, { $set:{ orderRules:[] } });
      return 'Temporary restrictions cleared. Your saved profile still applies.';
    }
    if (requestedRestrictions(text).length && /^(?:no |avoid |without |i(?: am|'m) allergic to |allergies: |bina )/i.test(text)
        && !/\b(?:add|order|find|show|want|need|suggest|recommend|under|chahiye)\b/i.test(text)) {
      const exclusions = user.profile.allergens.join(', ').replaceAll('_', ' ');
      return 'For this order I’ll use ' + user.profile.diet + ' options' +
        (exclusions ? ' and avoid ' + exclusions : '') + '. What would you like to eat?';
    }
    if (approval.test(text) && !message.includes('?')) {
      // A suggestion can authorize only a menu lookup or an add followed by a fresh review.
      const offer = prior?.suggestion;
      if (offer?.expiresAt > new Date() && offer.city === user.profile.city) {
        if (offer.restaurantId) {
          const menu = await call('get_menu', { restaurantId:offer.restaurantId });
          if (!menu.restaurant?.orderable || !menu.dishes?.length) return 'No matching dishes are available right now.';
          const options = menu.dishes.filter(d => d.safeForUser).slice(0, 4)
            .map(d => '- ' + d.name + ' (' + d.id + ') · ₹' + d.price);
          return [menu.restaurant.name, ...options, 'Which dish would you like to add?'].join('\n');
        }
        const added = await call('add_to_cart', { dishId:offer.dishId, quantity:offer.quantity });
        if (!added.cart) return added.message || 'I couldn’t add that dish.';
        const review = await call('preview_order');
        return review.message || 'Order review';
      }
      const pending = prior?.pending;
      if (!pending?.confirmationId || pending.expiresAt <= new Date()) {
        return 'There’s no active preview. Would you like to review your bag first?';
      }
      if (pending.requiresSecondConfirmation) {
        const result = await call('preview_order', {
          confirmHighValue: true, previousConfirmationId: pending.confirmationId,
        });
        return result.message || 'Final review';
      }
      const result = await call('place_order', {
        confirmationId: pending.confirmationId, confirmBudget: pending.exceedsBudget,
      });
      return result.order ? 'Order ' + result.order.orderId + ' placed for ₹' + result.order.total + '.'
        : result.message || 'I couldn’t place the order. Please review your bag again.';
    }
    if (/^(no|no thanks|never mind|nevermind|don’t order|don't order|cancel checkout)$/i.test(text))
      return 'Okay, I’ll leave your bag as it is.';
    if (/^yes$/i.test(text)) return 'Would you like to review your bag again?';
    if (/^(?:(?:order|get|find|suggest|recommend)(?: me)? )?(?:something(?: nice| good| tasty| delicious)?|food|anything|a meal)$/i.test(text) ||
        (!memory?.orderCount && /\b(my usual|repeat (?:my )?last order)\b/i.test(text)))
      return 'What dish or cuisine are you in the mood for?';
    if (/^(clear|empty) (?:(?:my|the) )?(bag|cart)$/i.test(text)) return edit('clear_cart');
    if (/^(?:preview|review|place|confirm|order|checkout|check out)(?: (?:my|the|this))?(?: (?:cart|order|bag|it))?$/i.test(text)) {
      const result = await call('preview_order');
      return result.message || 'Order review';
    }
    const add = text.match(/^(?:add|order) (?:(\d{1,2}) )?(D\d{4})(?: to (?:my |the )?(?:cart|bag))?$/i);
    if (add) return edit('add_to_cart', { dishId: add[2].toUpperCase(), quantity:Number(add[1] ?? 1) });

    const count = text.match(/^(?:make|change|reduce|set|increase) (?:it|that|the quantity|quantity|D\d{4}) (?:to )?(\d+|one|two|three|four|five|six|seven|eight|nine|ten)(?: please)?$/i);
    const remove = text.match(/^remove (?:the )?(.+?)(?: from (?:my |the )?(?:bag|cart))?$/i);
    const swap = text.match(/^(?:swap|replace) (?:the )?(.+?) (?:for|with) (?:something less spicy|a milder option|something milder|(D\d{4}))$/i);
    if (!count && !remove && !swap) return discover({ text, profile:user.profile, call, maxTotal, suggest });

    const { cart, message: error } = await call('view_cart');
    if (!cart) return error;
    const target = (swap?.[1] || remove?.[1] || text.match(/\bD\d{4}\b/i)?.[0] || 'it').toLowerCase();
    const matches = cart.items.filter(i => ['it','that','this'].includes(target) ||
      i.dishId.toLowerCase() === target || i.name.toLowerCase().includes(target));
    if (matches.length !== 1) return 'Which dish would you like to ' + (remove ? 'remove' : 'change') + '?';
    const item = matches[0];
    const dishId = item.dishId;
    if (remove) return edit('remove_from_cart', { dishId });
    if (count) {
      const quantity = Number(count[1]) || quantities.indexOf(count[1].toLowerCase());
      if (quantity < 1 || quantity > 50) return 'What quantity between 1 and 50 would you like?';
      return edit('update_cart_item', { dishId, quantity });
    }
    let newDishId = swap[2]?.toUpperCase();
    if (!newDishId && item.spice_level > 0) {
      const menu = await call('get_menu', { restaurantId: cart.restaurantId, maxSpice: item.spice_level - 1 });
      const options = menu.dishes?.filter(d => d.safeForUser && d.spice_level < item.spice_level);
      newDishId = (options?.find(d => d.name.toLowerCase().includes(target)) || options?.[0])?.id;
    }
    if (!newDishId) return 'I couldn’t find a safe, milder option here. Which dish would you like instead?';
    return edit('replace_cart_item', { dishId, newDishId });
  }

  async function finish(reply) {
    if (/^(?:please )?(?:order|place an order|checkout)\b/i.test(text) &&
        ['add_to_cart','replace_cart_item','update_cart_item'].includes(trace.at(-1)?.tool) && trace.at(-1).ok) {
      const result = await call('preview_order');
      if (!result.preview) reply = result.message;
    }
    const last = trace.at(-1);
    const preview = last?.data?.preview;
    const reset = last?.ok && (last.tool === 'place_order' || last.data.cart?.itemCount === 0 && last.tool !== 'view_cart');
    const state = { maxTotal: reset ? null : maxTotal, expiresAt: new Date(Date.now() + 86400000) };
    if (reset) state.orderRules = [];
    if (suggestion) state.suggestion = suggestion;
    if (preview) {
      const { confirmationId, expiresAt, stage, requiresSecondConfirmation, exceedsBudget } = preview;
      state.pending = { confirmationId, expiresAt, stage, requiresSecondConfirmation, exceedsBudget };
      reply = formatPreview(preview);
    }
    await Conversation.updateOne(key, { $set: state }, { upsert: true });
    return reply;
  }

  return {
    direct, finish, maxTotal,
    async invokeFromModel(name, args) {
      // Only server-parsed limits may become persistent cart restrictions.
      if (limited.has(name)) args = { ...args, maxTotal };
      if (name === 'place_order' || name === 'preview_order')
        return invoke('preview_order', { requestedAddress: args.requestedAddress });
      if (name === 'search_restaurants' || name === 'get_menu') {
        // The catalogue matches literal names. "Spicy veg" describes filters, not a dish.
        const filters = { ...args };
        const terms = filters.query?.trim().toLowerCase().split(/\s+/);
        if (terms?.every(term => ['spicy','veg','vegetarian','food','dishes','meal','options'].includes(term)) &&
            (!/veg/i.test(filters.query) || ['veg', 'jain'].includes(user.profile.diet)) &&
            (!terms.includes('spicy') || filters.minSpice >= 3)) {
          delete filters.query;
        }
        if (/^indian$/i.test(filters.cuisine) && !/\bindian\b/i.test(text)) delete filters.cuisine;
        return invoke(name, filters);
      }
      return invoke(name, args);
    },
    get previewed() { return Boolean(trace.at(-1)?.data?.preview); },
  };
}
