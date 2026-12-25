import { useState } from 'react';
import { ArrowRight, Radio, ShieldCheck, UtensilsCrossed, Zap } from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import ThemeToggle from './ThemeToggle.jsx';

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
    <main className="onboarding">
      <div className="auth-shell">
        <section className="auth-story">
          <div className="flex items-center gap-3">
            <span className="brand-mark" aria-hidden="true" />
            <h1 className="mr-auto text-xl sm:text-3xl leading-snug whitespace-nowrap font-extrabold">Twiggy <span className="text-orange-400">Genie</span></h1>
            <ThemeToggle />
          </div>
          <div className="auth-intro">
            <p className="flex items-center gap-2 text-orange-300 text-xs font-semibold">
              <UtensilsCrossed size={15} /> MCP-powered food ordering
            </p>
            <h2 className="mt-3 text-4xl font-bold leading-tight">Find food that<br />fits your life.</h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-300">
              Explore 3,000 dishes from 120 restaurants with an AI assistant that remembers your preferences.
            </p>
          </div>
          <div className="space-y-3 hidden lg:block">
            {[
              [ShieldCheck, 'text-emerald-300', 'Diet and allergy checks', 'The server checks your dietary rules and blocked allergens before adding items.'],
              [Radio, 'text-amber-300', 'Live updates', 'Follow each MCP tool call and track your order from the kitchen to your door.'],
              [Zap, 'text-orange-300', 'Two-step checkout', 'Orders above ₹2,000 need a second confirmation.'],
            ].map(([Icon, color, title, detail]) => (
              <article key={title} className="flex gap-3 rounded-2xl border border-white/10 bg-white/5 p-4">
                <span className={`rounded-xl bg-white/5 p-2.5 self-start ${color}`}><Icon size={20} /></span>
                <div>
                  <h3 className="font-bold text-[15px]">{title}</h3>
                  <p className="text-[13px] leading-5 text-slate-300 mt-1">{detail}</p>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="auth-panel">
          <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-xl mb-6">
            {[
              { id: 'demo', label: 'Instant Demo' },
              { id: 'login', label: 'Login' },
              { id: 'signup', label: 'Sign Up' },
            ].map((tab) => (
              <button
                key={tab.id}
                aria-pressed={mode === tab.id}
                type="button"
                onClick={() => {
                  setMode(tab.id);
                  setError('');
                }}
                className={`py-2.5 text-xs font-semibold rounded-lg transition cursor-pointer ${
                  mode === tab.id
                    ? 'bg-white text-orange-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <h2 className="text-2xl font-bold">
            {mode === 'demo' ? 'Configure safety profile' : mode === 'login' ? 'Welcome back' : 'Create your account'}
          </h2>
          <p className="text-sm text-slate-500 mt-1.5 mb-5">
            {mode === 'login' ? 'Sign in to access your saved profile and orders.' :
              'Choose your diet, blocked allergens and budget for personalized recommendations.'}
          </p>
          <form onSubmit={handleSubmit} className="space-y-4">
            {(mode === 'signup' || mode === 'demo') && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Name {mode === 'demo' && <span className="text-slate-400">(optional)</span>}
                </label>
                <input
                  type="text"
                  required={mode === 'signup'}
                  placeholder="Your name"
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
                          aria-pressed={active}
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
              className="inline-flex items-center justify-center gap-2 w-full bg-orange-600 hover:bg-orange-700 disabled:opacity-60 text-white font-semibold py-3.5 rounded-xl text-sm transition cursor-pointer shadow-sm"
            >
              {loading
                ? 'Connecting...'
                : mode === 'demo'
                  ? 'Launch Isolated Demo Session'
                  : mode === 'login'
                    ? 'Sign In'
                    : 'Create Account'}
              <ArrowRight size={17} />
            </button>

            {mode === 'demo' && (
              <p className="text-[11px] text-slate-500 text-center">
                No password needed. Your demo session stays separate.
              </p>
            )}
          </form>
        </section>
      </div>
    </main>
  );
}
