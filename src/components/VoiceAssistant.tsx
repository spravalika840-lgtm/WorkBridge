import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Globe, Mic, MicOff, Send, Sparkles, Volume2, VolumeX, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import type { LanguageCode } from '../../shared/types.ts';

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechRecognition(): SpeechRecognitionCtor | null {
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function isAdminEffectiveRole(role: string | undefined): boolean {
  return (
    role === 'super_admin' ||
    role === 'admin' ||
    role === 'verification_manager' ||
    role === 'support_manager'
  );
}

const KNOWN_CITIES = [
  'bengaluru',
  'bangalore',
  'mysuru',
  'mysore',
  'mangaluru',
  'hubballi',
  'belagavi',
  'hyderabad',
  'chennai',
  'mumbai',
  'pune',
  'delhi',
  'ಬೆಂಗಳೂರು',
  'ಮೈಸೂರು',
  'बेंगलुरु',
  'हैदराबाद',
  'బెంగళూరు',
  'హైదరాబాద్',
];

const CATEGORY_MAP: Array<{ terms: string[]; query: string }> = [
  { terms: ['electrician', 'electrical', 'ಎಲೆಕ್ಟ್ರಿಷಿಯನ್', 'इलेक्ट्रीशियन', 'ఎలక్ట్రీషియన్'], query: 'Electrician' },
  { terms: ['mason', 'construction', 'ಮೇಸನ್', 'ನಿರ್ಮಾಣ', 'राजमिस्त्री', 'निर्माण', 'మేసన్'], query: 'Construction' },
  { terms: ['plumber', 'plumbing', 'ಪ್ಲಂಬರ್', 'प्लंबर', 'ప్లంబర్'], query: 'Plumber' },
  { terms: ['warehouse', 'loader', 'packing', 'ಗೋದಾಮು', 'गोदाम', 'గోదాము'], query: 'Warehouse' },
  { terms: ['painter', 'painting', 'ಪೇಂಟರ್', 'पेंटर', 'పెయింటర్'], query: 'Painter' },
  { terms: ['driver', 'delivery', 'ಡ್ರೈವರ್', 'ड्राइवर', 'డ్రైవర్'], query: 'Driver' },
  { terms: ['carpenter', 'ಕಾರ್ಪೆಂಟರ್', 'बढ़ई', 'కార్పెంటర్'], query: 'Carpenter' },
  { terms: ['cleaning', 'housekeeping', 'ಸ್ವಚ್ಛತೆ', 'सफाई', 'శుభ్రత'], query: 'Housekeeping' },
  { terms: ['welder', 'welding', 'ವೆಲ್ಡರ್', 'वेल्डर', 'వెల్డర్'], query: 'Welder' },
  { terms: ['helper', 'ಹೆಲ್ಪರ್', 'हेल्पर', 'హెల్పర్'], query: 'Helper' },
];

export function VoiceAssistant() {
  const { user } = useAuth();
  const { lang, languageMeta, t } = useLanguage();
  const navigate = useNavigate();

  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<'idle' | 'listening' | 'processing'>('idle');
  const [transcript, setTranscript] = useState('');
  const [responseText, setResponseText] = useState('');
  const [typedInput, setTypedInput] = useState('');
  const [ttsEnabled, setTtsEnabled] = useState(true);
  const [supported] = useState(() => Boolean(getSpeechRecognition()));

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      recognitionRef.current = null;
    }
    setStatus((prev) => (prev === 'listening' ? 'idle' : prev));
  }, []);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore cleanup errors
        }
      }
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const speak = useCallback(
    (text: string) => {
      if (!ttsEnabled || !('speechSynthesis' in window)) return;
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = languageMeta.speechLocale;
        utter.rate = 0.96;
        window.speechSynthesis.speak(utter);
      } catch {
        // Gracefully ignore TTS errors
      }
    },
    [ttsEnabled, languageMeta.speechLocale],
  );

  const emitTabNav = useCallback(
    (portal: 'worker' | 'employer' | 'admin', tab: string) => {
      navigate(`/${portal}?tab=${encodeURIComponent(tab)}`);
      window.dispatchEvent(new CustomEvent('wb:navigate-tab', { detail: { portal, tab } }));
    },
    [navigate],
  );

  const handleCommand = useCallback(
    (raw: string) => {
      const cleaned = raw.trim();
      if (!cleaned) return;
      setTranscript(cleaned);
      setStatus('processing');

      const lower = cleaned.toLowerCase();
      const effectiveRole = user?.activeRole || user?.role;

      const finish = (msg: string) => {
        setResponseText(msg);
        speak(msg);
        setStatus('idle');
      };

      const has = (...words: string[]) => words.some((w) => lower.includes(w.toLowerCase()));

      setTimeout(() => {
        // Logout intent (requires confirmation modal)
        if (has('logout', 'log out', 'sign out', 'signout', 'ಲಾಗ್ ಔಟ್', 'ಸೈನ್ ಔಟ್', 'लॉग आउट', 'साइन आउट', 'లాగ్ అవుట్', 'సైన్ అవుట్')) {
          if (!user) {
            finish(t('voice.loginRequired'));
            return;
          }
          window.dispatchEvent(new CustomEvent('wb:request-logout'));
          finish(t('voice.confirmLogout'));
          return;
        }

        // Homepage
        if (has('home', 'homepage', 'main page', 'ಮುಖಪುಟ', 'होम', 'హోమ్')) {
          navigate('/');
          finish(t('voice.navHome'));
          return;
        }

        // Admin-specific commands
        if (
          has(
            'admin panel',
            'admin console',
            'audit log',
            'permissions',
            'roles',
            'verifications',
            'manage admins',
            'ಸೂಪರ್ ಅಡ್ಮಿನ್',
            'एडमिन',
            'అడ్మిన్',
          )
        ) {
          if (!user) {
            navigate('/admin/login');
            finish(t('voice.loginRequired'));
            return;
          }
          if (!isAdminEffectiveRole(effectiveRole)) {
            finish(t('voice.deniedAdmin'));
            return;
          }
          if (has('audit')) emitTabNav('admin', 'audit');
          else if (has('role', 'permission', 'manage admin')) emitTabNav('admin', 'roles');
          else if (has('verification')) emitTabNav('admin', 'verifications');
          else emitTabNav('admin', 'dashboard');
          finish(t('voice.navDashboard'));
          return;
        }

        // Employer job management
        if (
          has(
            'post job',
            'post a job',
            'manage job',
            'employer job',
            'bulk hiring',
            'urgent hiring',
            'ಕೆಲಸ ಪ್ರಕಟಿಸಿ',
            'ಕೆಲಸಗಳ ನಿರ್ವಹಣೆ',
            'काम पोस्ट',
            'పని పోస్ట్',
          )
        ) {
          if (!user) {
            navigate('/login');
            finish(t('voice.loginRequired'));
            return;
          }
          if (effectiveRole !== 'employer') {
            finish(t('voice.deniedWorker'));
            return;
          }
          if (has('post')) emitTabNav('employer', 'post_job');
          else if (has('bulk')) emitTabNav('employer', 'bulk');
          else if (has('urgent')) emitTabNav('employer', 'urgent');
          else emitTabNav('employer', 'jobs');
          finish(t('voice.navEmployerJobs'));
          return;
        }

        // Dashboard
        if (has('dashboard', 'portal', 'ಡ್ಯಾಶ್‌ಬೋರ್ಡ್', 'ಡ್ಯಾಶ್ ಬೋರ್ಡ್', 'डैशबोर्ड', 'డాష్‌బోర్డ్')) {
          if (!user) {
            navigate('/login');
            finish(t('voice.loginRequired'));
            return;
          }
          if (effectiveRole === 'worker') emitTabNav('worker', 'dashboard');
          else if (effectiveRole === 'employer') emitTabNav('employer', 'dashboard');
          else emitTabNav('admin', 'dashboard');
          finish(t('voice.navDashboard'));
          return;
        }

        // Profile
        if (has('profile', 'my account', 'settings', 'ಪ್ರೊಫೈಲ್', 'प्रोफ़ाइल', 'प्रोफाइल', 'ప్రొఫైల్')) {
          if (!user) {
            navigate('/login');
            finish(t('voice.loginRequired'));
            return;
          }
          if (effectiveRole === 'worker') emitTabNav('worker', 'profile');
          else if (effectiveRole === 'employer') emitTabNav('employer', 'profile');
          else emitTabNav('admin', 'profile');
          finish(t('voice.navProfile'));
          return;
        }

        // Attendance
        if (has('attendance', 'check in', 'check-in', 'present', 'ಹಾಜರಾತಿ', 'उपस्थिति', 'హాజరు')) {
          if (!user) {
            navigate('/login');
            finish(t('voice.loginRequired'));
            return;
          }
          if (effectiveRole === 'worker') emitTabNav('worker', 'attendance');
          else if (effectiveRole === 'employer') emitTabNav('employer', 'attendance');
          else emitTabNav('admin', 'attendance_wages');
          finish(t('voice.navAttendance'));
          return;
        }

        // Wages / Salary / Payments
        if (has('wage', 'salary', 'payment', 'earning', 'pay', 'ವೇತನ', 'ಸಂಬಳ', 'ಮಜದೂರಿ', 'मजदूरी', 'वेतन', 'వేతనం', 'చెల్లింపు')) {
          if (!user) {
            navigate('/login');
            finish(t('voice.loginRequired'));
            return;
          }
          if (effectiveRole === 'worker') emitTabNav('worker', 'wages');
          else if (effectiveRole === 'employer') emitTabNav('employer', 'wages');
          else emitTabNav('admin', 'attendance_wages');
          finish(t('voice.navWages'));
          return;
        }

        // Applications & status
        if (has('application', 'applied', 'status', 'ಅರ್ಜಿ', 'आवेदन', 'దరఖాస్తు')) {
          if (!user) {
            navigate('/login');
            finish(t('voice.loginRequired'));
            return;
          }
          if (effectiveRole === 'worker') emitTabNav('worker', 'applications');
          else if (effectiveRole === 'employer') emitTabNav('employer', 'applications');
          else emitTabNav('admin', 'applications');
          finish(t('voice.navApplications'));
          return;
        }

        // Notifications
        if (has('notification', 'alert', 'message', 'ಸೂಚನೆ', 'सूचना', 'నోటిఫికేషన్')) {
          if (!user) {
            navigate('/login');
            finish(t('voice.loginRequired'));
            return;
          }
          if (effectiveRole === 'worker') emitTabNav('worker', 'notifications');
          else if (effectiveRole === 'employer') emitTabNav('employer', 'notifications');
          else emitTabNav('admin', 'notifications');
          finish(t('voice.navNotifications'));
          return;
        }

        // Support / Help / Complaints
        if (has('support', 'help', 'complaint', 'contact', 'issue', 'ಬೆಂಬಲ', 'ದೂರು', 'ಸಂಪರ್ಕ', 'सहायता', 'शिकायत', 'సహాయం', 'ఫిర్యాదు')) {
          if (!user) {
            navigate('/contact');
          } else if (effectiveRole === 'worker') {
            emitTabNav('worker', 'complaints');
          } else if (effectiveRole === 'employer') {
            emitTabNav('employer', 'complaints');
          } else {
            emitTabNav('admin', 'complaints');
          }
          finish(t('voice.navSupport'));
          return;
        }

        // Job Search (by category / location / keyword)
        const matchedCat = CATEGORY_MAP.find((c) => c.terms.some((term) => lower.includes(term.toLowerCase())));
        const matchedCity = KNOWN_CITIES.find((c) => lower.includes(c.toLowerCase()));
        if (
          matchedCat ||
          matchedCity ||
          has('job', 'work', 'search', 'find', 'ಕೆಲಸ', 'ಹುಡುಕಿ', 'काम', 'नौकरी', 'పని', 'పనులు')
        ) {
          const params = new URLSearchParams();
          if (matchedCat) params.set('q', matchedCat.query);
          if (matchedCity) {
            const cityNormalized =
              matchedCity === 'bangalore' || matchedCity === 'ಬೆಂಗಳೂರು' || matchedCity === 'बेंगलुरु' || matchedCity === 'బెంగళూరు'
                ? 'Bengaluru'
                : matchedCity === 'mysore' || matchedCity === 'ಮೈಸೂರು'
                  ? 'Mysuru'
                  : matchedCity === 'हैदराबाद' || matchedCity === 'హైదరాబాద్'
                    ? 'Hyderabad'
                    : matchedCity;
            params.set('city', cityNormalized);
          }
          const qs = params.toString();
          navigate(qs ? `/find-jobs?${qs}` : '/find-jobs');
          const summary = [matchedCat?.query, params.get('city')].filter(Boolean).join(' ');
          finish(summary ? t('voice.navSearch', { query: summary }) : t('voice.navJobs'));
          return;
        }

        finish(t('voice.unknown'));
      }, 220);
    },
    [user, navigate, emitTabNav, speak, t],
  );

  const startListening = useCallback(() => {
    const Ctor = getSpeechRecognition();
    if (!Ctor) {
      setResponseText(t('voice.unsupported'));
      return;
    }
    stopListening();
    const recognition = new Ctor();
    recognition.lang = languageMeta.speechLocale;
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.onstart = () => {
      setStatus('listening');
      setResponseText('');
    };
    recognition.onresult = (event) => {
      const text = event.results?.[0]?.[0]?.transcript || '';
      if (text) {
        handleCommand(text);
      } else {
        setStatus('idle');
      }
    };
    recognition.onerror = () => {
      setStatus('idle');
    };
    recognition.onend = () => {
      recognitionRef.current = null;
      setStatus((prev) => (prev === 'listening' ? 'idle' : prev));
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      setStatus('idle');
    }
  }, [languageMeta.speechLocale, handleCommand, stopListening, t]);

  const handleClose = () => {
    stopListening();
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    setOpen(false);
  };

  const handleTypedSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!typedInput.trim()) return;
    const text = typedInput.trim();
    setTypedInput('');
    handleCommand(text);
  };

  const suggestions = [
    t('voice.sugHome'),
    t('voice.sugJobs'),
    t('voice.sugDash'),
    t('voice.sugApps'),
    t('voice.sugWages'),
    ...(user ? [t('voice.sugLogout')] : []),
  ];

  const langBadge: Record<LanguageCode, string> = {
    en: 'EN',
    kn: 'ಕನ್ನಡ',
    hi: 'हिन्दी',
    te: 'తెలుగు',
  };

  return (
    <div className="no-print fixed bottom-5 right-5 z-50 flex flex-col items-end gap-3">
      {open && (
        <div
          role="dialog"
          aria-label={t('voice.title')}
          className="w-[340px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-[#080B55]/15 bg-white shadow-2xl"
        >
          {/* Header */}
          <div className="flex items-center justify-between bg-[#080B55] px-4 py-3 text-white">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#FFC928] text-[#080B55]">
                <Sparkles className="h-4 w-4" />
              </div>
              <div>
                <p className="font-heading text-sm font-bold leading-tight">{t('voice.title')}</p>
                <p className="flex items-center gap-1 text-[11px] text-white/75">
                  <Globe className="h-3 w-3" /> {langBadge[lang]} • {languageMeta.speechLocale}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setTtsEnabled((v) => !v)}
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
          <div className="space-y-3 p-4">
            <div className="flex flex-col items-center rounded-xl bg-[#F5F6FA] px-4 py-4 text-center">
              <button
                type="button"
                onClick={status === 'listening' ? stopListening : startListening}
                disabled={!supported}
                className={`flex h-14 w-14 items-center justify-center rounded-full transition-all ${
                  status === 'listening'
                    ? 'animate-pulse bg-red-600 text-white shadow-lg'
                    : supported
                      ? 'bg-[#080B55] text-[#FFC928] shadow-md hover:bg-[#17165F]'
                      : 'cursor-not-allowed bg-slate-300 text-slate-500'
                }`}
                aria-label={status === 'listening' ? t('voice.stop') : t('voice.start')}
              >
                {status === 'listening' ? <MicOff className="h-6 w-6" /> : <Mic className="h-6 w-6" />}
              </button>
              <p className="mt-2.5 text-xs font-medium text-slate-700">
                {!supported
                  ? t('voice.unsupported')
                  : status === 'listening'
                    ? t('voice.listening')
                    : status === 'processing'
                      ? t('voice.processing')
                      : t('voice.idle')}
              </p>
              {status === 'listening' && (
                <button
                  type="button"
                  onClick={stopListening}
                  className="mt-2 rounded-lg border border-red-200 bg-white px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
                >
                  {t('voice.stop')}
                </button>
              )}
            </div>

            {transcript && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                <span className="font-semibold text-slate-500">{t('voice.recognized')}: </span>
                <span className="text-slate-800">{transcript}</span>
              </div>
            )}

            {responseText && (
              <div className="rounded-lg border border-[#FFC928]/60 bg-[#FFC928]/15 px-3 py-2 text-xs">
                <span className="font-semibold text-[#080B55]">{t('voice.response')}: </span>
                <span className="text-[#080B55]">{responseText}</span>
              </div>
            )}

            {/* Quick commands */}
            <div>
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                {t('voice.suggestions')}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {suggestions.map((cmd) => (
                  <button
                    key={cmd}
                    type="button"
                    onClick={() => handleCommand(cmd)}
                    className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-[#080B55] hover:border-[#080B55] hover:bg-[#F5F6FA]"
                  >
                    {cmd}
                  </button>
                ))}
              </div>
            </div>

            {/* Typed fallback */}
            <form onSubmit={handleTypedSubmit} className="flex items-center gap-2 pt-1">
              <input
                type="text"
                value={typedInput}
                onChange={(e) => setTypedInput(e.target.value)}
                placeholder={t('voice.placeholder')}
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#080B55] focus:outline-none"
              />
              <button
                type="submit"
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#080B55] text-[#FFC928] hover:bg-[#17165F]"
                aria-label={t('voice.send')}
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Floating Microphone Button */}
      <button
        type="button"
        onClick={() => (open ? handleClose() : setOpen(true))}
        aria-label={open ? t('voice.close') : t('voice.openLabel')}
        className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-[#FFC928] bg-[#080B55] text-[#FFC928] shadow-xl transition-transform hover:scale-105 focus:outline-none focus:ring-2 focus:ring-[#FFC928] focus:ring-offset-2"
      >
        {open ? <X className="h-6 w-6" /> : <Mic className="h-6 w-6" />}
      </button>
    </div>
  );
}
