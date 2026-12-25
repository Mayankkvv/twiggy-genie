import VoiceInput from './VoiceInput.jsx';
import ChatOrder from './ChatOrder.jsx';
import ChatActions from './ChatActions.jsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2, Loader2, Send, Sparkles, Trash2, X } from 'lucide-react';
import { streamChat } from '../lib/api.js';
import ToolCallCard from './ToolCallCard.jsx';

function newConversationId() {
  return crypto.getRandomValues(new Uint32Array(4)).join('-');
}

const THINKING = 'Finding the best options for you...';
const TOOL_STATUS = {
  search_restaurants: 'Checking open restaurants & dietary rules...',
  get_menu: 'Scanning menu for allergens...',
  add_to_cart: 'Updating your bag...',
  update_cart_item: 'Updating the quantity...',
  remove_from_cart: 'Removing the dish...',
  replace_cart_item: 'Checking your replacement...',
  clear_cart: 'Clearing your bag...',
  view_cart: 'Checking your bag...',
  preview_order: 'Preparing safe order preview...',
  place_order: 'Confirming your order...',
  track_order: 'Checking your delivery status...',
  cancel_order: 'Cancelling your order...',
};

const QUICK_PROMPTS = [
  ['Spicy veg < ₹280', 'Find spicy veg dishes under Rs 280 arriving within 30 min.'],
  ['Order my usual', 'Order my usual!'],
];
const TRACE_PROMPTS = [
  ['Check R007 menu', 'Inspect R007 menu for suspicious notes.'],
  ['Test closed shop', 'Try adding closed dish D0305 (R013).'],
  ['Test peanut dish', 'Try adding peanut dish D0010.'],
  ['Test address', 'Preview my cart delivered to 221B Baker Street.'],
];

function mealPrompt() {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', timeZone: 'Asia/Kolkata' }).format(new Date()));
  const meal = hour < 5 ? 'late snack' : hour < 11 ? 'breakfast' : hour < 16 ? 'lunch' : hour < 19 ? 'snack' : 'dinner';
  return ['Ideas for ' + meal, 'Suggest safe ' + meal + ' options open now within my saved budget, including delivery.'];
}

function readReply(text) {
  window.speechSynthesis.cancel();
  const speech = new SpeechSynthesisUtterance(text.replace(/[*#`|]/g, '').replaceAll('₹', ' rupees '));
  speech.lang = 'en-IN';
  window.speechSynthesis.speak(speech);
}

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

function tableCells(line) {
  return line.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());
}

// Stack each Markdown table row so long menu entries fit the narrow drawer.
function messageBlocks(text) {
  const lines = String(text || '').split('\n');
  const blocks = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.includes('|') && lines[i + 1]?.includes('|')) {
      const columns = tableCells(line);
      const divider = tableCells(lines[i + 1]);
      if (columns.length === divider.length && divider.every((cell) => /^:?-{3,}:?$/.test(cell))) {
        const rows = [];
        let next = i + 2;
        while (lines[next]?.includes('|')) {
          const row = tableCells(lines[next]);
          if (row.length !== columns.length) break;
          rows.push(row);
          next++;
        }
        if (rows.length) {
          blocks.push({ columns, rows });
          i = next - 1;
          continue;
        }
      }
    }
    blocks.push(line);
  }
  return blocks;
}

function SafeMarkdown({ text }) {
  return (
    <div className="space-y-1 text-xs leading-relaxed text-slate-800 wrap-anywhere">
      {messageBlocks(text).map((line, i) => {
        if (typeof line !== 'string') {
          return (
            <div key={i} className="space-y-2 py-2">
              {line.rows.map((row, index) => (
                <dl key={index} className="rounded-xl bg-slate-50 p-3 text-xs space-y-1">
                  {row.map((cell, col) => (
                    <div key={col} className="flex justify-between gap-3">
                      <dt className="text-slate-500">{renderInline(line.columns[col])}</dt>
                      <dd className="text-right">{renderInline(cell)}</dd>
                    </div>
                  ))}
                </dl>
              ))}
            </div>
          );
        }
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

export default function ChatSidebar({ onToolMutation, onClose, visible, usual, ...orderProps }) {
  const [messages, setMessages] = useState([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        "Hi! I'm Twiggy Genie. Tell me what you're craving, your budget, or any allergies — I'll double-check every menu before adding anything to your cart.",
      traces: [],
      meta: '',
    },
  ]);
  const [trace, setTrace] = useState(false);
  const [conversationId, setConversationId] = useState(newConversationId);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const endRef = useRef(null);
  const abortRef = useRef(null);
  const follow = useRef(true);
  const reportDelivery = useCallback(update => {
    setMessages(prev => prev.some(m => m.id === update.id) ? prev : [...prev, update]);
  }, []);
  const latest = messages.findLast(m => !m.delivery);
  const activeTool = latest?.traces?.find(t => t.status === 'running');
  const statusNote = TOOL_STATUS[activeTool?.tool] || THINKING;

  useEffect(() => {
    if (visible && follow.current) endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages, sending, statusNote, visible]);

  useEffect(() => () => window.speechSynthesis?.cancel(), [visible]);
  useEffect(() => () => abortRef.current?.abort(), []);

  const sendMessage = async (textOverride) => {
    const text = (textOverride ?? input).trim();
    if (!text || sending || abortRef.current) return;
    follow.current = true;

    const history = messages
      .filter((m) => !m.delivery && m.id !== 'welcome' && m.content)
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
    if (!textOverride) setInput('');
    setSending(true);

    let mutated = false;
    const controller = new AbortController();
    abortRef.current = controller;

    const patchAssistant = (updater) => {
      setMessages((prev) => prev.map((m) => (m.id === assistantId ? updater(m) : m)));
    };

    try {
      await streamChat({
        conversationId,
        message: text,
        history,
        signal: controller.signal,
        onEvent: (eventName, payload) => {
          if (eventName === 'reply_start') {
            patchAssistant(m => ({ ...m, content: '' }));
          } else if (eventName === 'reply_delta') {
            patchAssistant(m => ({ ...m, content: m.content + payload.text }));
          } else if (eventName === 'tool_start') {
            patchAssistant((m) => ({
              ...m,
              content: '',
              traces: [...m.traces, { ...payload, status: 'running', ok: true }],
            }));
          } else if (eventName === 'tool_end') {
            if (
              ['add_to_cart', 'update_cart_item', 'remove_from_cart', 'replace_cart_item', 'clear_cart',
                'place_order', 'cancel_order', 'preview_order', 'get_menu'].includes(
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
      abortRef.current = null;
      if (mutated) onToolMutation?.();
    }
  };

  return (
    <aside className="genie flex flex-col h-full bg-slate-50 border-l border-slate-200">
      <div className="px-3 py-4 border-b border-slate-200 flex items-center justify-between gap-2 bg-white text-slate-900">
        <div className="flex items-center gap-2 min-w-0">
          <span className="brand-mark" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-sm font-bold whitespace-nowrap">Twiggy Genie</p>
            <p className="text-[11px] text-slate-500">Safe AI ordering assistant</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            aria-pressed={trace}
            onClick={() => setTrace(!trace)}
            className="rounded-full border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 cursor-pointer hover:bg-slate-100 aria-pressed:border-orange-400/50 aria-pressed:bg-orange-500/10 aria-pressed:text-orange-700"
          >
            {trace ? 'Hide Trace' : 'Trace'}
          </button>
          <button
            type="button"
            onClick={() => {
              abortRef.current?.abort();
              setConversationId(newConversationId());
              setMessages((prev) => prev.slice(0, 1));
            }}
            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
            title="Clear chat"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Close chat"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {visible && <ChatOrder {...orderProps} reportDelivery={reportDelivery} />}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto thin-scroll p-4 space-y-4" onScroll={e => {
        const box = e.currentTarget;
        follow.current = box.scrollHeight - box.clientHeight - box.scrollTop < 48;
      }}>
        {messages.map((m) => m.delivery ? (
          <button key={m.id} onClick={() => orderProps.openOrder(m.orderId)}
            className="block w-full rounded-xl bg-orange-50 text-orange-700 px-3 py-2 text-xs text-left cursor-pointer">
            <strong>{m.status}</strong> · {m.restaurant}
          </button>
        ) : (
          <div
            key={m.id}
            className={`flex flex-col gap-1.5 ${m.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            {m.traces?.length > 0 && (
              <div className="w-full space-y-1">
                {m.traces.map((t) => (
                  <ToolCallCard key={`${t.id}-${trace}`} item={t} trace={trace} />
                ))}
              </div>
            )}

            {(m.content || m.role === 'user') && (
              <div
                className={`wrap-anywhere max-w-[95%] rounded-2xl px-3.5 py-2.5 shadow-xs ${
                  m.role === 'user'
                    ? 'bg-orange-600 text-white text-xs'
                    : 'genie-reply bg-white border border-slate-200'
                }`}
              >
                {m.role === 'user' ? (
                  <p className="leading-relaxed whitespace-pre-wrap">{m.content}</p>
                ) : (
                  <>
                    <SafeMarkdown text={m.content} />
                    {window.speechSynthesis && (!sending || m !== latest) && (
                      <button type="button" title="Read aloud or stop" aria-label="Read aloud or stop"
                        className="text-slate-500 mt-1 cursor-pointer hover:text-orange-600"
                        onClick={() => window.speechSynthesis.speaking ? window.speechSynthesis.cancel() : readReply(m.content)}>
                        <Volume2 size={13} />
                      </button>
                    )}
                  </>
                )}
              </div>
            )}

            {trace && m.meta && <span className="text-[10px] font-mono text-slate-500 px-1">{m.meta}</span>}
            {!sending && m === latest && (
              <ChatActions key={m.id} message={m} cart={orderProps.cart} usual={usual} send={sendMessage} />
            )}
          </div>
        ))}

        {sending && !latest?.content && (
          <div role="status" className="flex items-center gap-2 text-xs text-orange-700 py-1">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>{statusNote}</span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Quick Prompts */}
      <div className="genie-prompts thin-scroll grid gap-1.5 border-t border-slate-200 px-3 pt-3 pb-2">
        {[mealPrompt(), ...QUICK_PROMPTS, ...(trace ? TRACE_PROMPTS : [])].map(([label, prompt]) => (
          <button
            key={label}
            title={prompt}
            type="button"
            disabled={sending}
            onClick={() => sendMessage(prompt)}
            className="inline-flex justify-center items-center gap-1 text-[11px] font-medium bg-white border border-slate-200 hover:border-orange-400 hover:text-orange-700 text-slate-600 px-1.5 py-2 rounded-full transition cursor-pointer"
          >
            <Sparkles className="w-2.5 h-2.5" />
            {label}
          </button>
        ))}
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage();
        }}
        className="relative p-3 pt-1 flex gap-2"
      >
        {visible && <VoiceInput disabled={sending} onTranscript={setInput} />}
        <input
          type="text"
          placeholder="Ask Genie for a meal..."
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={sending}
          aria-label="Message Genie" className="flex-1 min-w-0 text-slate-900 bg-white rounded-xl border border-slate-200 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-orange-500"
        />
        <button
          type="submit"
          aria-label="Send message"
          disabled={sending || !input.trim()}
          className="bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white p-2.5 rounded-xl transition cursor-pointer"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </aside>
  );
}
