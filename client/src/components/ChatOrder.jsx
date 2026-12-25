import { useEffect, useRef, useState } from 'react';
import { Bike, ShoppingBag, X } from 'lucide-react';
import { formatINR, streamOrder } from '../lib/api.js';

const stages = {
  PLACED: 'Order placed', ACCEPTED: 'Restaurant accepted', PREPARING: 'Preparing your meal',
  OUT_FOR_DELIVERY: 'Out for delivery', DELIVERED: 'Delivered', CANCELLED: 'Cancelled',
};

const terminal = status => ['CANCELLED', 'DELIVERED'].includes(status);

function Tracking({ order, onOpen, onDismiss, reportDelivery }) {
  const [current, setCurrent] = useState(order);
  const [offline, setOffline] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const status = terminal(order.status) ? order.status : current.status;
  const done = terminal(status);
  const previous = useRef(order.status);
  useEffect(() => {
    if (previous.current === status) return;
    previous.current = status;
    reportDelivery({
      id: order.orderId + '-' + status, delivery: true, orderId: order.orderId,
      restaurant: order.restaurantName, status: stages[status],
    });
  }, [status, order.orderId, order.restaurantName, reportDelivery]);
  useEffect(() => {
    if (done) return;
    const controller = new AbortController();
    const { signal } = controller;
    let completed = false;
    streamOrder({ orderId: order.orderId, signal, onEvent(event, data) {
      if (signal.aborted) return;
      if (event === 'order_update') {
        completed = terminal(data.status);
        setCurrent(data);
      }
      if (event === 'stream_error') setOffline(true);
    }}).then(() => {
      if (!signal.aborted && !completed) setOffline(true);
    }).catch(() => { if (!signal.aborted) setOffline(true); });
    return () => controller.abort();
  }, [order.orderId, attempt, done]);
  return (
    <div className="flex gap-2 items-center text-xs">
      <Bike size={16} className="text-orange-600 shrink-0" />
      <button type="button" onClick={() => onOpen(order.orderId)} className="text-left min-w-0 flex-1 cursor-pointer">
        <span className="font-bold block" aria-live="polite">{stages[status]}</span>
        <span className="block text-slate-500 truncate">{order.restaurantName} · {formatINR(order.total)}</span>
      </button>
      {done ? <button aria-label="Dismiss delivery update" type="button" onClick={onDismiss}><X size={14} /></button>
        : offline && <button type="button" onClick={() => { setOffline(false); setAttempt(n => n + 1); }}>Reconnect</button>}
    </div>
  );
}

export default function ChatOrder({ cart, orders, openCart, openOrder, reportDelivery }) {
  const [dismissed, setDismissed] = useState([]);
  const active = orders.filter((o, index) => !terminal(o.status) ||
    (index === 0 && !dismissed.includes(o.orderId)));
  if (!cart.itemCount && !active.length) return null;
  return (
    <section aria-label="Cart and delivery" className="shrink-0 max-h-[23%] overflow-y-auto bg-white border-b border-slate-200 px-4 py-2 space-y-2 text-slate-900">
      {cart.itemCount > 0 && (
        <button type="button" onClick={openCart} className="text-xs flex items-center gap-2 w-full cursor-pointer">
          <ShoppingBag size={16} className="text-orange-600 shrink-0" />
          <span className="truncate text-left flex-1">{cart.items.map(i => i.quantity + ' × ' + i.name).join(', ')}</span>
          <strong className="text-orange-700">Cart · {formatINR(cart.total)}</strong>
        </button>
      )}
      {active.map(order => <Tracking key={order.orderId} order={order} onOpen={openOrder}
        reportDelivery={reportDelivery}
        onDismiss={() => setDismissed(prev => [...prev, order.orderId])} />)}
    </section>
  );
}
