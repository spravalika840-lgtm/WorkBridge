import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Globe,
  Loader2,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import { apiFetch } from '../lib/api.ts';
import { MultilingualVoicePlayer, type AudioPlaybackState } from '../lib/voiceAudio.ts';
import type { LanguageCode } from '../../shared/types.ts';

interface SpeechRecognitionAlt {
  transcript: string;
}
interface SpeechRecognitionResultItem {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlt;
}
interface SpeechRecognitionResultEvent {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultItem>;
}
interface SpeechRecognitionErrorEvent {
  error: string;
}
interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((ev: SpeechRecognitionResultEvent) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechRecognition(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

interface VoiceAction {
  type: 'none' | 'navigate' | 'search_jobs' | 'explain_job' | 'logout';
  path?: string;
  portal?: 'worker' | 'employer' | 'admin' | 'support' | 'verification';
  tab?: string;
  query?: string;
  city?: string;
}

type AssistantPhase = 'idle' | 'listening' | 'processing' | 'loading_audio' | 'speaking' | 'paused';

const LANG_BADGE: Record<LanguageCode, string> = {
  en: 'EN',
  kn: 'ಕನ್ನಡ',
  hi: 'हिन्दी',
  te: 'తెలుగు',
  ta: 'தமிழ்',
  ml: 'മലയാളം',
};

const QUICK_QUESTIONS: Record<LanguageCode, string[]> = {
  en: [
    'What jobs are available near me?',
    'Explain this job',
    'How much is the daily wage?',
    'How can I apply?',
  ],
  kn: [
    'ನನ್ನ ಹತ್ತಿರ ಯಾವ ಕೆಲಸಗಳು ಲಭ್ಯವಿವೆ?',
    'ಈ ಕೆಲಸವನ್ನು ವಿವರಿಸಿ',
    'ದಿನಗೂಲಿ ಎಷ್ಟು?',
    'ನಾನು ಹೇಗೆ ಅರ್ಜಿ ಸಲ್ಲಿಸಬಹುದು?',
  ],
  hi: [
    'मेरे पास कौन सी नौकरियाँ उपलब्ध हैं?',
    'इस काम को समझाएँ',
    'दिहाड़ी मजदूरी कितनी है?',
    'मैं आवेदन कैसे करूँ?',
  ],
  te: [
    'నా దగ్గర ఏ పనులు అందుబాటులో ఉన్నాయి?',
    'ఈ పనిని వివరించండి',
    'రోజువారీ వేతనం ఎంత?',
    'నేను ఎలా దరఖాస్తు చేయాలి?',
  ],
  ta: [
    'எனக்கு அருகில் என்ன வேலைகள் உள்ளன?',
    'இந்த வேலையை விளக்கவும்',
    'தினக்கூலி எவ்வளவு?',
    'நான் எப்படி விண்ணப்பிப்பது?',
  ],
  ml: [
    'എന്റെ അടുത്ത് ഏതൊക്കെ ജോലികൾ ലഭ്യമാണ്?',
    'ഈ ജോലി വിശദീകരിക്കൂ',
    'ദിവസവേതനം എത്രയാണ്?',
    'എനിക്ക് എങ്ങനെ അപേക്ഷിക്കാം?',
  ],
};

export function VoiceAssistant() {
  const { user } = useAuth();
  const { lang, languageMeta, t } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();

  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<AssistantPhase>('idle');
  const [interimText, setInterimText] = useState('');
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [lastReply, setLastReply] = useState('');
  const [errorNotice, setErrorNotice] = useState('');
  const [typedInput, setTypedInput] = useState('');
  const [ttsEnabled, setTtsEnabled] = useState(true);
  const [recognitionSupported] = useState(() => Boolean(getSpeechRecognition()));

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const playerRef = useRef<MultilingualVoicePlayer | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const activeJobId = location.pathname.startsWith('/jobs/')
    ? location.pathname.slice('/jobs/'.length).split(/[/?#]/)[0]
    : undefined;

  if (!playerRef.current) {
    playerRef.current = new MultilingualVoicePlayer({
      onState: (audioState: AudioPlaybackState) => {
        if (audioState === 'loading') setPhase('loading_audio');
        else if (audioState === 'playing') setPhase('speaking');
        else if (audioState === 'paused') setPhase('paused');
        else setPhase((prev) => (prev === 'listening' || prev === 'processing' ? prev : 'idle'));
      },
      onError: (msg) => {
        if (msg) setErrorNotice(msg);
      },
    });
  }

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns, interimText, phase]);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.abort();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
    }
    setInterimText('');
    setPhase((prev) => (prev === 'listening' ? 'idle' : prev));
  }, []);

  const stopSpeaking = useCallback(() => {
    playerRef.current?.stop();
    setPhase((prev) =>
      prev === 'speaking' || prev === 'paused' || prev === 'loading_audio' ? 'idle' : prev,
    );
  }, []);

  const pauseSpeaking = useCallback(() => playerRef.current?.pause(), []);
  const resumeSpeaking = useCallback(() => playerRef.current?.resume(), []);

  // Immediately stop active audio/recognition when website language changes
  const prevLangRef = useRef(lang);
  useEffect(() => {
    if (prevLangRef.current !== lang) {
      prevLangRef.current = lang;
      stopListening();
      stopSpeaking();
      setErrorNotice('');
      setTurns([]);
      setLastReply('');
    }
  }, [lang, stopListening, stopSpeaking]);

  useEffect(() => {
    return () => {
      stopListening();
      playerRef.current?.stop();
    };
  }, [stopListening]);

  const emitTabNav = useCallback(
    (portal: 'worker' | 'employer' | 'admin' | 'support' | 'verification', tab: string) => {
      const basePath =
        portal === 'support'
          ? '/support-manager/dashboard'
          : portal === 'verification'
            ? '/verification-manager/dashboard'
            : `/${portal}`;
      navigate(`${basePath}?tab=${encodeURIComponent(tab)}`);
      window.dispatchEvent(new CustomEvent('wb:navigate-tab', { detail: { portal, tab } }));
    },
    [navigate],
  );

  const executeAction = useCallback(
    (action: VoiceAction) => {
      if (!action || action.type === 'none') return;
      if (action.type === 'logout') {
        if (user) window.dispatchEvent(new CustomEvent('wb:request-logout'));
        return;
      }
      if (action.type === 'explain_job' && activeJobId) {
        window.dispatchEvent(new CustomEvent('wb:explain-job'));
        return;
      }
      if (action.type === 'search_jobs') {
        const qs = new URLSearchParams();
        if (action.query) qs.set('q', action.query);
        if (action.city) qs.set('city', action.city);
        navigate(qs.toString() ? `/find-jobs?${qs.toString()}` : '/find-jobs');
        return;
      }
      if (action.type === 'navigate') {
        if (action.portal && action.tab) {
          emitTabNav(action.portal, action.tab);
        } else if (action.path && action.path.startsWith('/')) {
          navigate(action.path);
        }
      }
    },
    [user, activeJobId, navigate, emitTabNav],
  );

  const sendMessage = useCallback(
    async (raw: string) => {
      const cleaned = raw.trim();
      if (!cleaned) return;
      stopListening();
      stopSpeaking();
      setErrorNotice('');
      setInterimText('');
      setPhase('processing');

      const userTurn: ChatTurn = {
        id: `u_${Date.now()}`,
        role: 'user',
        text: cleaned,
      };
      const priorHistory = turns.slice(-6).map((tItem) => ({
        role: tItem.role,
        text: tItem.text,
      }));
      setTurns((prev) => [...prev, userTurn]);

      try {
        const res = await apiFetch<{
          reply: string;
          language: LanguageCode;
          action: VoiceAction;
        }>('/api/voice/chat', {
          method: 'POST',
          body: JSON.stringify({
            message: cleaned,
            targetLang: lang,
            history: priorHistory,
            jobId: activeJobId,
            pathname: location.pathname,
          }),
        });

        const assistantTurn: ChatTurn = {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: res.reply,
        };
        setTurns((prev) => [...prev, assistantTurn]);
        setLastReply(res.reply);

        if (res.action && res.action.type !== 'none') {
          executeAction(res.action);
        }

        // If user asked to explain the current job on a job page, JobVoiceExplainer handles audio
        if (res.action?.type === 'explain_job' && activeJobId) {
          setPhase('idle');
          return;
        }

        if (ttsEnabled) {
          await playerRef.current?.speak(res.reply, lang);
        } else {
          setPhase('idle');
        }
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Unable to reach the voice assistant right now.';
        setErrorNotice(msg);
        setPhase('idle');
      }
    },
    [stopListening, stopSpeaking, turns, lang, activeJobId, location.pathname, executeAction, ttsEnabled],
  );

  const startListening = useCallback(() => {
    setErrorNotice('');
    stopSpeaking();
    const Ctor = getSpeechRecognition();
    if (!Ctor) {
      setErrorNotice(t('voice.unsupported'));
      return;
    }

    try {
      stopListening();
      const recognition = new Ctor();
      recognition.lang = languageMeta.speechLocale;
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      let finalCaptured = '';

      recognition.onstart = () => {
        setPhase('listening');
      };

      recognition.onresult = (ev) => {
        let interim = '';
        let finalChunk = '';
        for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
          const item = ev.results[i];
          const text = item?.[0]?.transcript || '';
          if (item.isFinal) finalChunk += text;
          else interim += text;
        }
        if (interim) setInterimText(interim);
        if (finalChunk.trim()) {
          finalCaptured += `${finalChunk} `;
          setInterimText('');
        }
      };

      recognition.onerror = (ev) => {
        const code = ev.error;
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setErrorNotice(
            'Microphone permission was denied. Please allow microphone access in your browser settings or type below.',
          );
        } else if (code === 'no-speech') {
          setErrorNotice('No speech was detected. Please tap the microphone and speak clearly.');
        } else if (code === 'language-not-supported') {
          setErrorNotice(
            `${languageMeta.nativeLabel} (${languageMeta.speechLocale}) speech recognition is not supported by this browser. Type your question below to get a spoken ${languageMeta.nativeLabel} reply.`,
          );
        } else if (code !== 'aborted') {
          setErrorNotice(`Speech recognition error (${code}). You can type your question below.`);
        }
        setPhase('idle');
      };

      recognition.onend = () => {
        recognitionRef.current = null;
        setInterimText('');
        const captured = finalCaptured.trim();
        if (captured) {
          void sendMessage(captured);
        } else {
          setPhase((prev) => (prev === 'listening' ? 'idle' : prev));
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setErrorNotice('Could not start microphone recognition. Please check permissions or type below.');
      setPhase('idle');
    }
  }, [languageMeta.speechLocale, languageMeta.nativeLabel, stopListening, stopSpeaking, sendMessage, t]);

  const handleClose = () => {
    stopListening();
    stopSpeaking();
    setOpen(false);
  };

  const handleTypedSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!typedInput.trim()) return;
    const text = typedInput.trim();
    setTypedInput('');
    void sendMessage(text);
  };

  const handleClear = () => {
    stopListening();
    stopSpeaking();
    setTurns([]);
    setLastReply('');
    setInterimText('');
    setErrorNotice('');
  };

  const handleReplay = () => {
    if (!lastReply) return;
    void playerRef.current?.speak(lastReply, lang);
  };

  const statusLabel =
    phase === 'listening'
      ? t('voice.listening')
      : phase === 'processing'
        ? t('voice.processing')
        : phase === 'loading_audio'
          ? `Preparing ${languageMeta.nativeLabel} voice...`
          : phase === 'speaking'
            ? t('voice.speaking')
            : phase === 'paused'
              ? t('voice.paused')
              : t('voice.idle');

  const suggestions = QUICK_QUESTIONS[lang] || QUICK_QUESTIONS.en;

  return (
    <div className="no-print fixed bottom-5 right-5 z-50 flex flex-col items-end gap-3">
      {open && (
        <div
          role="dialog"
          aria-label={t('voice.title')}
          className="w-[375px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-[#080B55]/15 bg-white shadow-2xl flex flex-col max-h-[82vh]"
        >
          {/* Header */}
          <div className="flex items-center justify-between bg-[#080B55] px-4 py-3 text-white shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FFC928] text-[#080B55]">
                <Sparkles className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="font-display text-sm font-bold leading-tight truncate">
                  {t('voice.title')}
                </p>
                <p className="flex items-center gap-1 text-[11px] text-white/80">
                  <Globe className="h-3 w-3 shrink-0" /> {LANG_BADGE[lang]} • {languageMeta.speechLocale}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (ttsEnabled) stopSpeaking();
                  setTtsEnabled((v) => !v);
                }}
                aria-label={ttsEnabled ? 'Mute voice reply' : 'Enable voice reply'}
                className="rounded-lg p-1.5 text-white/80 hover:bg-white/10 hover:text-white"
              >
                {ttsEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={handleClose}
                aria-label={t('voice.close')}
                className="rounded-lg p-1.5 text-white/80 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto space-y-3 p-4">
            {/* Mic & Playback Control Strip */}
            <div className="flex flex-col items-center rounded-xl bg-[#F5F6FA] px-4 py-3.5 text-center">
              <button
                type="button"
                onClick={phase === 'listening' ? stopListening : startListening}
                disabled={!recognitionSupported || phase === 'processing'}
                className={`flex h-14 w-14 items-center justify-center rounded-full transition-all ${
                  phase === 'listening'
                    ? 'animate-pulse bg-red-600 text-white shadow-lg'
                    : phase === 'speaking'
                      ? 'bg-[#FFC928] text-[#080B55] shadow-md'
                      : recognitionSupported
                        ? 'bg-[#080B55] text-[#FFC928] shadow-md hover:bg-[#17165F]'
                        : 'cursor-not-allowed bg-slate-300 text-slate-500'
                }`}
                aria-label={phase === 'listening' ? t('voice.stop') : t('voice.start')}
              >
                {phase === 'processing' || phase === 'loading_audio' ? (
                  <Loader2 className="h-6 w-6 animate-spin" />
                ) : phase === 'listening' ? (
                  <MicOff className="h-6 w-6" />
                ) : (
                  <Mic className="h-6 w-6" />
                )}
              </button>

              <p className="mt-2 text-xs font-medium text-slate-700 leading-relaxed">
                {statusLabel}
              </p>

              {/* Active Playback Controls */}
              <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
                {phase === 'listening' && (
                  <button
                    type="button"
                    onClick={stopListening}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
                  >
                    <Square className="h-3 w-3" /> {t('voice.stop')}
                  </button>
                )}
                {phase === 'speaking' && (
                  <button
                    type="button"
                    onClick={pauseSpeaking}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#080B55]/25 bg-white px-2.5 py-1 text-xs font-semibold text-[#080B55] hover:bg-indigo-50"
                  >
                    <Pause className="h-3 w-3" /> {t('voice.pause')}
                  </button>
                )}
                {phase === 'paused' && (
                  <button
                    type="button"
                    onClick={resumeSpeaking}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#080B55]/25 bg-white px-2.5 py-1 text-xs font-semibold text-[#080B55] hover:bg-indigo-50"
                  >
                    <Play className="h-3 w-3" /> {t('voice.resume')}
                  </button>
                )}
                {(phase === 'speaking' || phase === 'paused' || phase === 'loading_audio') && (
                  <button
                    type="button"
                    onClick={stopSpeaking}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
                  >
                    <Square className="h-3 w-3" /> {t('voice.stopSpeaking')}
                  </button>
                )}
                {lastReply && phase === 'idle' && (
                  <button
                    type="button"
                    onClick={handleReplay}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#080B55]/20 bg-white px-2.5 py-1 text-xs font-semibold text-[#080B55] hover:bg-indigo-50"
                  >
                    <RotateCcw className="h-3 w-3" /> {t('jobVoice.replay')}
                  </button>
                )}
                {(turns.length > 0 || errorNotice) && phase === 'idle' && (
                  <button
                    type="button"
                    onClick={handleClear}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                  >
                    {t('voice.clear')}
                  </button>
                )}
              </div>
            </div>

            {errorNotice && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{errorNotice}</span>
              </div>
            )}

            {/* Conversation Transcript */}
            {(turns.length > 0 || interimText) && (
              <div className="space-y-2 max-h-48 overflow-y-auto pr-0.5">
                {turns.map((turn) => (
                  <div
                    key={turn.id}
                    className={`rounded-xl px-3 py-2 text-xs leading-relaxed ${
                      turn.role === 'user'
                        ? 'bg-[#EEF2FF] text-[#080B55] ml-6'
                        : 'bg-[#FFC928]/15 border border-[#FFC928]/50 text-[#080B55] mr-3'
                    }`}
                  >
                    <span className="font-bold mr-1">
                      {turn.role === 'user' ? `${t('voice.recognized')}:` : `${t('voice.response')}:`}
                    </span>
                    <span>{turn.text}</span>
                  </div>
                ))}
                {interimText && (
                  <div className="rounded-lg border border-dashed border-[#080B55]/30 bg-indigo-50/40 px-3 py-2 text-xs ml-6">
                    <span className="font-semibold text-[#080B55]">{t('voice.interim')}: </span>
                    <span className="text-slate-700 italic">{interimText}</span>
                  </div>
                )}
                <div ref={transcriptEndRef} />
              </div>
            )}

            {/* Quick Natural Questions in Selected Language */}
            <div>
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                {t('voice.suggestions')}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {suggestions.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={phase === 'processing'}
                    onClick={() => void sendMessage(q)}
                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-[#080B55] hover:border-[#080B55] hover:bg-[#F5F6FA] disabled:opacity-50"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Typed Fallback Footer */}
          <form
            onSubmit={handleTypedSubmit}
            className="flex items-center gap-2 border-t border-[#E5E7EB] bg-white p-3 shrink-0"
          >
            <input
              type="text"
              value={typedInput}
              onChange={(e) => setTypedInput(e.target.value)}
              placeholder={t('voice.placeholder')}
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#080B55] focus:outline-none"
            />
            <button
              type="submit"
              disabled={phase === 'processing'}
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#080B55] text-[#FFC928] hover:bg-[#17165F] disabled:opacity-50"
              aria-label={t('voice.send')}
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      )}

      {/* Floating Microphone Button */}
      <button
        type="button"
        onClick={() => (open ? handleClose() : setOpen(true))}
        aria-label={open ? t('voice.close') : t('voice.openLabel')}
        className={`flex h-14 w-14 items-center justify-center rounded-full border-2 border-[#FFC928] bg-[#080B55] text-[#FFC928] shadow-xl transition-transform hover:scale-105 focus:outline-none focus:ring-2 focus:ring-[#FFC928] focus:ring-offset-2 ${
          phase === 'listening' ? 'animate-pulse ring-4 ring-red-400/60' : ''
        }`}
      >
        {open ? <X className="h-6 w-6" /> : <Mic className="h-6 w-6" />}
      </button>
    </div>
  );
}
