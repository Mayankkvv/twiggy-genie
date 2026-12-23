import { useEffect, useState } from 'react';
import { Ban, CheckCircle2, Clock, MapPin, PackageCheck, Radio } from 'lucide-react';
import { apiRequest, formatINR, streamOrder } from '../lib/api.js';

const STAGES = ['PLACED', 'CONFIRMED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];

export default function OrdersView({
  orders,
  selectedOrderId,
  onSelectOrder,
  onRefreshOrders,
  notify,
}) {
  const [liveOrder, setLiveOrder] = useState(null);
  const [streamState, setStreamState] = useState('idle'); // idle | live | ended | error
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    if (!selectedOrderId && orders.length > 0) {
      onSelectOrder(orders[0].orderId || orders[0].id);
    }
  }, [orders, selectedOrderId, onSelectOrder]);

  useEffect(() => {
    if (!selectedOrderId) {
      setLiveOrder(null);
      setStreamState('idle');
      return;
    }

    const controller = new AbortController();
    setStreamState('live');

    streamOrder({
      orderId: selectedOrderId,
      signal: controller.signal,
      onEvent: (eventName, payload) => {
        if (eventName === 'order_update' && payload) {
          setLiveOrder(payload);
        } else if (eventName === 'stream_end') {
          setStreamState('ended');
          onRefreshOrders();
        } else if (eventName === 'stream_error') {
          setStreamState('error');
        }
      },
    }).catch((err) => {
      if (err.name !== 'AbortError') {
        setStreamState('error');
      }
    });

    return () => controller.abort();
  }, [selectedOrderId, onRefreshOrders]);

  const handleCancel = async (orderId) => {
    setCancelling(true);
    try {
      const data = await apiRequest(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
        method: 'POST',
        body: { reason: 'Cancelled from UI' },
      });
      setLiveOrder(data.order);
      setStreamState('ended');
      notify('success', `Order ${orderId} cancelled.`);
      onRefreshOrders();
    } catch (err) {
      notify('error', `${err.code}: ${err.message}`);
    } finally {
      setCancelling(false);
    }
  };

  if (orders.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center shadow-sm">
        <PackageCheck className="w-10 h-10 text-slate-300 mx-auto mb-3" />
        <h3 className="font-bold text-slate-800">No orders yet</h3>
        <p className="text-xs text-slate-500 mt-1">
          Place an order to watch live SSE stage updates appear here.
        </p>
      </div>
    );
  }

  const active =
    liveOrder && (liveOrder.orderId || liveOrder.id) === selectedOrderId
      ? liveOrder
      : orders.find((o) => (o.orderId || o.id) === selectedOrderId) || orders[0];

  const activeStatus = active?.status || 'PLACED';
  const stageIdx = STAGES.indexOf(activeStatus);
  const canCancel = activeStatus !== 'DELIVERED' && activeStatus !== 'CANCELLED';

  return (
    <div className="grid lg:grid-cols-5 gap-5">
      {/* History List */}
      <div className="lg:col-span-2 space-y-2.5">
        <h2 className="font-bold text-slate-900 text-sm px-1">Order History ({orders.length})</h2>
        {orders.map((o) => {
          const oid = o.orderId || o.id;
          const isSelected = oid === selectedOrderId;
          return (
            <button
              key={oid}
              type="button"
              onClick={() => onSelectOrder(oid)}
              className={`w-full text-left border rounded-2xl p-3.5 transition cursor-pointer ${
                isSelected
                  ? 'bg-orange-50 border-orange-300 shadow-sm'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold text-slate-900">{oid}</span>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    o.status === 'CANCELLED'
                      ? 'bg-red-100 text-red-700'
                      : o.status === 'DELIVERED'
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {o.status}
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-1">
                {o.restaurantName || o.restaurant?.name || o.restaurantId} •{' '}
                <strong>{formatINR(o.total)}</strong>
              </p>
            </button>
          );
        })}
      </div>

      {/* Live SSE Tracker */}
      <div className="lg:col-span-3 bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm font-bold text-slate-900">
                {active.orderId || active.id}
              </span>
              <span
                className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                  streamState === 'live'
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                <Radio className={`w-3 h-3 ${streamState === 'live' ? 'animate-pulse' : ''}`} />
                {streamState === 'live' ? 'LIVE SSE' : streamState.toUpperCase()}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {active.restaurantName || active.restaurant?.name || ''}
            </p>
          </div>
          {canCancel && (
            <button
              type="button"
              disabled={cancelling}
              onClick={() => handleCancel(active.orderId || active.id)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 hover:text-red-700 bg-red-50 px-3 py-1.5 rounded-xl cursor-pointer"
            >
              <Ban className="w-3.5 h-3.5" />
              {cancelling ? 'Cancelling...' : 'Cancel Order'}
            </button>
          )}
        </div>

        {/* Stepper */}
        {activeStatus === 'CANCELLED' ? (
          <div className="bg-red-50 border border-red-200 rounded-2xl p-4 text-xs text-red-800 font-semibold">
            This order was cancelled.
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-5 gap-2">
              {STAGES.map((stage, idx) => {
                const done = stageIdx >= idx;
                const current = stageIdx === idx;
                return (
                  <div key={stage} className="text-center">
                    <div
                      className={`h-2 rounded-full mb-2 transition-all ${
                        done ? 'bg-orange-500' : 'bg-slate-200'
                      } ${current && activeStatus !== 'DELIVERED' ? 'animate-pulse' : ''}`}
                    />
                    <p
                      className={`text-[10px] font-semibold leading-tight ${
                        done ? 'text-slate-900' : 'text-slate-400'
                      }`}
                    >
                      {stage.replaceAll('_', ' ')}
                    </p>
                  </div>
                );
              })}
            </div>
            {active.secondsToNextStage != null && activeStatus !== 'DELIVERED' && (
              <p className="text-xs text-slate-600 inline-flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5">
                <Clock className="w-3.5 h-3.5 text-orange-500" />
                Next status update in ~<strong>{active.secondsToNextStage}s</strong>
              </p>
            )}
            {activeStatus === 'DELIVERED' && (
              <p className="text-xs text-emerald-700 inline-flex items-center gap-1.5 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-1.5 font-semibold">
                <CheckCircle2 className="w-4 h-4" />
                Delivered successfully!
              </p>
            )}
          </div>
        )}

        <div className="text-xs bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-start gap-2">
          <MapPin className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-slate-800">Delivery Address</p>
            <p className="text-slate-600">{active.deliveryAddress}</p>
          </div>
        </div>

        {/* Receipt */}
        <div className="space-y-1.5 text-xs border-t border-slate-100 pt-3">
          {(active.items || []).map((it, i) => (
            <div key={it.dishId || i} className="flex justify-between text-slate-700">
              <span>
                {it.quantity}× {it.name}
              </span>
              <span>{formatINR(it.lineTotal ?? Number(it.price) * Number(it.quantity))}</span>
            </div>
          ))}
          <div className="flex justify-between font-bold text-slate-900 pt-2 border-t border-slate-100 text-sm">
            <span>Total Paid</span>
            <span>{formatINR(active.total)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}