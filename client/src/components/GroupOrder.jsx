import { useEffect, useState } from 'react';
import { Users } from 'lucide-react';
import { apiRequest, formatINR } from '../lib/api.js';

const action = 'text-xs font-bold text-orange-700 hover:underline cursor-pointer disabled:opacity-50';

export function ShareCart({ active, refresh, notify, resetPreview }) {
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  async function changeSharing(start) {
    setBusy(true);
    try {
      const result = await apiRequest('/api/groups', { method:start ? 'POST' : 'DELETE' });
      resetPreview();
      setLink(start ? location.origin + location.pathname + '#group=' + result.key : '');
      await refresh();
    } catch (error) {
      notify('error', error.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="rounded-xl bg-orange-50 p-3 text-xs space-y-2 text-slate-700">
      <div className="flex items-center gap-2">
        <Users size={15} className="text-orange-600" />
        <strong className="flex-1">Group order</strong>
        <button type="button" className={action} disabled={busy} onClick={() => changeSharing(!active)}>
          {active ? 'Stop sharing' : 'Invite friends'}
        </button>
      </div>
      {active && <>
        <p>Signed-in friends in your city can add dishes until you preview or the link expires in 30 minutes. Only you can check out.</p>
        {link ? <div className="flex gap-2">
          <input aria-label="Group link" className="bg-white px-2 py-1.5 min-w-0 flex-1 rounded-lg" readOnly value={link} onFocus={e => e.target.select()} />
          <button type="button" className={action} onClick={async () => {
            try { await navigator.clipboard.writeText(link); notify('success','Link copied'); }
            catch { notify('error','Select the link and copy it manually.'); }
          }}>Copy link</button>
        </div> : <button type="button" className={action} disabled={busy} onClick={() => changeSharing(true)}>Replace invite link</button>}
      </>}
    </section>
  );
}

export function GuestMenu({ invite, leave, notify }) {
  const [menu, setMenu] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    apiRequest('/api/groups/menu', { method:'POST', body:{ key:invite }, signal:controller.signal })
      .then(setMenu).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [invite]);
  async function add(dish) {
    setBusy(true);
    try {
      await apiRequest('/api/groups/items', { method:'POST', body:{ key:invite, dishId:dish.id } });
      notify('success', dish.name + ' added to the group order.');
    } catch (e) { notify('error', e.message); }
    finally { setBusy(false); }
  }
  return (
    <section className="bg-white rounded-2xl p-5 mb-5 border border-orange-200 text-slate-900">
      <div className="flex justify-between gap-2">
        <h2 className="font-bold">Group order · {menu?.restaurantName || 'Invitation'}</h2>
        <button className={action} onClick={leave}>Leave group</button>
      </div>
      <p className="text-xs text-slate-500 my-2">{error || (menu ? 'These dishes match both profiles. The host reviews and pays.' : 'Checking invite…')}</p>
      {menu?.dishes.length === 0 && <p>No dishes match both profiles.</p>}
      <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
        {menu?.dishes.map(d => <div key={d.id} className="flex gap-3 justify-between items-center py-3 text-sm">
          <span>{d.name} · {formatINR(d.price)}</span>
          <button className={action + ' shrink-0'} disabled={busy} onClick={() => add(d)}>Add to group</button>
        </div>)}
      </div>
    </section>
  );
}
