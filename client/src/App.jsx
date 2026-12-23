import { useCallback, useEffect, useState } from 'react';
import {
  Bot,
  LogOut,
  Package,
  ShieldCheck,
  ShoppingCart,
  Store,
  UtensilsCrossed,
} from 'lucide-react';
import { apiRequest, getStoredToken, setStoredToken } from './lib/api.js';
import AuthView from './components/AuthView.jsx';
import BrowseView from './components/BrowseView.jsx';
import CartCheckoutView from './components/CartCheckoutView.jsx';
import OrdersView from './components/OrdersView.jsx';
import ProfileAuditView from './components/ProfileAuditView.jsx';
import ChatSidebar from './components/ChatSidebar.jsx';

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
  const [booting, setBooting] = useState(true);

  const [tab, setTab] = useState('browse'); // browse | cart | orders | profile
  const [chatOpenMobile, setChatOpenMobile] = useState(false);

  const [cart, setCart] = useState({ items: [], itemCount: 0, subtotal: 0, deliveryFee: 0, total: 0 });
  const [orders, setOrders] = useState([]);
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [memory, setMemory] = useState(null);
  const [audit, setAudit] = useState({ summary: {}, logs: [] });
  const [toast, setToast] = useState(null);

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
    if (!token) {
      setUser(null);
      setBooting(false);
      return;
    }

    apiRequest('/api/auth/me', { token })
      .then((d) => {
        setUser(d.user);
      })
      .catch(() => {
        setStoredToken('');
        setToken('');
        setUser(null);
      })
      .finally(() => setBooting(false));
  }, [token]);

  useEffect(() => {
    if (user) {
      refreshAll();
    }
  }, [user, refreshAll]);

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
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600 text-sm">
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
    <div className="h-screen flex flex-col overflow-hidden bg-slate-50">
      {/* Top Navbar */}
      <header className="h-14 shrink-0 bg-white border-b border-slate-200 px-4 flex items-center justify-between gap-3 z-20">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-orange-600 text-white flex items-center justify-center shrink-0">
            <UtensilsCrossed className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-bold text-slate-900 leading-none">
              Twiggy <span className="text-orange-600">Genie</span>
            </h1>
            <p className="text-[10px] text-slate-500 truncate mt-0.5">
              {user.profile?.city} • <span className="uppercase">{user.profile?.diet}</span>
              {user.profile?.allergens?.length
                ? ` • No ${user.profile.allergens.join(', ')}`
                : ''}{' '}
              • ₹{user.profile?.budget}
            </p>
          </div>
        </div>

        <nav className="hidden md:flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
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

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setChatOpenMobile(true)}
            className="lg:hidden inline-flex items-center gap-1 bg-slate-900 text-white text-xs font-semibold px-2.5 py-1.5 rounded-xl cursor-pointer"
          >
            <Bot className="w-3.5 h-3.5" />
            AI Chat
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-red-600 px-2.5 py-1.5 rounded-xl hover:bg-slate-100 cursor-pointer"
            title="Sign out"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </div>
      </header>

      {/* Mobile Nav Tabs */}
      <nav className="md:hidden shrink-0 bg-white border-b border-slate-200 px-2 py-1.5 flex gap-1 overflow-x-auto">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                active ? 'bg-orange-50 text-orange-700' : 'text-slate-600'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
              {t.badge > 0 && (
                <span className="bg-orange-600 text-white text-[10px] px-1.5 rounded-full">
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Main Split Workspace */}
      <div className="flex-1 flex overflow-hidden">
        <main className="flex-1 overflow-y-auto thin-scroll p-4 md:p-6">
          {tab === 'browse' && (
            <BrowseView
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
              onOrderPlaced={handleOrderPlaced}
              onBrowse={() => setTab('browse')}
              notify={notify}
            />
          )}
          {tab === 'orders' && (
            <OrdersView
              orders={orders}
              selectedOrderId={selectedOrderId}
              onSelectOrder={setSelectedOrderId}
              onRefreshOrders={refreshOrders}
              notify={notify}
            />
          )}
          {tab === 'profile' && (
            <ProfileAuditView
              user={user}
              meta={meta}
              audit={audit}
              onUserUpdated={setUser}
              onRefreshAudit={refreshAudit}
              notify={notify}
            />
          )}
        </main>

        {/* Desktop AI Chat Sidebar */}
        <div className="hidden lg:block w-97.5 shrink-0 h-full">
          <ChatSidebar onToolMutation={refreshAll} />
        </div>
      </div>

      {/* Mobile AI Chat Drawer */}
      {chatOpenMobile && (
        <div className="fixed inset-0 z-50 lg:hidden bg-slate-950/50 flex justify-end">
          <div className="w-full max-w-sm h-full">
            <ChatSidebar
              onToolMutation={refreshAll}
              onCloseMobile={() => setChatOpenMobile(false)}
            />
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div
          className={`fixed bottom-4 left-4 z-50 max-w-sm px-4 py-2.5 rounded-2xl shadow-lg text-xs font-semibold border ${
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