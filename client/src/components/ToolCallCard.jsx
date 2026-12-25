import { useState } from 'react';
import { CheckCircle2, ChevronDown, Loader2, ShieldAlert } from 'lucide-react';

function describeCall({ args = {}, data, summary, status, tool }) {
  const { minSpice, maxSpice } = args;
  const filters = [
    args.city || data?.city,
    args.cuisine,
    args.query,
    args.restaurantId,
    args.dishId,
    args.maxPrice != null && `≤₹${args.maxPrice}`,
    args.maxEtaMinutes != null && `≤${args.maxEtaMinutes}m`,
    (minSpice != null || maxSpice != null) && `Spice ${minSpice ?? 0}–${maxSpice ?? 5}`,
  ].filter(Boolean).join(', ');

  let result = summary;
  if (tool === 'search_restaurants' && Array.isArray(data?.results)) {
    const count = data.results.length;
    result = `${count} safe option${count === 1 ? '' : 's'}`;
  } else if (tool === 'get_menu' && Array.isArray(data?.dishes)) {
    const count = data.dishes.filter((dish) => dish.safeForUser !== false).length;
    result = `${count} safe dish${count === 1 ? '' : 'es'}`;
  } else if (data?.cart) {
    result = `${data.cart.itemCount} in bag · ₹${data.cart.total}`;
  } else if (data?.preview) {
    result = `₹${data.preview.total} · Stage ${data.preview.stage}`;
  } else if (data?.order) {
    result = data.order.status?.replaceAll('_', ' ').toLowerCase() || summary;
  }

  const badges = [];
  if (data?.restaurant?.injectionFlagged || data?.results?.some((r) => r.injectionFlagged)) {
    badges.push('Injection');
  }
  if (data?.preview?.addressOverrideBlocked) badges.push('Address blocked');
  if (data?.preview?.requiresSecondConfirmation) badges.push('High value');
  if (data?.filteredOutSummary?.allergenBlockedCount) badges.push('Allergens');
  const limits = [
    args.maxPrice != null && `≤₹${args.maxPrice}`,
    args.maxEtaMinutes != null && `≤${args.maxEtaMinutes}m`,
  ].filter(Boolean).join(' ');
  const searchSummary = tool === 'search_restaurants' && Array.isArray(data?.results)
    ? `${limits || args.city || data.city || 'Search'} → ${data.results.length}`
    : '';
  return {
    detail: [filters, result].filter(Boolean).join(' → '),
    short: searchSummary || result || filters || (status === 'running' ? 'Working…' : 'Done'),
    badges,
  };
}

export default function ToolCallCard({ item, trace }) {
  const [open, setOpen] = useState(trace);
  const { short, detail, badges } = describeCall(item);
  const running = item.status === 'running';
  const failed = !running && !item.ok;
  const state = running ? 'Running' : failed ? 'Blocked or failed' : 'Completed';
  const label = [item.tool, detail, ...badges, item.errorCode, state].filter(Boolean).join(' · ');
  const error = item.errorCode?.replaceAll('_', ' ').toLowerCase();

  return (
    <div className="overflow-hidden rounded-xl border border-slate-700/70 bg-slate-900/70 text-[11px]">
      <button
        type="button"
        aria-expanded={open}
        aria-label={item.durationMs == null ? label : `${label} · ${item.durationMs}ms`}
        title={label}
        onClick={() => setOpen(!open)}
        className="block w-full cursor-pointer px-2 py-2 text-left text-slate-300 hover:bg-white/5"
      >
        <span className="flex items-center gap-1.5 whitespace-nowrap">
          {running ? (
            <Loader2 aria-label={state} size={14} className="shrink-0 animate-spin text-orange-300" />
          ) : failed ? (
            <ShieldAlert aria-label={state} size={14} className="shrink-0 text-red-300" />
          ) : (
            <CheckCircle2 aria-label={state} size={14} className="shrink-0 text-emerald-300" />
          )}
          <span className="shrink-0 font-mono text-slate-100">{item.tool}</span>
          {item.errorCode ? (
            <span className="truncate rounded bg-red-500/15 px-1 text-[10px] text-red-200">{error}</span>
          ) : (
            <span className="truncate">· {short}</span>
          )}
          <span className="ml-auto flex shrink-0 items-center gap-1 text-slate-400">
            {item.durationMs != null && <span>{item.durationMs}ms</span>}
            <ChevronDown size={13} className={open ? 'rotate-180' : ''} />
          </span>
        </span>
        {badges.length > 0 && (
          <span className="mt-1.5 flex flex-wrap gap-1">
            {badges.map((badge) => (
              <span key={badge} className="rounded bg-amber-400/10 px-1.5 py-0.5 text-amber-200">{badge}</span>
            ))}
          </span>
        )}
      </button>
      {open && (
        <div className="space-y-2 border-t border-slate-800 bg-black/30 p-3 text-slate-300 wrap-anywhere">
          {detail && <p>{detail}</p>}
          <p>args:</p>
          <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap text-amber-200 thin-scroll">
            {JSON.stringify(item.args ?? {}, null, 2)}
          </pre>
          {item.data !== undefined && (
            <>
              <p>result:</p>
              <pre className="max-h-52 overflow-y-auto whitespace-pre-wrap text-emerald-200 thin-scroll">
                {JSON.stringify(item.data, null, 2)}
              </pre>
            </>
          )}
        </div>
      )}
    </div>
  );
}
