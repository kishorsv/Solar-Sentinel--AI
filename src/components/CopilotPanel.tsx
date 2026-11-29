import React, { useRef, useState } from 'react';
import { Bot, Send, Sparkles, Terminal, AlertCircle, Trash2 } from 'lucide-react';
import type {
  CopilotChatMessage,
  CopilotChatResponse,
  SolarTelemetryResponse,
  SpaceWeatherEnvironmentResponse,
} from '../types/solar';

interface CopilotPanelProps {
  telemetry: SolarTelemetryResponse | null;
  spaceWeather: SpaceWeatherEnvironmentResponse | null;
  compact?: boolean;
}

const QUICK_PROMPTS = [
  "What is driving today's 24h M-class+ flare probability?",
  'Clearly separate current live observations from 24h forecast risks.',
  'How does our AI compare against Persistence on Brier score and TSS?',
  'Do current solar and L1 wind conditions threaten satellites or GPS right now?',
  'Explain what flare class M vs X means and why calibration matters.',
];

export function CopilotPanel({
  telemetry,
  spaceWeather,
  compact = false,
}: CopilotPanelProps) {
  const [messages, setMessages] = useState<CopilotChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      createdAt: new Date().toISOString(),
      content:
        'Solar Intelligence Copilot ready. Ask me about live NOAA GOES X-ray flux, solar wind & Kp readings, why active sunspot regions matter, our 24h GBDT probability vs persistence baseline, or Brier/TSS model validation metrics.',
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listEndRef = useRef<HTMLDivElement | null>(null);

  const sendQuestion = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed || sending) return;

    setError(null);
    const userMsg: CopilotChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: trimmed,
      createdAt: new Date().toISOString(),
    };
    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setInput('');
    setSending(true);

    try {
      const historyPayload = nextMessages
        .filter((m) => m.id !== 'welcome')
        .slice(-8, -1)
        .map((m) => ({ role: m.role, content: m.content }));

      const res = await fetch('/api/copilot/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          history: historyPayload,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as Partial<CopilotChatResponse> & {
        error?: string;
      };

      if (!res.ok || !body.reply) {
        throw new Error(body.error || `Copilot server returned HTTP ${res.status}`);
      }

      const botMsg: CopilotChatMessage = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        content: body.reply,
        createdAt: body.generatedAt || new Date().toISOString(),
        model: body.model,
      };
      setMessages((prev) => [...prev, botMsg]);
      setTimeout(() => listEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach Solar Intelligence Copilot.');
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendQuestion(input);
  };

  return (
    <div className={compact ? 'flex flex-col h-full' : 'max-w-[1140px] mx-auto px-4 sm:px-6 py-8 space-y-6'}>
      {!compact && (
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
          <div className="space-y-1">
            <p className="text-xs font-mono uppercase tracking-wider text-sky-500 dark:text-sky-400">
              Grounded Server-Side Gemini Space-Weather Analyst
            </p>
            <h2 className="font-display text-2xl font-semibold">
              AI Solar Intelligence Copilot
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl">
              Explains live NOAA GOES/RTSW observations, 24h GBDT probability drivers, flare classification,
              evaluation skill scores, and explicit uncertainties without inventing unavailable telemetry.
            </p>
          </div>
          {messages.length > 1 && (
            <button
              type="button"
              onClick={() => setMessages(messages.slice(0, 1))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:border-rose-500 cursor-pointer self-start"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Conversation
            </button>
          )}
        </div>
      )}

      {/* Grounded Telemetry Context Ribbon */}
      <div className="bg-slate-50 dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="text-slate-500 dark:text-slate-400">
            Observed Flux:{' '}
            <strong className="text-teal-700 dark:text-teal-400">
              {telemetry?.currentFlux.flareClass ?? '—'}
            </strong>
          </span>
          <span className="text-slate-500 dark:text-slate-400">
            24h AI P(M+):{' '}
            <strong className="text-sky-600 dark:text-sky-500 dark:text-sky-400">
              {telemetry ? `${(telemetry.prediction.predictedProbability24h * 100).toFixed(1)}%` : '—'}
            </strong>
          </span>
          <span className="text-slate-500 dark:text-slate-400">
            Planetary Kp:{' '}
            <strong>
              {spaceWeather?.current.kpIndex !== null && spaceWeather?.current.kpIndex !== undefined
                ? spaceWeather.current.kpIndex.toFixed(2)
                : 'N/A'}
            </strong>
          </span>
          <span className="text-slate-500 dark:text-slate-400">
            CME Feed: <strong>{spaceWeather?.sources.nasaCme.status ?? 'checking'}</strong>
          </span>
        </div>
        <span className="text-slate-400 flex items-center gap-1">
          <Terminal className="w-3 h-3 text-sky-500 dark:text-sky-400" />
          Server-Side Grounded
        </span>
      </div>

      {/* Chat Viewport */}
      <div
        className={`bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col ${
          compact ? 'flex-1 min-h-0' : 'h-[540px]'
        }`}
      >
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-xl px-4 py-3 text-xs leading-relaxed whitespace-pre-wrap ${
                  m.role === 'user'
                    ? 'bg-gradient-to-r from-[#14B8A6] to-[#2DD4BF] text-[#041014] font-medium'
                    : 'bg-slate-50 dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
                }`}
              >
                {m.role === 'assistant' && (
                  <div className="flex items-center justify-between gap-4 mb-1.5 pb-1 border-b border-slate-200 dark:border-slate-800/80 text-[10px] font-mono text-slate-400">
                    <span className="inline-flex items-center gap-1 text-sky-500 dark:text-sky-400">
                      <Bot className="w-3 h-3" />
                      Solar Intelligence Copilot
                    </span>
                    {m.model && <span>{m.model}</span>}
                  </div>
                )}
                {m.content}
              </div>
            </div>
          ))}

          {sending && (
            <div className="flex justify-start">
              <div className="bg-slate-50 dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 text-xs font-mono text-sky-500 dark:text-sky-400 flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 animate-pulse" />
                Analyzing live NOAA/NASA telemetry and model state...
              </div>
            </div>
          )}
          <div ref={listEndRef} />
        </div>

        {/* Quick Prompts */}
        <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800/80 flex flex-wrap gap-1.5 bg-slate-50/70 dark:bg-[#060A0D]/60">
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q}
              type="button"
              disabled={sending}
              onClick={() => sendQuestion(q)}
              className="px-2.5 py-1 rounded-md bg-white dark:bg-[#0D1318] border border-slate-300 dark:border-slate-800 text-[11px] text-slate-700 dark:text-slate-300 hover:border-sky-400 disabled:opacity-50 transition-colors cursor-pointer text-left"
            >
              {q}
            </button>
          ))}
        </div>

        {error && (
          <div className="mx-4 my-2 p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={handleSubmit}
          className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
        >
          <input
            type="text"
            maxLength={1500}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about current GOES flux, 24h M+ probability, CME status, or Brier/TSS metrics..."
            className="flex-1 px-3.5 py-2.5 rounded-lg bg-slate-50 dark:bg-[#060A0D] border border-slate-300 dark:border-slate-800 text-xs focus:outline-none focus:border-sky-400"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-gradient-to-r from-[#14B8A6] to-[#2DD4BF] text-[#041014] text-xs font-semibold disabled:opacity-50 cursor-pointer shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            Send
          </button>
        </form>
      </div>
    </div>
  );
}
