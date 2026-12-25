import { calculateDeliveryFee } from '../services/guardrails.js';

// Handle simple catalogue requests without waiting for a model. Leave compound,
// unfamiliar or conversational requests to the full agent.
export async function discover({ text, profile, call, maxTotal }) {
  const idea = text.match(/^Suggest safe (breakfast|lunch|snack|dinner|late snack) options open now within my saved budget, including delivery$/i);
  const portions = text.match(/^(?:please )?([a-z ]{3,50}) for (two|three|four|\d{1,2})$/i);
  const simple = text.match(/^(?:get me |suggest |find |show me )?(?:a |some )?(light )?(jain|veg|vegetarian|chinese|desserts?)(?: food| lunch| dinner| breakfast)?(?:,? (?:without |i am allergic to )?(dairy|soy|gluten|peanut|egg)(?: free)?)?(?: under (?:₹|rs\.? *)?\d+)?$/i);
  if (!idea && !portions && !simple) return null;
  const filters = { onlyOpen:true };
  let qty = 1;
  let preference;
  if (portions) {
    if (/^(order|add|remove|replace|swap|change|cancel|don't|no|avoid|without)\b/i.test(portions[1])) return null;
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
  const choices = data.results.flatMap(r => r.sampleSafeDishes.map(d => {
    const subtotal = d.price * qty;
    return { dish:d, restaurant:r.name, total:subtotal + calculateDeliveryFee(subtotal) };
  })).filter(c => cap == null || c.total <= cap);
  if (preference) choices.sort((a,b) => Number(preference.test(b.dish.name)) - Number(preference.test(a.dish.name)));
  const exclusions = profile.allergens.length ? ' avoiding ' + profile.allergens.join(', ') : '';
  if (!choices.length) {
    return 'I couldn’t find an open match in ' + profile.city + exclusions + '. Would you like a different cuisine?';
  }
  const lines = choices.slice(0,3).map(({dish, restaurant, total}) =>
    '- ' + qty + ' × **' + dish.name + '** (' + dish.id + ') from ' + restaurant +
    ' · ₹' + total + ' delivered · ' + dish.etaMinutes + ' min');
  return ['Options for ' + (idea?.[1] || profile.city) + exclusions + ' including delivery', ...lines,
    'Which dish would you like to add?'].join('\n');
}
