import React, { useState, useEffect, useRef } from 'react';
import { Sparkles, Mic, MicOff, Volume2, Send, X, ShieldCheck } from 'lucide-react';

interface GeminiAssistantDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  roleMode: 'ADMIN' | 'CARETAKER' | 'RESIDENT';
  residentCode?: string;
  initialPrompt?: string;
  apiFetch: (url: string, options?: RequestInit) => Promise<any>;
}

interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
}

export const GeminiAssistantDrawer: React.FC<GeminiAssistantDrawerProps> = ({
  isOpen,
  onClose,
  roleMode,
  initialPrompt,
  apiFetch
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'assistant',
      text:
        roleMode === 'ADMIN'
          ? 'Hello Administrator. I can summarize missed doses, low-stock medicines, expiring batches, and shift handovers across Anand Yatri Old Age Home.'
          : roleMode === 'CARETAKER'
          ? 'Hello Caretaker. Ask me about due doses, special meal instructions, or a quick shift handover summary.'
          : 'Namaskara! You can ask me about your daily medicine timings, meal instructions, or ask me to read your schedule aloud.',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    }
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(roleMode === 'RESIDENT');
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    if (isOpen && initialPrompt) {
      handleSendPrompt(initialPrompt);
    }
  }, [isOpen, initialPrompt]);

  const speakResponse = (text: string) => {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-IN';
    utterance.rate = 0.95;
    window.speechSynthesis.speak(utterance);
  };

  const handleSendPrompt = async (promptText?: string) => {
    const query = (promptText ?? input).trim();
    if (!query || loading) return;
    setInput('');
    const userMsg: ChatMessage = {
      role: 'user',
      text: query,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };
    setMessages((prev) => [...prev, userMsg]);
    setLoading(true);
    try {
      const res = await apiFetch('/api/gemini/assistant', {
        method: 'POST',
        body: JSON.stringify({
          message: query,
          role: roleMode.toLowerCase(),
          lang: 'en'
        })
      });
      const replyText = res.reply || 'No response generated.';
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: replyText,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }
      ]);
      if (autoSpeak) {
        speakResponse(replyText);
      }
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: `${err.message || 'Unable to reach Gemini service.'}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }
      ]);
    } finally {
      setLoading(false);
    }
  };

  const toggleVoiceInput = () => {
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setInput('Please summarize today’s medicine schedule and pending doses.');
      return;
    }
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }
    const recognition = new SpeechRec();
    recognition.lang = 'en-IN';
    recognition.interimResults = false;
    recognition.onstart = () => setIsListening(true);
    recognition.onend = () => setIsListening(false);
    recognition.onerror = () => setIsListening(false);
    recognition.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setInput(transcript);
        handleSendPrompt(transcript);
      }
    };
    recognitionRef.current = recognition;
    recognition.start();
  };

  if (!isOpen) return null;

  const quickPrompts =
    roleMode === 'ADMIN'
      ? [
          'Summarize missed doses and adherence today',
          'Which medicines are low on stock or expiring soon?',
          'Prepare a shift handover and safety briefing'
        ]
      : roleMode === 'CARETAKER'
      ? [
          'Which medicines are due now in my shift?',
          'Summarize special meal instructions and allergies',
          'Draft my shift handover notes'
        ]
      : [
          'What medicines do I take today?',
          'Should I take my medicine before or after food?',
          'Remind me of my next dose timing'
        ];

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex justify-end">
      <div className="bg-white w-full max-w-md h-full flex flex-col justify-between shadow-2xl">
        <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-[#0F766E] text-white">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-5 h-5" />
            <div>
              <h3 className="text-base font-bold">
                {roleMode === 'ADMIN'
                  ? 'MediCare Admin AI Assistant'
                  : roleMode === 'CARETAKER'
                  ? 'Caretaker Clinical Assistant'
                  : 'Resident Voice Companion'}
              </h3>
              <p className="text-[11px] text-teal-100">
                Powered by Gemini • Safe Clinical Guardrails Active
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setAutoSpeak(!autoSpeak)}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1 ${
                autoSpeak ? 'bg-white text-[#0F766E]' : 'bg-teal-800 text-teal-100'
              }`}
              title="Toggle Spoken Voice Replies"
            >
              <Volume2 className="w-3.5 h-3.5" />
              {autoSpeak ? 'Voice On' : 'Muted'}
            </button>
            <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-teal-800 text-white">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="px-4 py-2 bg-amber-50 border-b border-amber-200/70 text-[11px] text-amber-900 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0 text-amber-700" />
          <span>
            Clinical Safety: Assistant summarizes live MediCare records only and never prescribes or
            alters doctor dosages.
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#FAF9F5]">
          {messages.map((m, idx) => (
            <div
              key={idx}
              className={`p-3.5 rounded-2xl text-xs leading-relaxed max-w-[90%] ${
                m.role === 'user'
                  ? 'bg-[#0F766E] text-white ml-auto'
                  : 'bg-white border border-slate-200 text-slate-800'
              }`}
            >
              <div className="whitespace-pre-wrap">{m.text}</div>
              <div
                className={`text-[10px] mt-1.5 flex items-center justify-between ${
                  m.role === 'user' ? 'text-teal-100' : 'text-slate-400'
                }`}
              >
                <span>{m.timestamp}</span>
                {m.role === 'assistant' && (
                  <button
                    onClick={() => speakResponse(m.text)}
                    className="text-[#0F766E] font-semibold hover:underline"
                  >
                    Read Aloud
                  </button>
                )}
              </div>
            </div>
          ))}
          {loading && (
            <div className="p-3 rounded-2xl bg-white border border-slate-200 text-xs text-slate-500">
              Analyzing live MediCare records...
            </div>
          )}
        </div>

        <div className="p-4 border-t border-slate-200 bg-white space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {quickPrompts.map((qp, i) => (
              <button
                key={i}
                onClick={() => handleSendPrompt(qp)}
                className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-teal-50 text-slate-700 hover:text-[#0F766E] text-[11px] font-medium transition"
              >
                {qp}
              </button>
            ))}
          </div>

          {isListening && (
            <div className="p-2 rounded-xl bg-red-50 text-red-700 text-xs font-semibold text-center">
              Microphone Active — Speak your question clearly...
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendPrompt();
            }}
            className="flex items-center gap-2"
          >
            <button
              type="button"
              onClick={toggleVoiceInput}
              className={`p-3 rounded-2xl transition ${
                isListening
                  ? 'bg-red-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
              title="Voice Input"
            >
              {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask or tap microphone to speak..."
              className="flex-1 px-3.5 py-2.5 rounded-2xl border border-slate-200 text-xs focus:outline-none focus:border-[#0F766E]"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="p-3 rounded-2xl bg-[#0F766E] text-white disabled:opacity-40"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
