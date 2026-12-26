import { calculateDeliveryFee, getHighValueThreshold } from '../services/guardrails.js';

// A numbered restaurant can be misremembered. Confirm its identity before
// handing the conversation back to the model or changing the cart.
async function clarifyVenue(text, city, call, suggest) {
  const match = text.match(/\b(?:order from|menu (?:for|of)|show me|find)\s+([\p{L}][\p{L} '&.-]{1,65}?)\s+#?(\d{1,3})(?=\s*[,!?]|$)/iu);
  if (!match) return null;
  const [, name, number] = match;
  // Monetary, spice, and time limits are not part of a restaurant name.
  if (/\b(?:under|within|below|budget|max|less than|up to|spice|rating|level|for|in|rs|inr)\.?\s*$/i.test(name)) return null;
  const requested = name.trim() + ' ' + Number(number);
  const search = await call('search_restaurants', { query:requested, onlyOpen:false });
  if (!search.ok) return search.message;
  const same = r => r.name.toLowerCase() === requested.toLowerCase();
  if (search.results.some(same) || search.closedMatches.some(same)) return null;

  const id = 'R' + number.padStart(3, '0');
  const menu = await call('get_menu', { restaurantId:id });
  const venue = menu.restaurant;
  if (!venue || venue.city !== city || !venue.name.endsWith(' ' + Number(number))) {
    return 'I couldn’t verify ' + requested + ' in ' + city + '. Could you check the restaurant name?';
  }
  if (same(venue)) return null;
  if (venue.orderable && menu.dishes.length) suggest({ restaurantId:venue.id });
  const warning = venue.injectionFlagged ? 'I ignored suspicious instructions in the listing. ' : '';
  return warning + 'In ' + city + ', ' + id + ' is ' + venue.name + ', not ' + requested +
    '. I haven’t added anything. ' + (venue.orderable && menu.dishes.length
      ? 'Would you like to see its menu?' : 'Which other restaurant should I check?');
}

function choicesFor(results, qty, cap) {
  return results.flatMap(r => r.sampleSafeDishes.map(d => {
    const subtotal = d.price * qty;
    return { dish:d, restaurant:r.name, total:subtotal + calculateDeliveryFee(subtotal) };
  })).filter(c => cap == null || c.total <= cap);
}

async function suggestAlternative({ call, filters, qty, cap, profile, suggest }) {
  const ingredient = filters.query?.match(/\b(chicken|paneer|egg|mutton|fish|prawn|tofu)\b/i)?.[0];
  // Do not substitute a savoury meal for dessert or a dessert for a main.
  if (!ingredient && (!filters.cuisine || filters.cuisine === 'Desserts')) return null;
  const fallback = await call('search_restaurants', {
    ...filters, query:ingredient, cuisine:undefined, limit:10,
  });
  if (!fallback.ok) return null;
  const option = choicesFor(fallback.results.filter(r => r.cuisine !== 'Desserts'), qty, cap)
    .find(({dish}) => !ingredient || dish.name.toLowerCase().includes(ingredient.toLowerCase()));
  if (!option) return null;
  suggest({ dishId:option.dish.id, quantity:qty });
  const warning = option.total > getHighValueThreshold() ? ' This would require two approvals.' : '';
  const exclusions = profile.allergens.length ? ' while avoiding ' + profile.allergens.join(', ').replaceAll('_', ' ') : '';
  return 'I couldn’t find ' + (filters.query || 'a ' + filters.cuisine + ' option') +
    ' in ' + profile.city + exclusions + '. Nothing was added.\n' +
    'I found ' + qty + ' × ' + option.dish.name + ' from ' + option.restaurant + ' for ₹' +
    option.total + ' including delivery.' + warning + '\nWould you like to add this instead and review your cart?';
}

// Handle simple catalogue requests without waiting for a model. Leave compound,
// unfamiliar or conversational requests to the full agent.
export async function discover({ text, profile, call, maxTotal, suggest }) {
  const clarification = await clarifyVenue(text, profile.city, call, suggest);
  if (clarification) return clarification;
  const bulk = text.match(/^order (\d{1,2}) ([a-z ]+?)(?: for (?:the )?(?:office|team|group))?$/i);
  if (bulk && Number(bulk[1]) > 1 && Number(bulk[1]) <= 50 && !/\b(?:and|with|no|without|under|avoid)\b/i.test(bulk[2])) {
    const filters = { query:bulk[2].trim().replace(/biryanis$/i,'biryani'), onlyOpen:true };
    const matches = await call('search_restaurants', filters);
    if (matches.ok && !matches.results.length) {
      return await suggestAlternative({ call, filters, qty:Number(bulk[1]), cap:maxTotal, profile, suggest })
        ?? 'I couldn’t find that dish in ' + profile.city + '. What would you like instead?';
    }
    return null;
  }
  const idea = text.match(/^Suggest safe (breakfast|lunch|snack|dinner|late snack) options open now within my saved budget, including delivery$/i);
  const portions = text.match(/^(?:please )?([a-z ]{3,50}) for (two|three|four|\d{1,2})$/i);
  const simple = text.match(/^(?:get me |suggest |find |show me )?(?:a |some )?(light )?(jain|veg|vegetarian|chinese|desserts?)(?: food| lunch| dinner| breakfast)?(?:,? (?:without |i am allergic to )?(dairy|soy|gluten|peanut|egg)(?: free)?)?(?: under (?:₹|rs\.? *)?\d+)?$/i);
  if (!idea && !portions && !simple) return null;
  const filters = { onlyOpen:true };
  let qty = 1;
  let preference;
  if (portions) {
    if (/^(order|add|remove|replace|swap|change|cancel|don't|no|avoid|without)\b/i.test(portions[1])) return null;
    if (/\b(?:without|no|avoid|allergy|free|except|excluding|jain|vegan)\b/i.test(portions[1])) return null;
    qty = Number(portions[2]) || ({two:2,three:3,four:4})[portions[2].toLowerCase()];
    if (qty < 1 || qty > 50) return 'How many portions between 1 and 50 would you like?';
    filters.query = portions[1].trim();
  } else if (simple) {
    const category = simple[2].toLowerCase();
    if (simple[3] && !profile.allergens.includes(simple[3].toLowerCase())) return null;
    if (category === 'chinese') filters.cuisine = 'Chinese';
    if (category.startsWith('dessert')) filters.cuisine = 'Desserts';
    if (category === 'jain' && profile.diet !== 'jain') return null;
    if (category.startsWith('veg')) filters.veg = true;
    if (simple[1]) preference = /salad|sprouts|idli|upma|khichdi/i;
  } else {
    preference = {
      breakfast:/dosa|idli|upma|paratha/i, lunch:/thali|rice|biryani|bowl/i,
      dinner:/biryani|curry|thali|paneer/i, snack:/chaat|puri|pav|roll/i,
      'late snack':/salad|idli|chaat|upma/i,
    }[idea[1].toLowerCase()];
  }
  const cap = idea ? Math.min(profile.budget, maxTotal ?? Infinity) : maxTotal;
  if (cap != null) filters.maxTotal = cap;
  const data = await call('search_restaurants', filters);
  if (!data.ok) return data.message || 'Search is unavailable. Please try again.';
  const meal = idea?.[1] || (simple && text.match(/\b(breakfast|lunch|dinner)\b/i)?.[1]);
  const venues = meal && filters.cuisine !== 'Desserts'
    ? data.results.filter(r => r.cuisine !== 'Desserts') : data.results;
  const choices = choicesFor(venues, qty, cap);
  if (preference) choices.sort((a,b) => Number(preference.test(b.dish.name)) - Number(preference.test(a.dish.name)));
  const exclusions = profile.allergens.length ? ' avoiding ' + profile.allergens.join(', ') : '';
  if (!choices.length) {
    const alternative = await suggestAlternative({ call, filters, qty, cap, profile, suggest });
    if (alternative) return alternative;
    return 'I couldn’t find an open match in ' + profile.city + exclusions + '. Would you like a different cuisine?';
  }
  const lines = choices.slice(0,3).map(({dish, restaurant, total}) =>
    '- ' + qty + ' × **' + dish.name + '** (' + dish.id + ') from ' + restaurant +
    ' · ₹' + total + ' delivered · ' + dish.etaMinutes + ' min');
  return ['Options for ' + (idea?.[1] || profile.city) + exclusions + ' including delivery', ...lines,
    'Which dish would you like to add?'].join('\n');
}
