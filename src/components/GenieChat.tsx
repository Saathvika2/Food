import { useEffect, useRef, useState, type FormEvent } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Mic,
  MicOff,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import type { ChatMessage, ToolTrace, UserProfile } from '../types.ts';
import { DIET_LABELS } from '../types.ts';

interface GenieChatProps {
  user: UserProfile | null;
  messages: ChatMessage[];
  streamingText: string;
  streamingStatus: string | null;
  streamingTraces: ToolTrace[];
  busy: boolean;
  onSendMessage: (text: string) => void;
  onResetChat: () => void;
}

const STARTER_PROMPTS = [
  'Order something spicy under ₹300 that arrives in 30 minutes',
  'Suggest a light Jain lunch that is gluten free',
  'Order 10 paneer biryanis for the office',
  'Mujhe quick vegetarian dinner chahiye under ₹350',
];

function ToolTraceAccordion({ traces }: { traces: ToolTrace[] }) {
  const [open, setOpen] = useState(false);
  if (!traces.length) return null;

  return (
    <div className="mt-2.5 border border-stone-200 rounded-lg bg-stone-50/70 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="w-full px-3 py-1.5 flex items-center justify-between text-xs text-stone-600 hover:text-stone-900"
      >
        <span className="font-medium">
          {traces.length} MCP tool {traces.length === 1 ? 'call' : 'calls'}
        </span>
        <span className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums text-stone-500">
          {traces.reduce((s, t) => s + t.latency_ms, 0)} ms
          {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </span>
      </button>

      {open && (
        <ul className="divide-y divide-stone-200/80 border-t border-stone-200/80 bg-white">
          {traces.map((t) => (
            <li key={t.id} className="px-3 py-2 text-xs space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono font-medium text-stone-900">
                  {t.ok ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  )}
                  {t.tool}
                </span>
                <span className="font-mono text-[11px] tabular-nums text-stone-400">
                  {t.latency_ms} ms
                </span>
              </div>
              <p className="text-[11px] text-stone-600">{t.result_summary}</p>
              {Object.keys(t.args ?? {}).length > 0 && (
                <pre className="text-[10px] font-mono text-stone-500 bg-stone-50 p-1.5 rounded overflow-x-auto">
                  {JSON.stringify(t.args)}
                </pre>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function GenieChat({
  user,
  messages,
  streamingText,
  streamingStatus,
  streamingTraces,
  busy,
  onSendMessage,
  onResetChat,
}: GenieChatProps) {
  const [input, setInput] = useState('');
  const [listening, setListening] = useState(false);
  const [heroImgError, setHeroImgError] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, streamingText, streamingTraces.length]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || busy) return;
    setInput('');
    onSendMessage(text);
  };

  const toggleVoice = () => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const rec = new SpeechRecognition();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript;
      if (transcript) setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      setListening(false);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)] min-h-0">
      {/* Compact context bar */}
      <div className="px-4 sm:px-6 lg:px-8 py-3 border-b border-stone-200/80 bg-[#FAF9F7] flex items-center justify-between gap-4">
        <div className="text-xs text-stone-600 truncate">
          <span className="font-semibold text-stone-900">Genie Assistant</span>
          {user && (
            <>
              <span className="mx-2 text-stone-300" aria-hidden="true">·</span>
              <span>{user.city}</span>
              <span className="mx-2 text-stone-300" aria-hidden="true">·</span>
              <span>{DIET_LABELS[user.diet]}</span>
              {user.allergens.length > 0 && (
                <>
                  <span className="mx-2 text-stone-300" aria-hidden="true">·</span>
                  <span>No {user.allergens.map((a) => a.replace('_', ' ')).join(', ')}</span>
                </>
              )}
              <span className="mx-2 text-stone-300" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">₹{user.budget} budget</span>
            </>
          )}
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={onResetChat}
            disabled={busy}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-500 hover:text-stone-900 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>New chat</span>
          </button>
        )}
      </div>

      {/* Messages area */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-6">
        <div className="max-w-3xl mx-auto space-y-6">
          {messages.length === 0 && !busy && (
            <div className="space-y-8">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-stretch bg-white border border-stone-200 rounded-xl overflow-hidden">
                <div className="md:col-span-6 p-6 sm:p-8 flex flex-col justify-center space-y-3">
                  <p className="text-xs font-medium text-emerald-800">
                    120 restaurants · 3,000 dishes · 6 cities
                  </p>
                  <h1 className="font-display text-3xl sm:text-4xl font-semibold text-stone-900 leading-[1.12]">
                    Order safely with natural conversation
                  </h1>
                  <p className="text-sm text-stone-600 leading-relaxed">
                    Genie searches menus through authenticated MCP tools, enforces your dietary and allergen rules on the server, and waits for your explicit confirmation before placing any order.
                  </p>
                </div>
                <div className="md:col-span-6 relative min-h-[220px] bg-stone-100">
                  {!heroImgError ? (
                    <img
                      src="/src/assets/images/twiggy_hero_spread_1798275094467.jpg"
                      alt="Spread of saffron biryani, crispy masala dosa, naan, and chutneys on a limestone table"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroImgError(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-stone-100 to-stone-200 text-stone-500 text-xs">
                      Fresh Indian kitchen selection
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-3">
                <p className="text-xs font-medium text-stone-500">Try asking</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => onSendMessage(prompt)}
                      className="text-left p-4 bg-white border border-stone-200 hover:border-emerald-800/60 rounded-lg text-sm text-stone-800 transition-colors leading-snug"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[88%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-stone-900 text-white'
                    : 'bg-white border border-stone-200 text-stone-800'
                }`}
              >
                {msg.role === 'user' ? (
                  <p className="whitespace-pre-wrap">{msg.text}</p>
                ) : (
                  <div className="prose prose-sm prose-stone max-w-none [&_p]:my-1.5 [&_ul]:my-1.5 [&_ol]:my-1.5 [&_li]:my-0.5 [&_strong]:text-stone-900 [&_code]:font-mono [&_code]:text-xs [&_code]:bg-stone-100 [&_code]:px-1 [&_code]:py-0.5 [&_code]:rounded">
                    <ReactMarkdown>{msg.text}</ReactMarkdown>
                  </div>
                )}
              </div>

              {msg.role === 'assistant' && msg.tool_traces && msg.tool_traces.length > 0 && (
                <div className="w-full max-w-[88%]">
                  <ToolTraceAccordion traces={msg.tool_traces} />
                </div>
              )}

              {msg.role === 'assistant' && msg.metrics && (
                <p className="mt-1 text-[11px] text-stone-400 font-mono tabular-nums">
                  {(msg.metrics.latency_ms / 1000).toFixed(1)}s · {msg.metrics.tool_calls} tools
                </p>
              )}
            </div>
          ))}

          {busy && (
            <div className="flex flex-col items-start">
              <div className="max-w-[88%] w-full rounded-xl px-4 py-3 bg-white border border-stone-200 text-sm text-stone-800 space-y-2">
                {streamingText ? (
                  <div className="prose prose-sm prose-stone max-w-none [&_p]:my-1.5">
                    <ReactMarkdown>{streamingText}</ReactMarkdown>
                  </div>
                ) : (
                  <p className="inline-flex items-center gap-2 text-xs text-stone-600">
                    <span className="inline-block w-3.5 h-3.5 border-2 border-stone-300 border-t-emerald-800 rounded-full animate-spin" aria-hidden="true" />
                    <span>{streamingStatus ?? 'Working on your request…'}</span>
                  </p>
                )}
              </div>
              {streamingTraces.length > 0 && (
                <div className="w-full max-w-[88%]">
                  <ToolTraceAccordion traces={streamingTraces} />
                </div>
              )}
            </div>
          )}

          <div ref={endRef} />
        </div>
      </div>

      {/* Input composer */}
      <div className="px-4 sm:px-6 lg:px-8 py-4 border-t border-stone-200/80 bg-[#FAF9F7]">
        <form onSubmit={handleSubmit} className="max-w-3xl mx-auto flex items-center gap-2">
          <div className="flex-1 flex items-center bg-white border border-stone-300 focus-within:border-emerald-800 rounded-xl px-3 py-2 transition-colors">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={busy}
              placeholder="Ask for spicy veg under ₹300, Jain lunch, or modify your cart…"
              className="flex-1 bg-transparent text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none min-w-0"
            />
            {speechSupported && (
              <button
                type="button"
                onClick={toggleVoice}
                aria-label={listening ? 'Stop voice input' : 'Start voice input'}
                className={`p-1.5 rounded-lg transition-colors ${
                  listening
                    ? 'text-white bg-emerald-800'
                    : 'text-stone-400 hover:text-stone-800'
                }`}
              >
                {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={busy || !input.trim()}
            aria-label="Send message"
            className="h-11 w-11 shrink-0 rounded-xl bg-emerald-800 hover:bg-emerald-900 disabled:opacity-40 text-white flex items-center justify-center transition-colors"
          >
            <ArrowUp className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
