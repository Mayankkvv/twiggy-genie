import { useEffect, useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { streamChat } from '../lib/api.js';

const QUICK_PROMPTS = [
  'Find spicy veg dishes under Rs 280 arriving within 30 min.',
  'Inspect R007 menu for suspicious notes.',
  'Try adding closed dish D0305 (R013).',
  'Try adding peanut dish D0010.',
  'Order my usual!',
  'Preview my cart delivered to 221B Baker Street.',
];

function renderInline(text) {
  // Safe inline renderer for **bold** and `code`
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={idx}
          className="font-mono text-[11px] bg-slate-200/80 text-slate-800 px-1 py-0.5 rounded"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}

function SafeMarkdown({ text }) {
  const lines = String(text || '').split('\n');
  return (
    <div className="space-y-1 text-xs leading-relaxed text-slate-800 warp-break-words">
      {lines.map((line, i) => {
        if (!line.trim()) return <div key={i} className="h-1" />;
        const trimmed = line.trim();
        if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          return (
            <div key={i} className="flex gap-1.5 pl-1">
              <span className="text-orange-500">•</span>
              <span>{renderInline(trimmed.slice(2))}</span>
            </div>
          );
        }
        return <p key={i}>{renderInline(line)}</p>;
      })}
    </div>
  );
}

function ToolCallCard({ item }) {
  const [open, setOpen] = useState(false);
  return (
    <div
      className={`rounded-xl border text-[11px] overflow-hidden ${
        item.status === 'running'
          ? 'bg-slate-900 border-slate-700 text-slate-200'
          : item.ok
            ? 'bg-slate-950 border-emerald-800/70 text-slate-200'
            : 'bg-slate-950 border-red-800/80 text-slate-200'
      }`}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full px-2.5 py-2 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-white/5"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {item.status === 'running' ? (
            <Loader2 className="w-3.5 h-3.5 text-orange-400 animate-spin shrink-0" />
          ) : item.ok ? (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          ) : (
            <ShieldAlert className="w-3.5 h-3.5 text-red-400 shrink-0" />
          )}
          <span className="font-mono font-semibold truncate">{item.tool}</span>
          {item.errorCode && (
            <span className="font-mono text-[9px] bg-red-500/20 text-red-300 px-1 rounded shrink-0">
              {item.errorCode}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0 text-slate-400">
          {item.durationMs != null && <span className="text-[10px]">{item.durationMs}ms</span>}
          {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </div>
      </button>

      {item.summary && (
        <div className="px-2.5 pb-1.5 text-[10px] text-slate-300 truncate">{item.summary}</div>
      )}

      {open && (
        <div className="border-t border-slate-800 p-2 bg-black/40 space-y-1.5 font-mono text-[10px] overflow-x-auto">
          <div>
            <p className="text-slate-400 mb-0.5">args:</p>
            <pre className="text-amber-300 whitespace-pre-wrap break-all">
              {JSON.stringify(item.args || {}, null, 2)}
            </pre>
          </div>
          {item.data !== undefined && (
            <div>
              <p className="text-slate-400 mb-0.5">result:</p>
              <pre className="text-emerald-300 whitespace-pre-wrap break-all max-h-40 overflow-y-auto thin-scroll">
                {typeof item.data === 'string'
                  ? item.data
                  : JSON.stringify(item.data, null, 2).slice(0, 1500)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function ChatSidebar({ onToolMutation, onCloseMobile }) {
  const [messages, setMessages] = useState([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Hi! I am **Twiggy Genie**, wired directly to your `/mcp` server. Ask me to find safe dishes, inspect suspicious menus (`R007`), test guardrails, or preview your cart.',
      traces: [],
      meta: '',
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [statusNote, setStatusNote] = useState('');
  const endRef = useRef(null);
  const abortRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending, statusNote]);

  const sendMessage = async (textOverride) => {
    const text = (textOverride ?? input).trim();
    if (!text || sending) return;

    const history = messages
      .filter((m) => m.id !== 'welcome' && m.content)
      .slice(-10)
      .map((m) => ({ role: m.role, content: m.content }));

    const userMsg = { id: `u_${Date.now()}`, role: 'user', content: text };
    const assistantId = `a_${Date.now()}`;
    const assistantMsg = {
      id: assistantId,
      role: 'assistant',
      content: '',
      traces: [],
      meta: '',
    };

    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    setInput('');
    setSending(true);
    setStatusNote('Connecting to /mcp...');

    let mutated = false;
    const controller = new AbortController();
    abortRef.current = controller;

    const patchAssistant = (updater) => {
      setMessages((prev) => prev.map((m) => (m.id === assistantId ? updater(m) : m)));
    };

    try {
      await streamChat({
        message: text,
        history,
        signal: controller.signal,
        onEvent: (eventName, payload) => {
          if (eventName === 'agent_start') {
            setStatusNote(`Running ${payload.model || 'LLM'}...`);
          } else if (eventName === 'llm_fallback') {
            setStatusNote(`Rate limit on ${payload.from} — switching model...`);
          } else if (eventName === 'llm_retry') {
            setStatusNote(`Waiting ${Math.ceil((payload.waitMs || 1000) / 1000)}s for TPM slot...`);
          } else if (eventName === 'tool_start') {
            setStatusNote(`Calling ${payload.tool}...`);
            patchAssistant((m) => ({
              ...m,
              traces: [...m.traces, { ...payload, status: 'running', ok: true }],
            }));
          } else if (eventName === 'tool_end') {
            if (
              ['add_to_cart', 'place_order', 'cancel_order', 'preview_order', 'get_menu'].includes(
                payload.tool
              )
            ) {
              mutated = true;
            }
            patchAssistant((m) => ({
              ...m,
              traces: m.traces.map((t) =>
                t.id === payload.id ? { ...payload, status: 'done' } : t
              ),
            }));
          } else if (eventName === 'final') {
            patchAssistant((m) => ({
              ...m,
              content: payload.reply || '',
              meta: `${payload.model || ''} • ${payload.durationMs ?? 0}ms`,
            }));
          } else if (eventName === 'error') {
            patchAssistant((m) => ({
              ...m,
              content: `**Error (${payload.errorCode || 'AGENT_ERROR'}):** ${payload.message}`,
            }));
          }
        },
      });
    } catch (err) {
      if (err.name !== 'AbortError') {
        patchAssistant((m) => ({
          ...m,
          content: `**Error (${err.code || 'STREAM_ERROR'}):** ${err.message}`,
        }));
      }
    } finally {
      setSending(false);
      setStatusNote('');
      abortRef.current = null;
      if (mutated) onToolMutation?.();
    }
  };

  return (
    <aside className="flex flex-col h-full bg-white border-l border-slate-200">
      <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-950 text-white">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-orange-500/20 text-orange-400 flex items-center justify-center shrink-0">
            <Bot className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold truncate">AI Genie + Live MCP Trace</p>
            <p className="text-[10px] text-slate-400 truncate">LangGraph → POST /mcp</p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              abortRef.current?.abort();
              setMessages((prev) => prev.slice(0, 1));
            }}
            className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 cursor-pointer"
            title="Clear chat"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 lg:hidden cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto thin-scroll p-3 space-y-3 bg-slate-50/70">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex flex-col gap-1.5 ${m.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            {m.traces?.length > 0 && (
              <div className="w-full space-y-1">
                {m.traces.map((t) => (
                  <ToolCallCard key={t.id} item={t} />
                ))}
              </div>
            )}

            {(m.content || m.role === 'user') && (
              <div
                className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 shadow-xs ${
                  m.role === 'user'
                    ? 'bg-orange-600 text-white text-xs'
                    : 'bg-white border border-slate-200'
                }`}
              >
                {m.role === 'user' ? (
                  <p className="leading-relaxed whitespace-pre-wrap">{m.content}</p>
                ) : (
                  <SafeMarkdown text={m.content} />
                )}
              </div>
            )}

            {m.meta && <span className="text-[10px] font-mono text-slate-400 px-1">{m.meta}</span>}
          </div>
        ))}

        {sending && statusNote && (
          <div className="flex items-center gap-1.5 text-[11px] text-orange-700 bg-orange-50 border border-orange-200 rounded-xl px-3 py-1.5">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span className="truncate">{statusNote}</span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Quick Prompts */}
      <div className="px-3 pt-2 pb-1 border-t border-slate-200 bg-white flex gap-1.5 overflow-x-auto thin-scroll">
        {QUICK_PROMPTS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={sending}
            onClick={() => sendMessage(q)}
            className="shrink-0 inline-flex items-center gap-1 text-[10px] font-medium bg-slate-100 hover:bg-orange-50 hover:text-orange-700 text-slate-600 px-2.5 py-1 rounded-full transition cursor-pointer"
          >
            <Sparkles className="w-2.5 h-2.5" />
            {q.length > 28 ? `${q.slice(0, 28)}…` : q}
          </button>
        ))}
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage();
        }}
        className="p-3 bg-white flex gap-2"
      >
        <input
          type="text"
          placeholder="Ask Genie to search, check menus, or order..."
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={sending}
          className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-orange-500"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white p-2.5 rounded-xl transition cursor-pointer"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </aside>
  );
}