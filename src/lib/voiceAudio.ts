import type { LanguageCode } from '../../shared/types.ts';
import { apiFetch } from './api.ts';

export type AudioPlaybackState = 'idle' | 'loading' | 'playing' | 'paused';

const LANG_TO_LOCALE: Record<LanguageCode, string> = {
  en: 'en-IN',
  kn: 'kn-IN',
  hi: 'hi-IN',
  te: 'te-IN',
  ta: 'ta-IN',
  ml: 'ml-IN',
};

function base64ToWavUrl(base64: string, mimeType = 'audio/wav'): string {
  const binStr = atob(base64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i += 1) {
    bytes[i] = binStr.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  return URL.createObjectURL(blob);
}

function findBrowserVoice(lang: LanguageCode): SpeechSynthesisVoice | undefined {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return undefined;
  const targetLocale = LANG_TO_LOCALE[lang].toLowerCase();
  const prefix = targetLocale.split('-')[0];
  const voices = window.speechSynthesis.getVoices() || [];
  return (
    voices.find((v) => v.lang.toLowerCase() === targetLocale) ||
    voices.find((v) => v.lang.toLowerCase().startsWith(`${prefix}-`) || v.lang.toLowerCase() === prefix)
  );
}

export interface VoicePlayerCallbacks {
  onState: (state: AudioPlaybackState) => void;
  onError: (message: string) => void;
  onSource?: (source: 'server_tts' | 'browser_tts') => void;
}

/**
 * Unified multilingual audio player:
 * - Uses server-side Gemini TTS (audio/wav, gemini-3.8-flash-lite-tts) for all Indian
 *   languages (kn, hi, te, ta, ml) and whenever a matching browser voice is unavailable.
 * - Never silently falls back to an English voice for non-English text.
 * - Supports play, pause, resume, stop, replay, playbackRate, and volume.
 */
export class MultilingualVoicePlayer {
  private audio: HTMLAudioElement | null = null;
  private audioUrl: string | null = null;
  private usingBrowser = false;
  private callbacks: VoicePlayerCallbacks;
  private rate = 1;
  private volume = 1;
  private requestToken = 0;

  constructor(callbacks: VoicePlayerCallbacks) {
    this.callbacks = callbacks;
  }

  setRate(rate: number) {
    this.rate = rate;
    if (this.audio) this.audio.playbackRate = rate;
  }

  setVolume(volume: number) {
    this.volume = volume;
    if (this.audio) this.audio.volume = volume;
  }

  stop() {
    this.requestToken += 1;
    if (this.audio) {
      try {
        this.audio.pause();
        this.audio.currentTime = 0;
      } catch {
        // Ignore
      }
      this.audio.onplay = null;
      this.audio.onpause = null;
      this.audio.onended = null;
      this.audio.onerror = null;
      this.audio = null;
    }
    if (this.audioUrl) {
      URL.revokeObjectURL(this.audioUrl);
      this.audioUrl = null;
    }
    if (this.usingBrowser && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
    this.usingBrowser = false;
    this.callbacks.onState('idle');
  }

  pause() {
    if (this.audio) {
      this.audio.pause();
      this.callbacks.onState('paused');
    } else if (this.usingBrowser && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.pause();
        this.callbacks.onState('paused');
      } catch {
        this.stop();
      }
    }
  }

  resume() {
    if (this.audio) {
      this.audio
        .play()
        .then(() => this.callbacks.onState('playing'))
        .catch(() => this.callbacks.onError('Could not resume audio playback.'));
    } else if (this.usingBrowser && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.resume();
        this.callbacks.onState('playing');
      } catch {
        this.stop();
      }
    }
  }

  async speak(text: string, lang: LanguageCode): Promise<void> {
    this.stop();
    const myToken = ++this.requestToken;
    const cleanText = text.trim();
    if (!cleanText) return;

    this.callbacks.onError('');
    this.callbacks.onState('loading');

    // Always prefer high-quality server-side Gemini TTS for authentic Indian-language pronunciation
    try {
      const res = await apiFetch<{
        audioBase64: string;
        mimeType: string;
        language: string;
      }>('/api/voice/tts', {
        method: 'POST',
        body: JSON.stringify({ text: cleanText, targetLang: lang }),
      });

      if (myToken !== this.requestToken) return;

      const url = base64ToWavUrl(res.audioBase64, res.mimeType || 'audio/wav');
      const audio = new Audio(url);
      audio.playbackRate = this.rate;
      audio.volume = this.volume;

      audio.onplay = () => {
        if (myToken === this.requestToken) this.callbacks.onState('playing');
      };
      audio.onpause = () => {
        if (myToken === this.requestToken && !audio.ended && audio.currentTime > 0) {
          this.callbacks.onState('paused');
        }
      };
      audio.onended = () => {
        if (myToken === this.requestToken) {
          this.callbacks.onState('idle');
        }
      };
      audio.onerror = () => {
        if (myToken === this.requestToken) {
          this.callbacks.onError('Audio playback failed in this browser.');
          this.callbacks.onState('idle');
        }
      };

      this.audio = audio;
      this.audioUrl = url;
      this.usingBrowser = false;
      this.callbacks.onSource?.('server_tts');

      try {
        await audio.play();
      } catch {
        // Browser autoplay blocked — leave ready or inform user cleanly
        this.callbacks.onError('Click Play to start audio playback.');
        this.callbacks.onState('paused');
      }
      return;
    } catch (ttsErr) {
      if (myToken !== this.requestToken) return;

      // Only fall back to browser speechSynthesis if a REAL matching voice exists for this exact language
      const matchingVoice = findBrowserVoice(lang);
      if (matchingVoice && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(cleanText);
          utter.voice = matchingVoice;
          utter.lang = LANG_TO_LOCALE[lang];
          utter.rate = this.rate;
          utter.volume = this.volume;
          utter.onstart = () => {
            if (myToken === this.requestToken) this.callbacks.onState('playing');
          };
          utter.onpause = () => {
            if (myToken === this.requestToken) this.callbacks.onState('paused');
          };
          utter.onresume = () => {
            if (myToken === this.requestToken) this.callbacks.onState('playing');
          };
          utter.onend = () => {
            if (myToken === this.requestToken) {
              this.usingBrowser = false;
              this.callbacks.onState('idle');
            }
          };
          utter.onerror = () => {
            if (myToken === this.requestToken) {
              this.usingBrowser = false;
              this.callbacks.onError('Browser voice playback failed.');
              this.callbacks.onState('idle');
            }
          };
          this.usingBrowser = true;
          this.callbacks.onSource?.('browser_tts');
          window.speechSynthesis.speak(utter);
          return;
        } catch {
          // Fall through to explicit error
        }
      }

      // NEVER silently fall back to English for non-English languages
      this.callbacks.onError(
        ttsErr instanceof Error
          ? ttsErr.message
          : `No ${LANG_TO_LOCALE[lang]} voice is currently available.`,
      );
      this.callbacks.onState('idle');
    }
  }
}
