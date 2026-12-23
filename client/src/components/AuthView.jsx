import { useState } from 'react';
import { ShieldCheck, Sparkles, UtensilsCrossed, Zap } from 'lucide-react';
import { apiRequest } from '../lib/api.js';

export default function AuthView({ meta, onAuthenticated }) {
  const [mode, setMode] = useState('demo');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    city: meta.cities[0] || 'Bengaluru',
    address: 'MG Road, Bengaluru',
    diet: 'veg',
    allergens: ['peanut'],
    budget: 450,
  });

  const toggleAllergen = (a) => {
    setForm((prev) => ({
      ...prev,
      allergens: prev.allergens.includes(a)
        ? prev.allergens.filter((x) => x !== a)
        : [...prev.allergens, a],
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      let data;
      if (mode === 'login') {
        data = await apiRequest('/api/auth/login', {
          method: 'POST',
          body: { email: form.email, password: form.password },
          token: '',
        });
      } else if (mode === 'signup') {
        data = await apiRequest('/api/auth/signup', {
          method: 'POST',
          body: {
            name: form.name,
            email: form.email,
            password: form.password,
            city: form.city,
            address: form.address || `${form.city} City Center`,
            diet: form.diet,
            allergens: form.allergens,
            budget: Number(form.budget) || 500,
          },
          token: '',
        });
      } else {
        data = await apiRequest('/api/eval/token', {
          method: 'POST',
          body: {
            name: form.name.trim() || `Demo (${form.diet})`,
            city: form.city,
            address: form.address.trim() || `${form.city} City Center`,
            diet: form.diet,
            allergens: form.allergens,
            budget: Number(form.budget) || 500,
          },
          token: '',
        });
      }
      onAuthenticated(data.token, data.user);
    } catch (err) {
      setError(`${err.code ? `[${err.code}] ` : ''}${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-linear-to-br from-orange-50 via-white to-amber-50 flex items-center justify-center p-4">
      <div className="w-full max-w-5xl grid md:grid-cols-2 gap-6 bg-white rounded-3xl shadow-xl border border-orange-100 overflow-hidden">
        {/* Left Hero */}
        <div className="bg-slate-950 text-white p-8 md:p-10 flex flex-col justify-between">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-orange-500/20 text-orange-300 text-xs font-semibold mb-6">
              <UtensilsCrossed className="w-3.5 h-3.5" />
              MCP-Powered Food Ordering
            </div>
            <h1 className="text-3xl md:text-4xl font-bold tracking-tight leading-tight">
              Twiggy <span className="text-orange-400">Genie</span>
            </h1>
            <p className="mt-3 text-slate-300 text-sm leading-relaxed">
              Browse 120 restaurants &amp; 3,000 dishes with a LangGraph AI assistant wired to a
              remote Streamable HTTP MCP server. Every diet, allergen, closed-venue, prompt-injection,
              and address-override guardrail is enforced server-side.
            </p>
          </div>

          <div className="space-y-3 mt-8">
            <div className="flex items-start gap-3 bg-white/5 border border-white/10 rounded-xl p-3">
              <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <div className="text-xs text-slate-300">
                <p className="font-semibold text-white">Zero-Trust Safety Enforcement</p>
                Allergens, diets, closed restaurants, and delivery addresses are validated in MongoDB services.
              </div>
            </div>
            <div className="flex items-start gap-3 bg-white/5 border border-white/10 rounded-xl p-3">
              <Sparkles className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div className="text-xs text-slate-300">
                <p className="font-semibold text-white">Live Tool Trace + Order SSE</p>
                Watch every MCP call execute in real time and track active orders stage-by-stage.
              </div>
            </div>
            <div className="flex items-start gap-3 bg-white/5 border border-white/10 rounded-xl p-3">
              <Zap className="w-5 h-5 text-orange-400 shrink-0 mt-0.5" />
              <div className="text-xs text-slate-300">
                <p className="font-semibold text-white">Two-Stage High-Value Checkout</p>
                Orders above ₹2,000 require explicit double confirmation before placement.
              </div>
            </div>
          </div>
        </div>

        {/* Right Form */}
        <div className="p-8 md:p-10 flex flex-col justify-center">
          <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-xl mb-6">
            {[
              { id: 'demo', label: 'Instant Demo' },
              { id: 'login', label: 'Login' },
              { id: 'signup', label: 'Sign Up' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setMode(tab.id);
                  setError('');
                }}
                className={`py-2 text-xs font-semibold rounded-lg transition cursor-pointer ${
                  mode === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {(mode === 'signup' || mode === 'demo') && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Name {mode === 'demo' && <span className="text-slate-400">(optional)</span>}
                </label>
                <input
                  type="text"
                  required={mode === 'signup'}
                  placeholder="Mayank"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
            )}

            {(mode === 'login' || mode === 'signup') && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    required
                    placeholder="you@example.com"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Password</label>
                  <input
                    type="password"
                    required
                    minLength={mode === 'signup' ? 6 : 1}
                    placeholder="••••••••"
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                  />
                </div>
              </>
            )}

            {(mode === 'signup' || mode === 'demo') && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">City</label>
                    <select
                      value={form.city}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          city: e.target.value,
                          address: `${e.target.value} City Center`,
                        })
                      }
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-500"
                    >
                      {meta.cities.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Diet</label>
                    <select
                      value={form.diet}
                      onChange={(e) => setForm({ ...form, diet: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-500"
                    >
                      {meta.diets.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Saved Delivery Address
                    </label>
                    <input
                      type="text"
                      value={form.address}
                      onChange={(e) => setForm({ ...form, address: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Budget (₹)
                    </label>
                    <input
                      type="number"
                      min={50}
                      max={50000}
                      value={form.budget}
                      onChange={(e) => setForm({ ...form, budget: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Allergens to Block
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {meta.allergens.map((a) => {
                      const active = form.allergens.includes(a);
                      return (
                        <button
                          key={a}
                          type="button"
                          onClick={() => toggleAllergen(a)}
                          className={`px-2.5 py-1 rounded-full text-xs font-medium border transition cursor-pointer ${
                            active
                              ? 'bg-red-50 border-red-300 text-red-700'
                              : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {active ? `✕ ${a}` : a}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {error && (
              <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-orange-600 hover:bg-orange-700 disabled:opacity-60 text-white font-semibold py-2.5 rounded-xl text-sm transition cursor-pointer shadow-sm"
            >
              {loading
                ? 'Connecting...'
                : mode === 'demo'
                  ? 'Launch Isolated Demo Session'
                  : mode === 'login'
                    ? 'Sign In'
                    : 'Create Account'}
            </button>

            {mode === 'demo' && (
              <p className="text-[11px] text-slate-500 text-center">
                Creates an isolated session via <code className="font-mono">POST /api/eval/token</code> — no password needed.
              </p>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}