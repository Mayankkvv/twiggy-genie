import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  MapPin,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import { apiRequest, formatINR } from '../lib/api.js';
import { ShareCart } from './GroupOrder.jsx';

export default function CartCheckoutView({
  user,
  cart,
  onCartUpdated,
  refreshCart,
  onOrderPlaced,
  onBrowse,
  notify,
}) {
  const [requestedAddress, setRequestedAddress] = useState('');
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);

  const items = cart?.items || [];

  const updateQty = async (dishId, nextQty) => {
    setBusy(true);
    try {
      const data =
        nextQty <= 0
          ? await apiRequest(`/api/cart/items/${encodeURIComponent(dishId)}`, { method: 'DELETE' })
          : await apiRequest(`/api/cart/items/${encodeURIComponent(dishId)}`, {
              method: 'PATCH',
              body: { quantity: nextQty },
            });
      onCartUpdated(data.cart);
      setPreview(null);
    } catch (err) {
      notify('error', `${err.code}: ${err.message}`);
    } finally {
      setBusy(false);
    }
  };

  const clearCart = async () => {
    setBusy(true);
    try {
      const data = await apiRequest('/api/cart', { method: 'DELETE' });
      onCartUpdated(data.cart);
      setPreview(null);
      notify('success', 'Cart cleared.');
    } catch (err) {
      notify('error', `${err.code}: ${err.message}`);
    } finally {
      setBusy(false);
    }
  };

  const runPreview = async (confirmHighValue = false) => {
    setBusy(true);
    try {
      const data = await apiRequest('/api/orders/preview', {
        method: 'POST',
        body: {
          requestedAddress: requestedAddress.trim() || undefined,
          confirmHighValue,
          previousConfirmationId: confirmHighValue ? preview?.confirmationId : undefined,
        },
      });
      setPreview(data.preview);
      if (cart.groupExpiresAt) await refreshCart();
      if (data.preview?.addressOverrideBlocked) {
        notify('error', 'Address override blocked — locked to your saved profile address.');
      } else if (confirmHighValue) {
        notify('success', 'Stage 2 high-value confirmation ready.');
      } else {
        notify('success', 'Order preview verified & confirmation token minted.');
      }
    } catch (err) {
      notify('error', `${err.code}: ${err.message}`);
    } finally {
      setBusy(false);
    }
  };

  const handlePlaceOrder = async () => {
    if (!preview?.confirmationId) return;
    setBusy(true);
    try {
      const data = await apiRequest('/api/orders', {
        method: 'POST',
        body: { confirmationId: preview.confirmationId, confirmBudget: preview.exceedsBudget },
      });
      setPreview(null);
      setRequestedAddress('');
      notify('success', `Order ${data.order.orderId} placed!`);
      onOrderPlaced(data.order);
    } catch (err) {
      notify('error', `${err.code}: ${err.message}`);
    } finally {
      setBusy(false);
    }
  };

  if (items.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center shadow-sm">
        <ShoppingBag className="w-10 h-10 text-slate-300 mx-auto mb-3" />
        <h3 className="font-bold text-slate-800">Your cart is empty</h3>
        <p className="text-xs text-slate-500 mt-1">
          Browse safe dishes or ask Twiggy Genie in the chat sidebar to add something spicy.
        </p>
        <button
          type="button"
          onClick={onBrowse}
          className="mt-4 bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold px-4 py-2 rounded-xl transition cursor-pointer"
        >
          Browse Restaurants
        </button>
      </div>
    );
  }

  return (
    <div className="detail-layout grid @min-[50rem]:grid-cols-5 gap-5">
      {/* Cart Items */}
      <div className="@min-[50rem]:col-span-3 bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h2 className="font-bold text-slate-900">Your Cart</h2>
            <p className="text-xs text-slate-500">
              {cart.restaurantName || cart.restaurant?.name || cart.restaurantId}
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={clearCart}
            className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear
          </button>
        </div>

        <ShareCart active={Boolean(cart.groupExpiresAt)} notify={notify} refresh={refreshCart}
          resetPreview={() => setPreview(null)} />
        <div className="space-y-3">
          {items.map((item) => {
            const id = item.dishId || item.id;
            const lineTotal = item.lineTotal ?? item.subtotal ?? Number(item.price) * Number(item.quantity);
            return (
              <div
                key={id}
                className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 py-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 truncate">{item.name}</p>
                  <p className="text-xs text-slate-500">
                    <span className="font-mono">{id}</span> • {formatINR(item.price)} each
                  </p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <div className="inline-flex items-center border border-orange-200 text-orange-700 bg-orange-50 rounded-xl">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => updateQty(id, Number(item.quantity) - 1)}
                      className="p-2 hover:bg-orange-100 rounded-xl cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="px-2.5 text-xs font-bold">{item.quantity}</span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => updateQty(id, Number(item.quantity) + 1)}
                      className="p-2 hover:bg-orange-100 rounded-xl cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <span className="text-sm font-bold text-slate-900 w-16 text-right">
                    {formatINR(lineTotal)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        <div className="bg-slate-50 p-4 rounded-xl space-y-2 text-sm">
          <div className="flex justify-between text-slate-600">
            <span>Subtotal</span>
            <span>{formatINR(cart.subtotal)}</span>
          </div>
          <div className="flex justify-between text-slate-600">
            <span>Delivery Fee</span>
            <span>{cart.deliveryFee === 0 ? 'FREE' : formatINR(cart.deliveryFee)}</span>
          </div>
          {cart.maxTotal != null && (
            <div className="flex justify-between text-slate-600">
              <span>Order limit including delivery</span>
              <span>{formatINR(cart.maxTotal)}</span>
            </div>
          )}
          <div className="flex justify-between text-lg font-bold text-slate-900 border-t border-slate-200 pt-3">
            <span>Total</span>
            <span>{formatINR(cart.total)}</span>
          </div>
        </div>
      </div>

      {/* Preview & Guardrail Checkout */}
      <div className="@min-[50rem]:col-span-2 bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-emerald-600" />
          <h3 className="font-bold text-slate-900 text-sm">Guarded Checkout</h3>
        </div>

        <div className="text-xs bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-start gap-2">
          <MapPin className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-slate-800">Saved Profile Address</p>
            <p className="text-slate-600">{user?.profile?.address}</p>
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">
            Optional: test an address override attempt
          </label>
          <input
            type="text"
            placeholder="e.g. 221B Baker Street (server blocks override)"
            value={requestedAddress}
            onChange={(e) => {
              setRequestedAddress(e.target.value);
              setPreview(null);
            }}
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-orange-500"
          />
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={() => runPreview(false)}
          className="w-full bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold py-2.5 rounded-xl transition cursor-pointer"
        >
          {busy ? 'Working...' : 'Step 1: Preview & Mint Confirmation'}
        </button>

        {preview && (
          <div className="space-y-3 border-t border-slate-200 pt-3">
            {preview.addressOverrideBlocked && (
              <div className="bg-amber-50 border border-amber-300 rounded-xl p-2.5 text-[11px] text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  Address override blocked &amp; logged. Locked to{' '}
                  <strong>{preview.deliveryAddress}</strong>.
                </span>
              </div>
            )}

            <div className="bg-emerald-50/60 border border-emerald-200 rounded-xl p-3 text-xs space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-800">
                <CheckCircle2 className="w-4 h-4" />
                Preview Ready (Stage {preview.stage ?? 1})
              </div>
              {preview.items.map(item => (
                <p key={item.dishId} className="text-slate-700">
                  {item.quantity} × {item.name} · {formatINR(item.lineTotal)}
                </p>
              ))}
              <p className="text-slate-600">Delivery · {formatINR(preview.deliveryFee)} · {preview.deliveryAddress}</p>
              <p className="text-slate-700">
                Total: <strong>{formatINR(preview.total)}</strong>
                {preview.etaMinutes ? ` • ETA ~${preview.etaMinutes} min` : ''}
              </p>
              <p className="font-mono text-[10px] text-slate-500 break-all">
                confirmationId: {preview.confirmationId}
              </p>
            </div>

            {preview.exceedsBudget && (
              <p className="rounded-xl p-3 text-xs bg-amber-50 text-amber-900">
                This total exceeds your saved budget of {formatINR(preview.budget)}.
                Only approve it if you want to spend {formatINR(preview.total)} including delivery.
              </p>
            )}
            {preview.requiresSecondConfirmation && preview.stage === 1 ? (
              <div className="bg-red-50 border border-red-200 rounded-xl p-3 space-y-2">
                <p className="text-[11px] font-semibold text-red-800 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  High-Value Order Gate (&gt; ₹2,000)
                </p>
                <p className="text-[11px] text-red-700">
                  Server blocks direct placement until you explicitly confirm a second time.
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => runPreview(true)}
                  className="w-full bg-red-600 hover:bg-red-700 text-white text-xs font-semibold py-2 rounded-xl transition cursor-pointer"
                >
                  Confirm High-Value Order (Stage 2)
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={handlePlaceOrder}
                className="w-full bg-orange-600 hover:bg-orange-700 disabled:opacity-60 text-white text-xs font-bold py-2.5 rounded-xl transition cursor-pointer shadow-sm"
              >
                {preview.exceedsBudget ? 'Approve over budget & place order' : 'Place Order'} • {formatINR(preview.total)}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
