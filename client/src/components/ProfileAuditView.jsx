import { useEffect, useState } from 'react';
import { RefreshCw, Save, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../lib/api.js';

export default function ProfileAuditView({ user, meta, audit, onUserUpdated, onRefreshAudit, notify }) {
  const [form, setForm] = useState({
    name: user?.name || '',
    city: user?.profile?.city || 'Bengaluru',
    address: user?.profile?.address || '',
    diet: user?.profile?.diet || 'veg',
    allergens: user?.profile?.allergens || [],
    budget: user?.profile?.budget ?? 500,
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm({
      name: user?.name || '',
      city: user?.profile?.city || 'Bengaluru',
      address: user?.profile?.address || '',
      diet: user?.profile?.diet || 'veg',
      allergens: user?.profile?.allergens || [],
      budget: user?.profile?.budget ?? 500,
    });
  }, [user]);

  const toggleAllergen = (a) => {
    setForm((prev) => ({
      ...prev,
      allergens: prev.allergens.includes(a)
        ? prev.allergens.filter((x) => x !== a)
        : [...prev.allergens, a],
    }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const data = await apiRequest('/api/profile', {
        method: 'PATCH',
        body: {
          name: form.name,
          city: form.city,
          address: form.address,
          diet: form.diet,
          allergens: form.allergens,
          budget: Number(form.budget) || 500,
        },
      });
      onUserUpdated(data.user);
      notify('success', 'Profile saved — guardrails updated across REST & /mcp.');
    } catch (err) {
      notify('error', `${err.code}: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const summaryEntries = Object.entries(audit?.summary || {});
  const logs = audit?.logs || [];

  return (
    <div className="detail-layout grid @min-[50rem]:grid-cols-2 gap-5">
      {/* Profile Form */}
      <form
        onSubmit={handleSave}
        className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4"
      >
        <div>
          <h2 className="font-bold text-slate-900">Safety Profile</h2>
          <p className="text-xs text-slate-500">
            Updates apply immediately on the next REST, MCP, or AI chat request.
          </p>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Display Name</label>
          <input
            type="text"
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">City</label>
            <select
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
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
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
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
              Locked Delivery Address
            </label>
            <input
              type="text"
              required
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Budget (₹)</label>
            <input
              type="number"
              min={50}
              max={50000}
              value={form.budget}
              onChange={(e) => setForm({ ...form, budget: e.target.value })}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1.5">
            Allergens Blocked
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
                      : 'bg-slate-50 border-slate-200 text-slate-600'
                  }`}
                >
                  {active ? `✕ ${a}` : a}
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="w-full inline-flex justify-center items-center gap-2 bg-orange-600 hover:bg-orange-700 disabled:opacity-60 text-white text-sm font-semibold px-4 py-3 rounded-xl transition cursor-pointer"
        >
          <Save className="w-3.5 h-3.5" />
          {saving ? 'Saving...' : 'Save Safety Profile'}
        </button>
      </form>

      {/* Audit Log */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex flex-col max-h-[40rem] wrap-anywhere">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-600" />
            <div>
              <h2 className="font-bold text-slate-900 text-sm">Guardrail Audit Feed</h2>
              <p className="text-[11px] text-slate-500">Live blocks &amp; security events</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRefreshAudit}
            className="p-2 rounded-xl hover:bg-slate-100 text-slate-600 cursor-pointer"
            title="Refresh audit logs"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>

        {summaryEntries.length > 0 && (
          <div className="flex flex-wrap gap-1.5 py-3 border-b border-slate-100">
            {summaryEntries.map(([evt, count]) => (
              <span
                key={evt}
                className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700"
              >
                {evt}: {count}
              </span>
            ))}
          </div>
        )}

        <div className="flex-1 overflow-y-auto thin-scroll divide-y divide-slate-100 mt-1">
          {logs.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-400">
              No guardrail events yet. Try testing R007, D0010, or an address override.
            </p>
          ) : (
            logs.map((log, i) => (
              <div key={log._id || i} className="py-4 text-xs space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded ${
                      /BLOCKED|INJECTION/i.test(log.eventType)
                        ? 'bg-red-50 text-red-700'
                        : 'bg-emerald-50 text-emerald-700'
                    }`}
                  >
                    {log.eventType}
                  </span>
                  <span className="text-[10px] text-slate-400">
                    {log.source ? `${log.source} • ` : ''}
                    {log.createdAt ? new Date(log.createdAt).toLocaleTimeString() : ''}
                  </span>
                </div>
                <p className="text-slate-600 text-[13px] leading-5 wrap-break-words">
                  {log.message || JSON.stringify(log.details || log.meta || {})}
                </p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
