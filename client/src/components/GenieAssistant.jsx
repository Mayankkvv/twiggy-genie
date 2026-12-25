import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUpRight, X } from 'lucide-react';
import ChatSidebar from './ChatSidebar.jsx';

function GenieFace() {
  return (
    <svg aria-hidden="true" viewBox="0 0 56 56" className="size-14">
      <path d="M28 18V11" stroke="white" strokeWidth="3" />
      <path d="M28 3Q29 9 35 10Q29 11 28 17Q27 11 21 10Q27 9 28 3" fill="#ffedb4" />
      <rect x="7" y="24" width="42" height="13" rx="6" fill="#ffdbc0" />
      <rect x="10" y="16" width="36" height="29" rx="13" fill="white" />
      <rect x="14" y="20" width="28" height="21" rx="10" fill="#192238" />
      <g className="genie-eyes" fill="white">
        <rect x="20" y="25" width="4" height="7" rx="2" />
        <rect x="32" y="25" width="4" height="7" rx="2" />
      </g>
      <path d="M25 35Q28 38 31 35" fill="none" stroke="#ffb879" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function useChatSize(panel, open) {
  const [sizes, setSizes] = useState({});
  const [bounds, setBounds] = useState(null);
  const drag = useRef(null);

  useLayoutEffect(() => {
    if (!open) return;
    const container = panel.current.parentElement;
    const observer = new ResizeObserver(([entry]) => setBounds(entry.contentRect));
    observer.observe(container);
    return () => observer.disconnect();
  }, [open, panel]);

  const stacked = window.matchMedia('(width < 48rem)').matches;
  const axis = stacked ? 'height' : 'width';
  const extent = bounds?.[axis] ?? 0;
  const max = Math.max(0, extent - (stacked ? Math.min(140, extent * 0.24) : 340));
  const min = Math.min(max, stacked ? Math.min(290, extent * 0.52) : 332);
  const initial = stacked ? extent * 0.62 : Math.min(432, extent * 0.28 + 12);
  const clamp = (value) => Math.round(Math.max(min, Math.min(max, value)));
  const size = clamp(sizes[axis] ?? initial);
  const resize = (value) => setSizes((prev) => ({ ...prev, [axis]: clamp(value) }));
  const reset = () => setSizes((prev) => ({ ...prev, [axis]: undefined }));
  const position = (event) => stacked ? event.clientY : event.clientX;

  function onKeyDown(event) {
    const step = event.shiftKey ? 64 : 16;
    switch (event.key) {
      case stacked ? 'ArrowUp' : 'ArrowLeft': resize(size + step); break;
      case stacked ? 'ArrowDown' : 'ArrowRight': resize(size - step); break;
      case 'Home': resize(min); break;
      case 'End': resize(max); break;
      case 'Enter': reset(); break;
      default: return;
    }
    event.preventDefault();
  }

  const divider = (
    <div
      className="genie-divider"
      role="separator"
      tabIndex={0}
      aria-label="Resize chat and food menu"
      aria-controls="genie-panel food-workspace"
      aria-orientation={stacked ? 'horizontal' : 'vertical'}
      aria-valuemin={Math.round(min)}
      aria-valuemax={Math.round(max)}
      aria-valuenow={size}
      aria-valuetext={`Chat ${axis} ${size} pixels`}
      title="Drag or use arrow keys to resize. Double-click or press Enter to reset."
      onKeyDown={onKeyDown}
      onDoubleClick={reset}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { axis, start: position(event), size };
      }}
      onPointerMove={(event) => {
        if (drag.current?.axis !== axis || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        resize(drag.current.size + drag.current.start - position(event));
      }}
      onLostPointerCapture={() => { drag.current = null; }}
    />
  );
  return { size: bounds ? size : '40%', divider };
}

export default function GenieAssistant({ onToolMutation }) {
  const [mode, setMode] = useState('invite');
  const launcher = useRef(null);
  const panel = useRef(null);
  const open = mode === 'open';
  const inviting = mode === 'invite';
  const { size, divider } = useChatSize(panel, open);

  useEffect(() => {
    if (open) {
      panel.current.focus({ preventScroll: true });
    } else if (mode !== 'invite') {
      launcher.current.focus({ preventScroll: true });
    }
  }, [mode, open]);

  function close() {
    setMode('minimized');
  }

  return (
    <>
      {!open && (
        <div className="genie-launcher fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-30">
          <button
            ref={launcher}
            type="button"
            aria-label="Open Twiggy Genie chat"
            onClick={() => setMode('open')}
            className="group flex items-center gap-3 rounded-full text-left cursor-pointer"
          >
            {inviting && (
              <span className="genie-invite rounded-2xl border border-orange-100 bg-white py-3 pl-4 pr-9">
                <span className="block text-sm font-bold text-slate-900">Hi, I’m Genie!</span>
                <span className="block text-xs text-slate-600">What are you craving?</span>
                <span className="mt-1 flex items-center gap-1 text-xs font-semibold text-orange-700">
                  Let’s chat <ArrowUpRight size={14} />
                </span>
              </span>
            )}
            <span className="genie-face shrink-0 rounded-full border-2 border-white transition-transform group-hover:scale-105">
              <GenieFace />
            </span>
          </button>
          {inviting && (
            <button
              type="button"
              aria-label="Dismiss Genie invitation"
              onClick={() => setMode('dismissed')}
              className="absolute top-1 right-[76px] rounded-full p-2 text-slate-500 hover:bg-orange-50 cursor-pointer"
            >
              <X size={15} />
            </button>
          )}
        </div>
      )}

      {/* Keep one conversation mounted after the first click, including across resizes. */}
      {(open || mode === 'minimized') && (
        <div
          id="genie-panel"
          ref={panel}
          hidden={!open}
          tabIndex={-1}
          aria-label="Twiggy Genie chat"
          role="region"
          onKeyDown={(event) => {
            if (event.key === 'Escape') close();
          }}
          style={{ flexBasis: size }}
          className="relative shrink-0 min-w-0 min-h-0 outline-none pl-3 max-md:pl-0 max-md:pt-5"
        >
          {divider}
          <div className="genie-panel-body relative h-full">
            <ChatSidebar onToolMutation={onToolMutation} onClose={close} />
          </div>
        </div>
      )}
    </>
  );
}
