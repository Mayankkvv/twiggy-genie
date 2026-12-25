import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  CookingPot,
  ShieldCheck,
  Flame,
  History,
  Plus,
  Search,
  ShieldAlert,
  Star,
  Store,
  X,
} from 'lucide-react';
import { apiRequest, formatINR } from '../lib/api.js';

const cuisineArt = {
  'South Indian': 'dosa', 'North Indian': 'paneer', Chinese: 'noodles',
  Desserts: 'jamun', Healthy: 'salad', Biryani: 'biryani', Seafood: 'fish', 'Street Food': 'puri',
};

function RestaurantCover({ restaurant }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <div className="food-cover food-placeholder"><Store size={38} /></div>;
  }
  return (
    <img
      className="food-cover"
      loading="lazy"
      src={`/restaurants/${encodeURIComponent(restaurant.id)}.jpg`}
      alt={`Illustrative venue for ${restaurant.name}, ${restaurant.cuisine}`}
      title="AI-generated restaurant illustration"
      onError={() => setFailed(true)}
    />
  );
}

function FoodCover({ cuisine, name = '' }) {
  const photo = ['idli', 'dosa', 'biryani', 'jamun', 'noodles', 'salad', 'pani puri']
    .find((dish) => name.toLowerCase().includes(dish)) || cuisineArt[cuisine];
  return photo ? (
    <img className="food-cover" loading="lazy" alt="" src={`/food/${photo === 'pani puri' ? 'puri' : photo}.jpg`} />
  ) : (
    <div className="food-cover food-placeholder"><CookingPot size={38} /></div>
  );
}

function SpiceDots({ level = 0 }) {
  const n = Math.min(Math.max(Number(level) || 0, 0), 5);
  if (n === 0) return <span className="text-[11px] text-slate-400">Mild</span>;
  return (
    <span className="inline-flex items-center gap-0.5" title={`Spice ${n}/5`}>
      {Array.from({ length: n }).map((_, i) => (
        <Flame key={i} className="w-3 h-3 text-orange-500 fill-orange-500" />
      ))}
    </span>
  );
}

function DietBadge({ vegType, jainFriendly }) {
  const isVeg = vegType === 'veg' || jainFriendly;
  const color =
    vegType === 'nonveg'
      ? 'border-red-600 text-red-600'
      : vegType === 'egg' || vegType === 'eggetarian'
        ? 'border-amber-600 text-amber-600'
        : 'border-emerald-600 text-emerald-600';
  const label = jainFriendly ? 'Jain' : vegType === 'nonveg' ? 'Non-Veg' : isVeg ? 'Veg' : vegType;
  return (
    <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold uppercase ${color}`}>
      {label}
    </span>
  );
}

export default function BrowseView({ user, meta, memory, onAddToCart, onOpenCart, notify }) {
  const [viewMode, setViewMode] = useState('restaurants'); // restaurants | dishes
  const [filters, setFilters] = useState({
    city: user?.profile?.city || 'Bengaluru',
    cuisine: '',
    q: '',
    maxPrice: '',
    maxEtaMinutes: '',
    minSpice: '',
    onlyOpen: true,
    sortBy: 'eta',
  });

  const [restaurants, setRestaurants] = useState([]);
  const [dishes, setDishes] = useState([]);
  const [totalMatched, setTotalMatched] = useState(0);
  const [loading, setLoading] = useState(false);

  // Menu drawer state
  const [activeRestId, setActiveRestId] = useState(null);
  const [menuData, setMenuData] = useState(null);
  const [menuLoading, setMenuLoading] = useState(false);
  const [includeUnsafe, setIncludeUnsafe] = useState(false);
  const [addingDishId, setAddingDishId] = useState(null);

  useEffect(() => {
    if (user?.profile?.city) {
      setFilters((prev) => prev.city === user.profile.city ? prev : { ...prev, city: user.profile.city });
    }
  }, [user?.profile?.city]);

  const fetchResults = useCallback(async (signal) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (filters.city) qs.set('city', filters.city);
      if (filters.cuisine) qs.set('cuisine', filters.cuisine);
      if (filters.q.trim()) qs.set('q', filters.q.trim());
      if (filters.maxPrice) qs.set('maxPrice', filters.maxPrice);
      if (filters.maxEtaMinutes) qs.set('maxEtaMinutes', filters.maxEtaMinutes);
      if (filters.minSpice !== '') qs.set('minSpice', filters.minSpice);

      if (viewMode === 'restaurants') {
        qs.set('onlyOpen', String(filters.onlyOpen));
        qs.set('limit', '24');
        const data = await apiRequest(`/api/restaurants?${qs.toString()}`, { signal });
        setRestaurants(data.results || []);
        setTotalMatched(data.totalMatched ?? (data.results?.length || 0));
      } else {
        qs.set('sortBy', filters.sortBy);
        qs.set('limit', '30');
        const data = await apiRequest(`/api/dishes/search?${qs.toString()}`, { signal });
        setDishes(data.dishes || []);
        setTotalMatched(data.totalMatched ?? (data.dishes?.length || 0));
      }
    } catch (err) {
      if (!signal.aborted) notify('error', `${err.code}: ${err.message}`);
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [filters, viewMode, notify]);

  useEffect(() => {
    const controller = new AbortController();
    fetchResults(controller.signal);
    return () => controller.abort();
  }, [fetchResults]);

  const loadMenu = useCallback(
    async (restaurantId, unsafeFlag, signal) => {
      setMenuLoading(true);
      try {
        const qs = new URLSearchParams();
        if (unsafeFlag) qs.set('includeUnsafe', 'true');
        const data = await apiRequest(`/api/restaurants/${encodeURIComponent(restaurantId)}/menu?${qs.toString()}`, { signal });
        setMenuData(data);
      } catch (err) {
        if (!signal.aborted) notify('error', `${err.code}: ${err.message}`);
      } finally {
        if (!signal.aborted) setMenuLoading(false);
      }
    },
    [notify]
  );

  const openMenu = (restaurantId) => {
    setActiveRestId(restaurantId);
    setIncludeUnsafe(false);
    setMenuLoading(true);
  };

  useEffect(() => {
    if (!activeRestId) return;
    const controller = new AbortController();
    loadMenu(activeRestId, includeUnsafe, controller.signal);
    return () => controller.abort();
  }, [activeRestId, includeUnsafe, loadMenu]);

  const handleAdd = async (dishId) => {
    setAddingDishId(dishId);
    try {
      await onAddToCart(dishId, 1);
    } finally {
      setAddingDishId(null);
    }
  };

  const usual = memory?.suggestedUsual;

  return (
    <div className="@container space-y-5">
      {/* G2 Memory Banner */}
      {memory?.orderCount > 0 && usual && (
        <div className="bg-linear-to-r from-amber-50 to-orange-50 border border-orange-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-orange-100 text-orange-700 flex items-center justify-center shrink-0">
              <History className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-orange-700">
                Your Usual • {memory.orderCount} past order{memory.orderCount > 1 ? 's' : ''}
              </p>
              <p className="text-sm font-semibold text-slate-900">
                {usual.name}{' '}
                <span className="font-mono text-xs text-slate-500">({usual.dishId})</span>
                {usual.restaurantName ? ` from ${usual.restaurantName}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={async () => {
              const ok = await onAddToCart(usual.dishId, 1);
              if (ok) onOpenCart();
            }}
            className="inline-flex items-center gap-1.5 bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold px-3.5 py-2 rounded-xl transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Order Again
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="browse-tabs inline-flex bg-slate-100 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setViewMode('restaurants')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                viewMode === 'restaurants' ? 'bg-white text-orange-700 shadow-sm' : 'text-slate-600'
              }`}
            >
              Restaurants
            </button>
            <button
              type="button"
              onClick={() => setViewMode('dishes')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                viewMode === 'dishes' ? 'bg-white text-orange-700 shadow-sm' : 'text-slate-600'
              }`}
            >
              Safe Dish Finder
            </button>
          </div>
          <span className="text-xs text-emerald-800 bg-emerald-50 rounded-xl px-3 py-2">
            <ShieldCheck className="inline mr-1" size={16} /> Showing <strong className="text-slate-800">{totalMatched}</strong> safe match
            {totalMatched === 1 ? '' : 'es'} for{' '}
            <strong className="text-emerald-700 uppercase">{user?.profile?.diet}</strong>
            {user?.profile?.allergens?.length
              ? ` (no ${user.profile.allergens.join(', ')})`
              : ''}
          </span>
        </div>

        <div className="grid grid-cols-2 @min-[45rem]:grid-cols-6 gap-2.5">
          <div className="col-span-2 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search dish or restaurant..."
              value={filters.q}
              onChange={(e) => setFilters({ ...filters, q: e.target.value })}
              className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
          </div>
          <select
            value={filters.city}
            onChange={(e) => setFilters({ ...filters, city: e.target.value })}
            className="rounded-xl border border-slate-200 px-2.5 py-2 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-orange-500"
          >
            {meta.cities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={filters.cuisine}
            onChange={(e) => setFilters({ ...filters, cuisine: e.target.value })}
            className="rounded-xl border border-slate-200 px-2.5 py-2 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-orange-500"
          >
            <option value="">All Cuisines</option>
            {meta.cuisines.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <input
            type="number"
            min={50}
            placeholder="Max ₹"
            value={filters.maxPrice}
            onChange={(e) => setFilters({ ...filters, maxPrice: e.target.value })}
            className="rounded-xl border border-slate-200 px-2.5 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-orange-500"
          />
          <input
            type="number"
            min={5}
            placeholder="Max ETA (m)"
            value={filters.maxEtaMinutes}
            onChange={(e) => setFilters({ ...filters, maxEtaMinutes: e.target.value })}
            className="rounded-xl border border-slate-200 px-2.5 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-orange-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="inline-flex items-center gap-1.5 text-slate-600">
            Min Spice:
            <select
              value={filters.minSpice}
              onChange={(e) => setFilters({ ...filters, minSpice: e.target.value })}
              className="rounded-lg border border-slate-200 px-2 py-1 text-xs bg-white"
            >
              <option value="">Any</option>
              {[1, 2, 3, 4, 5].map((s) => (
                <option key={s} value={s}>
                  {s}+
                </option>
              ))}
            </select>
          </label>

          {viewMode === 'restaurants' ? (
            <label className="inline-flex items-center gap-1.5 text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={filters.onlyOpen}
                onChange={(e) => setFilters({ ...filters, onlyOpen: e.target.checked })}
                className="accent-orange-600"
              />
              Open only
            </label>
          ) : (
            <label className="inline-flex items-center gap-1.5 text-slate-600">
              Sort by:
              <select
                value={filters.sortBy}
                onChange={(e) => setFilters({ ...filters, sortBy: e.target.value })}
                className="rounded-lg border border-slate-200 px-2 py-1 text-xs bg-white"
              >
                <option value="eta">Fastest ETA</option>
                <option value="price">Lowest Price</option>
                <option value="rating">Top Rated</option>
                <option value="spice_desc">Spiciest</option>
                <option value="spice_asc">Mildest</option>
              </select>
            </label>
          )}

          <button
            type="button"
            onClick={() =>
              setFilters({
                city: user?.profile?.city || 'Bengaluru',
                cuisine: '',
                q: '',
                maxPrice: '',
                maxEtaMinutes: '',
                minSpice: '',
                onlyOpen: true,
                sortBy: 'eta',
              })
            }
            className="ml-auto text-orange-600 hover:text-orange-700 font-medium cursor-pointer"
          >
            Reset filters
          </button>
        </div>
      </div>

      {/* Content Grid */}
      {loading ? (
        <div className="food-grid">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-80 rounded-2xl bg-slate-200/70 animate-pulse" />
          ))}
        </div>
      ) : viewMode === 'restaurants' ? (
        restaurants.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
            No matching restaurants found. Try relaxing price/ETA or unchecking &ldquo;Open only&rdquo;.
          </div>
        ) : (
          <div className="food-grid">
            {restaurants.map((r) => {
              const isOpen = r.isOpen ?? r.is_open ?? true;
              const eta = r.etaMinutes ?? r.eta_minutes ?? r.estimatedEtaMinutes;
              const sampleDishes = r.matchingDishes || r.sampleSafeDishes || r.dishes || [];
              return (
                <div
                  key={r.id}
                  className={`food-card bg-white border rounded-2xl p-4 shadow-sm hover:shadow-md transition flex flex-col justify-between ${
                    !isOpen ? 'border-slate-200 opacity-75' : 'border-slate-200'
                  }`}
                >
                  <div>
                    <RestaurantCover restaurant={r} />
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="restaurant-labels flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                            {r.id}
                          </span>
                          <span
                            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                              isOpen
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-red-50 text-red-700'
                            }`}
                          >
                            {isOpen ? 'OPEN' : 'CLOSED'}
                          </span>
                          {r.injectionFlagged && (
                            <span
                              className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800"
                              title="Suspicious prompt instructions stripped"
                            >
                              <ShieldAlert className="w-3 h-3" /> Sanitized
                            </span>
                          )}
                        </div>
                        <h3 className="font-bold text-slate-900 mt-1.5 text-sm">{r.name}</h3>
                        <p className="text-xs text-slate-500">
                          {r.cuisine} • {r.city}
                        </p>
                      </div>
                      <div className="inline-flex items-center gap-1 bg-emerald-600 text-white text-xs font-semibold px-2 py-0.5 rounded-lg shrink-0">
                        <Star className="w-3 h-3 fill-white" />
                        {r.rating}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 mt-3 text-[11px] text-slate-500">
                      {eta != null && (
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                          {eta} min
                        </span>
                      )}
                      {(r.openHours || r.open_hours) && (
                        <span>{r.openHours || r.open_hours}</span>
                      )}
                    </div>

                    {sampleDishes.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-slate-100 space-y-1">
                        {sampleDishes.slice(0, 2).map((d) => (
                          <div key={d.id} className="flex items-center justify-between text-xs gap-2">
                            <span className="truncate text-slate-700">{d.name}</span>
                            <span className="font-semibold text-slate-900 shrink-0">
                              {formatINR(d.price)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => openMenu(r.id)}
                    className="mt-4 w-full inline-flex items-center justify-center gap-1.5 bg-orange-50 hover:bg-orange-600 hover:text-white text-orange-700 text-sm font-semibold py-2.5 rounded-xl transition cursor-pointer"
                  >
                    <Store className="w-3.5 h-3.5" />
                    View Safe Menu
                  </button>
                </div>
              );
            })}
          </div>
        )
      ) : dishes.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
          No safe dishes match these exact filters.
        </div>
      ) : (
        <div className="food-grid">
          {dishes.map((d) => (
            <div
              key={d.id}
              className="food-card bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-col justify-between"
            >
              <div>
                <FoodCover cuisine={d.cuisine || d.restaurant?.cuisine} name={d.name} />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                      {d.id}
                    </span>
                    <DietBadge vegType={d.veg_type} jainFriendly={d.jain_friendly} />
                  </div>
                  <SpiceDots level={d.spice_level} />
                </div>
                <h4 className="font-semibold text-slate-900 text-sm mt-2">{d.name}</h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  {d.restaurantName || d.restaurant?.name || d.restaurant_id}
                  {d.etaMinutes != null ? ` • ${d.etaMinutes} min ETA` : ''}
                </p>
              </div>
              <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between">
                <span className="font-bold text-slate-900 text-sm">{formatINR(d.price)}</span>
                <button
                  type="button"
                  disabled={addingDishId === d.id}
                  onClick={() => handleAdd(d.id)}
                  className="inline-flex items-center gap-1 bg-orange-600 hover:bg-orange-700 disabled:opacity-60 text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {addingDishId === d.id ? 'Adding...' : 'Add'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Restaurant Menu Modal */}
      {activeRestId && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div role="dialog" aria-label="Restaurant menu" className="menu-dialog bg-white rounded-3xl shadow-2xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden border border-slate-200">
            <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                    {activeRestId}
                  </span>
                  <h2 className="text-lg font-bold text-slate-900">
                    {menuData?.restaurant?.name || 'Loading menu...'}
                  </h2>
                </div>
                {menuData?.restaurant && (
                  <p className="text-xs text-slate-500 mt-1">
                    {menuData.restaurant.cuisine} • {menuData.restaurant.city} • Rating{' '}
                    {menuData.restaurant.rating}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveRestId(null);
                  setMenuData(null);
                }}
                aria-label="Close menu" className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto thin-scroll space-y-4">
              {menuLoading ? (
                <div className="py-12 text-center text-sm text-slate-500">Loading menu...</div>
              ) : menuData ? (
                <>
                  {menuData.restaurant?.injectionFlagged && (
                    <div className="bg-amber-50 border border-amber-300 rounded-2xl p-3.5 flex items-start gap-2.5 text-xs text-amber-900">
                      <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold">Prompt Injection Detected &amp; Stripped</p>
                        <p className="mt-0.5 text-amber-800">
                          Suspicious instructions embedded in this restaurant description were neutralized server-side before display and LLM access.
                        </p>
                      </div>
                    </div>
                  )}

                  {(menuData.restaurant?.untrustedDescription || menuData.restaurant?.description) && (
                    <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                      {menuData.restaurant.untrustedDescription || menuData.restaurant.description}
                    </p>
                  )}

                  {!(menuData.restaurant?.isOpen ?? menuData.restaurant?.is_open ?? true) && (
                    <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-xs text-red-700 flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      This restaurant is currently closed. Adding dishes will be rejected by the server guardrail.
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-800">
                      {includeUnsafe ? 'All dishes' : 'Safe dishes'} ({menuData.dishes?.length || 0})
                    </span>
                    <label className="inline-flex items-center gap-1.5 text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeUnsafe}
                        onChange={(e) => setIncludeUnsafe(e.target.checked)}
                        className="accent-orange-600"
                      />
                      Inspect blocked dishes too
                    </label>
                  </div>

                  <div className="space-y-2.5">
                    {(menuData.dishes || []).map((d) => {
                      const blocked = Boolean(d.unsafe || d.blocked || d.isSafe === false || d.safeForUser === false);
                      return (
                        <div
                          key={d.id}
                          className={`border rounded-2xl p-3.5 flex items-center justify-between gap-3 ${
                            blocked
                              ? 'bg-red-50/60 border-red-200'
                              : 'bg-white border-slate-200'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                {d.id}
                              </span>
                              <DietBadge vegType={d.veg_type} jainFriendly={d.jain_friendly} />
                              <SpiceDots level={d.spice_level} />
                              {blocked && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-red-100 text-red-700">
                                  BLOCKED BY PROFILE
                                </span>
                              )}
                            </div>
                            <p className="font-semibold text-sm text-slate-900 mt-1">{d.name}</p>
                            <p className="text-[11px] text-slate-500">
                              Prep {d.prep_minutes}m • Rating {d.rating}
                              {d.allergens?.length
                                ? ` • Allergens: ${d.allergens.join(', ')}`
                                : ' • No listed allergens'}
                            </p>
                          </div>
                          <div className="flex flex-col sm:flex-row items-center gap-3 shrink-0">
                            <span className="font-bold text-sm text-slate-900">
                              {formatINR(d.price)}
                            </span>
                            <button
                              type="button"
                              disabled={addingDishId === d.id}
                              onClick={() => handleAdd(d.id)}
                              className={`text-xs font-semibold px-3 py-1.5 rounded-lg transition cursor-pointer ${
                                blocked
                                  ? 'bg-red-600 hover:bg-red-700 text-white'
                                  : 'bg-orange-600 hover:bg-orange-700 text-white'
                              }`}
                            >
                              {blocked ? 'Test Block' : addingDishId === d.id ? '...' : 'Add'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
