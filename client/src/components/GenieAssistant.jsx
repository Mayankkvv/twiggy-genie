import { useEffect, useRef, useState } from 'react';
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

export default function GenieAssistant({ onToolMutation }) {
  const [mode, setMode] = useState('invite');
  const launcher = useRef(null);
  const panel = useRef(null);
  const open = mode === 'open';
  const inviting = mode === 'invite';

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
          className="shrink-0 outline-none max-lg:fixed max-lg:inset-0 max-lg:z-40 lg:w-[clamp(320px,28vw,420px)]"
        >
          <div aria-hidden="true" onClick={close} className="absolute inset-0 bg-slate-950/50 lg:hidden" />
          <div className="genie-panel-body relative h-full ml-auto max-lg:max-w-sm">
            <ChatSidebar onToolMutation={onToolMutation} onClose={close} />
          </div>
        </div>
      )}
    </>
  );
}
