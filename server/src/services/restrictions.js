import Cart from '../models/Cart.js';
import { ALLERGENS } from '../config/constants.js';

// Only allow additional exclusions. No client or model can relax the saved profile.
const diets = ['nonveg', 'eggetarian', 'veg', 'jain'];
const names = {
  dairy: 'dairy|milk|lactose|doodh', egg: 'eggs?|anda|ande',
  gluten: 'gluten|wheat', peanut: 'peanuts?|groundnuts?|moongphali|mungfali',
  soy: 'soy|soya', shellfish: 'shellfish|prawns?|shrimp',
  tree_nut: 'tree[ _-]?nuts?|almonds?|cashews?|walnuts?',
};

export function requestedRestrictions(message) {
  const text = message.toLowerCase().replace(/\bnon[ -]?veg(?:etarian)?\b/g, 'nonveg');
  const rules = new Set();
  if (/\bjain\b/.test(text)) rules.add('jain');
  if (/\b(veg|vegetarian|shakahari|meat[ -]free|no meat|no nonveg)\b/.test(text)) rules.add('veg');
  if (/\beggetarian\b/.test(text)) rules.add('eggetarian');
  if (/\bvegan\b/.test(text)) ['veg','dairy','egg'].forEach(rule => rules.add(rule));

  const aliases = Object.values(names).join('|') + '|nuts?';
  const exclude = phrase => {
    for (const [key, pattern] of Object.entries(names)) {
      if (new RegExp('\\b(?:' + pattern + ')\\b').test(phrase)) rules.add(key);
    }
    if (/\bnuts?\b/.test(phrase.replace(/\btree[ _-]?nuts?\b/g, ''))) {
      rules.add('tree_nut');
      rules.add('peanut');
    }
  };
  const list = '(?:' + aliases + ')(?:\\s*(?:,|and|or|aur|&|/|\\+)\\s*(?:' + aliases + '))*';
  const before = "\\b(?:no|avoid|without|exclude|allergic to|allergy to|allergies to|allergies:|allergy:|cannot eat|can[’']t eat|bina)\\s+(?:any )?";
  const after = '[ -]+(?:free|allerg(?:y|ies|ic)|intoleran(?:t|ce)|nahi|mat|se allergy|ke bina)\\b';
  for (const pattern of [before + list + '\\b', '\\b' + list + after]) {
    for (const match of text.matchAll(new RegExp(pattern, 'g'))) exclude(match[0]);
  }
  return [...rules];
}

export async function withBagRules(user, extra = []) {
  const bag = await Cart.findOne({ userId:user._id }, 'orderRules').lean();
  return restrictUser(user, [...extra, ...(bag?.orderRules || [])]);
}

export function restrictUser(user, extra = []) {
  const rules = [...new Set([...(user.orderRules || []), ...extra])]
    .filter(r => ALLERGENS.includes(r) || diets.includes(r));
  if (!rules.length) return user;
  const { profile } = user;
  const diet = diets.filter(d => d === profile.diet || rules.includes(d)).at(-1);
  const allergens = [...new Set([...profile.allergens, ...rules.filter(r => ALLERGENS.includes(r))])];
  return { ...user, orderRules:rules, profile:{ ...profile, diet, allergens } };
}
