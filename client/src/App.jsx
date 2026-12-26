import { useCallback, useEffect, useState } from 'react';
import {
  LogOut,
  Package,
  ShieldCheck,
  ShoppingCart,
  Store,
} from 'lucide-react';
import { apiRequest, getStoredToken, setStoredToken } from './lib/api.js';
import AuthView from './components/AuthView.jsx';
import BrowseView from './components/BrowseView.jsx';
import CartCheckoutView from './components/CartCheckoutView.jsx';
import OrdersView from './components/OrdersView.jsx';
import ProfileAuditView from './components/ProfileAuditView.jsx';
import GenieAssistant from './components/GenieAssistant.jsx';
import ThemeToggle from './components/ThemeToggle.jsx';
import { GuestMenu } from './components/GroupOrder.jsx';

const FALLBACK_META = {
  cities: ['Bengaluru', 'Mumbai', 'Delhi', 'Chennai', 'Hyderabad', 'Pune'],
  cuisines: ['South Indian', 'North Indian', 'Chinese', 'Fast Food', 'Biryani', 'Street Food', 'Desserts'],
  diets: ['veg', 'jain', 'eggetarian', 'nonveg'],
  allergens: ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish'],
};

export default function App() {
  const [meta, setMeta] = useState(FALLBACK_META);
  const [token, setToken] = useState(() => getStoredToken());
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(Boolean(token));

  const [tab, setTab] = useState('browse'); // browse | cart | orders | profile

  const [cart, setCart] = useState({ items: [], itemCount: 0, subtotal: 0, deliveryFee: 0, total: 0 });
  const [orders, setOrders] = useState([]);
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [memory, setMemory] = useState(null);
  const [audit, setAudit] = useState({ summary: {}, logs: [] });
  const [toast, setToast] = useState(null);
  const [invite, setInvite] = useState(() => location.hash.match(/^#group=([a-f0-9]{48})$/)?.[1]);
  useEffect(() => {
    const update = () => setInvite(location.hash.match(/^#group=([a-f0-9]{48})$/)?.[1]);
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);

  const notify = useCallback((type, message) => {
    setToast({ type, message, id: Date.now() });
    setTimeout(() => {
      setToast((curr) => (curr && curr.message === message ? null : curr));
    }, 3500);
  }, []);

  useEffect(() => {
    apiRequest('/api/meta', { token: '' })
      .then((d) => {
        if (d?.cities?.length) setMeta(d);
      })
      .catch(() => {});
  }, []);

  const refreshCart = useCallback(async () => {
    try {
      const d = await apiRequest('/api/cart');
      setCart(d.cart || { items: [], itemCount: 0, subtotal: 0, deliveryFee: 0, total: 0 });
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    if (!cart.groupExpiresAt || !user) return;
    const timer = setInterval(refreshCart, 4000);
    return () => clearInterval(timer);
  }, [cart.groupExpiresAt, user, refreshCart]);

  const refreshOrders = useCallback(async () => {
    try {
      const d = await apiRequest('/api/orders?limit=20');
      setOrders(d.orders || []);
    } catch {
      // ignore
    }
  }, []);

  const refreshMemory = useCallback(async () => {
    try {
      const d = await apiRequest('/api/memory');
      setMemory(d.memory || null);
    } catch {
      // ignore
    }
  }, []);

  const refreshAudit = useCallback(async () => {
    try {
      const d = await apiRequest('/api/audit?limit=40');
      setAudit({ summary: d.summary || {}, logs: d.logs || [] });
    } catch {
      // ignore
    }
  }, []);

  const refreshAll = useCallback(async () => {
    await Promise.all([refreshCart(), refreshOrders(), refreshMemory(), refreshAudit()]);
  }, [refreshCart, refreshOrders, refreshMemory, refreshAudit]);

  useEffect(() => {
    if (!token) return;

    // A previous session's profile must never restore it after sign-out.
    const controller = new AbortController();
    apiRequest('/api/auth/me', { token, signal: controller.signal })
      .then((d) => {
        if (!controller.signal.aborted) {
          setUser(d.user);
          refreshAll();
        }
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setStoredToken('');
        setToken('');
        setUser(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setBooting(false);
      });
    return () => controller.abort();
  }, [token, refreshAll]);

  const handleAuthenticated = (newToken, newUser) => {
    setStoredToken(newToken);
    setToken(newToken);
    setUser(newUser);
    setTab('browse');
    notify('success', `Welcome, ${newUser.name}!`);
  };

  const handleLogout = () => {
    setStoredToken('');
    setToken('');
    setUser(null);
    setCart({ items: [], itemCount: 0, subtotal: 0, deliveryFee: 0, total: 0 });
    setOrders([]);
    setSelectedOrderId(null);
    setMemory(null);
    setAudit({ summary: {}, logs: [] });
  };

  const handleAddToCart = useCallback(
    async (dishId, quantity = 1) => {
      try {
        const data = await apiRequest('/api/cart/items', {
          method: 'POST',
          body: { dishId, quantity },
        });
        setCart(data.cart);
        notify('success', `Added ${dishId} to cart.`);
        refreshAudit();
        return true;
      } catch (err) {
        if (err.code === 'DIFFERENT_RESTAURANT' || /different restaurant/i.test(err.message)) {
          const confirmReplace = window.confirm(
            'Your cart has items from another restaurant. Replace your cart with this dish?'
          );
          if (confirmReplace) {
            try {
              const data = await apiRequest('/api/cart/items', {
                method: 'POST',
                body: { dishId, quantity, clearIfDifferentRestaurant: true },
              });
              setCart(data.cart);
              notify('success', `Cart replaced & added ${dishId}.`);
              return true;
            } catch (err2) {
              notify('error', `${err2.code}: ${err2.message}`);
              refreshAudit();
              return false;
            }
          }
          return false;
        }
        notify('error', `${err.code}: ${err.message}`);
        refreshAudit();
        return false;
      }
    },
    [notify, refreshAudit]
  );

  const handleOrderPlaced = (order) => {
    setSelectedOrderId(order.orderId || order.id);
    setTab('orders');
    refreshAll();
  };

  if (booting) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-slate-50 text-slate-600 text-sm">
        Loading Twiggy Genie...
      </div>
    );
  }

  if (!user) {
    return <AuthView meta={meta} onAuthenticated={handleAuthenticated} />;
  }

  const tabs = [
    { id: 'browse', label: 'Browse', icon: Store },
    { id: 'cart', label: 'Cart', icon: ShoppingCart, badge: cart?.itemCount || 0 },
    { id: 'orders', label: 'Orders', icon: Package },
    { id: 'profile', label: 'Profile & Audit', icon: ShieldCheck },
  ];

  return (
    <div className="h-dvh flex flex-col overflow-hidden bg-slate-50">
      {/* Top Navbar */}
      <header className="min-h-18 py-2 shrink-0 bg-white border-b border-slate-200 px-3 sm:px-6 flex items-center justify-between gap-2 z-20">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="brand-mark" aria-hidden="true" />
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 leading-snug whitespace-nowrap">
              Twiggy <span className="text-orange-600">Genie</span>
            </h1>
            <p className="text-[11px] sm:text-xs text-slate-500 truncate">
              {user.profile?.city} • <span className="uppercase">{user.profile?.diet}</span>
              {user.profile?.allergens?.length
                ? ` • No ${user.profile.allergens.join(', ')}`
                : ''}{' '}
              • ₹{user.profile?.budget}
            </p>
          </div>
        </div>

        <nav className="hidden min-[900px]:flex items-center gap-1 shrink-0">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-sm font-semibold transition cursor-pointer ${
                  active ? 'bg-orange-50 text-orange-700' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
                {t.badge > 0 && (
                  <span className="bg-orange-600 text-white text-[10px] px-1.5 py-0.2 rounded-full">
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-1.5">
          <ThemeToggle />
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-red-600 px-2.5 py-1.5 rounded-xl hover:bg-slate-100 cursor-pointer"
            title="Sign out"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden lg:inline">Sign Out</span>
          </button>
        </div>
      </header>

      {/* Mobile Nav Tabs */}
      <nav className="min-[900px]:hidden shrink-0 bg-white border-b border-slate-200 px-1 py-1 grid grid-cols-[1fr_1fr_1fr_1.3fr]">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              aria-current={active ? 'page' : undefined}
              className={`relative inline-flex flex-col sm:flex-row justify-center items-center gap-1 py-2 rounded-lg text-[11px] sm:text-xs font-semibold ${
                active ? 'bg-orange-50 text-orange-700' : 'text-slate-600'
              }`}
            >
              <Icon size={16} />
              {t.label}
              {t.badge > 0 && (
                <span className="absolute left-[58%] top-0 sm:static bg-orange-600 text-white text-[10px] px-1.5 rounded-full">
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Main Split Workspace */}
      <div className="flex-1 flex max-md:flex-col overflow-hidden">
        <main id="food-workspace" className="workspace flex-1 min-w-0 min-h-0 overflow-y-auto thin-scroll p-3 sm:p-5 xl:p-6">
          {invite && <GuestMenu key={invite} invite={invite} notify={notify} leave={() => { location.hash = ''; }} />}
          {tab === 'browse' && (
            <BrowseView
              key={user.profile.city}
              user={user}
              meta={meta}
              memory={memory}
              onAddToCart={handleAddToCart}
              onOpenCart={() => setTab('cart')}
              notify={notify}
            />
          )}
          {tab === 'cart' && (
            <CartCheckoutView
              user={user}
              cart={cart}
              onCartUpdated={setCart}
              refreshCart={refreshCart}
              onOrderPlaced={handleOrderPlaced}
              onBrowse={() => setTab('browse')}
              notify={notify}
            />
          )}
          {tab === 'orders' && (
            <OrdersView
              key={selectedOrderId}
              orders={orders}
              selectedOrderId={selectedOrderId}
              onSelectOrder={setSelectedOrderId}
              onRefreshOrders={refreshOrders}
              notify={notify}
            />
          )}
          {tab === 'profile' && (
            <ProfileAuditView
              key={JSON.stringify([user.name, user.profile])}
              user={user}
              meta={meta}
              audit={audit}
              onUserUpdated={(updated) => { setUser(updated); refreshAll(); }}
              onRefreshAudit={refreshAudit}
              notify={notify}
            />
          )}
        </main>

        <GenieAssistant onToolMutation={refreshAll} cart={cart} orders={orders} usual={memory?.suggestedUsual}
          openCart={() => setTab('cart')}
          openOrder={id => { setSelectedOrderId(id); setTab('orders'); }} />
      </div>

      {/* Toast */}
      {toast && (
        <div
          className={`pointer-events-none fixed bottom-26 sm:bottom-4 left-4 right-4 sm:right-auto z-50 max-w-sm px-4 py-2.5 rounded-2xl shadow-lg text-xs font-semibold border ${
            toast.type === 'error'
              ? 'bg-red-600 text-white border-red-700'
              : 'bg-slate-900 text-white border-slate-800'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
