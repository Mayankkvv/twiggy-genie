import { useEffect, useState } from 'react';
import { History, Plus } from 'lucide-react';
import { formatINR } from '../lib/api.js';

const primary = 'rounded-xl bg-orange-600 hover:bg-orange-700 text-white px-3 py-2 text-xs font-bold cursor-pointer';
const secondary = 'rounded-xl bg-white border border-slate-200 hover:border-orange-400 text-slate-700 px-3 py-2 text-xs font-semibold cursor-pointer';

// The model can mention arbitrary names and IDs. Only create buttons for items
// returned as safe by MCP and explicitly mentioned in the completed answer.
function recommendations(message) {
  const verified = new Map();
  for (const { ok, data } of message.traces) {
    if (!ok) continue;
    for (const venue of data.results || []) {
      if (venue.is_open) {
        for (const dish of venue.sampleSafeDishes) verified.set(dish.id, dish);
      }
    }
    if (data.restaurant?.orderable) {
      for (const dish of data.dishes) {
        if (dish.safeForUser) verified.set(dish.id, dish);
      }
    }
  }
  const ids = new Set(message.content.match(/\bD\d{4}\b/g));
  return [...ids].map(id => verified.get(id)).filter(Boolean).slice(0, 3);
}

function ReviewActions({ preview, cart, send }) {
  const until = Date.parse(preview.expiresAt);
  const [expired, setExpired] = useState(() => until <= Date.now());
  useEffect(() => {
    const timer = setTimeout(() => setExpired(true), Math.max(0, until - Date.now()));
    return () => clearTimeout(timer);
  }, [until]);

  const matches = preview.total === cart.total && preview.items.length === cart.items.length &&
    preview.items.every(line => cart.items.some(i => i.dishId === line.dishId && i.quantity === line.quantity));
  if (!matches || expired) {
    return cart.itemCount > 0 && (
      <button className={secondary} onClick={() => send('preview')}>Review updated cart</button>
    );
  }
  const action = preview.requiresSecondConfirmation ? 'Continue to final review'
    : preview.exceedsBudget ? 'Approve over budget and place order' : 'Place order';
  return (
    <div className="flex flex-wrap gap-2">
      <button className={primary} onClick={() => send('yes')}>{action} · {formatINR(preview.total)}</button>
      <button className={secondary} onClick={() => send('no thanks')}>Not now</button>
    </div>
  );
}

export default function ChatActions({ message, usual, cart, send }) {
  if (message.id === 'welcome') {
    if (!usual || cart.itemCount) return null;
    return (
      <section className="w-full rounded-2xl border border-orange-200 bg-orange-50 p-3 text-xs text-slate-800">
        <p className="flex items-center gap-1.5 font-semibold text-orange-700"><History size={14} />Your usual</p>
        <p className="font-bold mt-2">{usual.name} · {formatINR(usual.price)}</p>
        <p className="mb-2 text-slate-600">{usual.restaurantName}</p>
        <button className={secondary} onClick={() => send('order ' + usual.dishId)}>Add one and review</button>
      </section>
    );
  }
  if (!message.meta) return null;
  const last = message.traces.at(-1);
  if (!last?.ok) return null;
  if (last.data.preview) return <ReviewActions preview={last.data.preview} cart={cart} send={send} />;
  if (last.data.cart?.itemCount && cart.itemCount) {
    return <button className={primary} onClick={() => send('preview')}>Review cart · {formatINR(cart.total)}</button>;
  }
  if (!['search_restaurants', 'get_menu'].includes(last.tool)) return null;
  return recommendations(message).map(dish => (
    <button key={dish.id} className={secondary + ' flex items-center text-left gap-1.5 max-w-full'}
      onClick={() => send('add ' + dish.id)}>
      <Plus size={13} className="text-orange-600 shrink-0" />
      <span>Add {dish.name} · {formatINR(dish.price)}</span>
    </button>
  ));
}
