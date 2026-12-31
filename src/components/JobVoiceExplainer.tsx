import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  FileText,
  Globe,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { JobPosting, LanguageCode, TranslatedJobFields } from '../../shared/types.ts';
import { useLanguage } from '../context/LanguageContext.tsx';
import { LANGUAGES } from '../i18n/translations.ts';
import { apiFetch } from '../lib/api.ts';
import { MultilingualVoicePlayer, type AudioPlaybackState } from '../lib/voiceAudio.ts';

function computeDurationDays(startDate?: string, endDate?: string): number | null {
  if (!startDate || !endDate) return null;
  const s = new Date(startDate);
  const e = new Date(endDate);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return null;
  const diff = Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1;
  return diff > 0 ? diff : null;
}

function formatReadableDate(iso: string | undefined, locale: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return d.toLocaleDateString(locale, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return d.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }
}

export function buildJobExplanationText(
  job: JobPosting,
  lang: LanguageCode,
  tr?: TranslatedJobFields,
): string {
  const locale = LANGUAGES.find((l) => l.code === lang)?.speechLocale || 'en-IN';
  const title = (tr?.title || job.title)?.trim() || null;
  const employer = (tr?.employerName || job.employerName)?.trim() || null;
  const category = (tr?.categoryName || job.categoryName)?.trim() || null;
  const jobType = (tr?.jobType || job.jobType)?.trim() || null;
  const description = (tr?.description || job.description)?.trim() || null;
  const skillsArr =
    tr?.requiredSkills && tr.requiredSkills.length > 0 ? tr.requiredSkills : job.requiredSkills;
  const skills =
    Array.isArray(skillsArr) && skillsArr.length > 0 ? skillsArr.join(', ') : null;
  const experience = (tr?.experienceRequired || job.experienceRequired)?.trim() || null;
  const vacancies = typeof job.vacancies === 'number' && job.vacancies > 0 ? job.vacancies : null;
  const wage = typeof job.dailyWage === 'number' && job.dailyWage > 0 ? job.dailyWage : null;
  const payFreq = (tr?.paymentFrequency || job.paymentFrequency)?.trim() || null;
  const locationParts = [
    tr?.locationLabel || job.locationLabel,
    tr?.city || job.city,
    tr?.state || job.state,
  ].filter((p): p is string => Boolean(p && p.trim()));
  const location = locationParts.length > 0 ? Array.from(new Set(locationParts)).join(', ') : null;
  const hours = (tr?.workingHours || job.workingHours)?.trim() || null;
  const start = formatReadableDate(job.startDate, locale);
  const end = formatReadableDate(job.endDate, locale);
  const durationDays = computeDurationDays(job.startDate, job.endDate);
  const instructions = (tr?.instructions || job.instructions)?.trim() || null;
  const deadline = formatReadableDate(job.applicationDeadline, locale);

  const lines: string[] = [];

  if (lang === 'kn') {
    lines.push('ನಮಸ್ಕಾರ! ಈ ಕೆಲಸದ ಸಂಪೂರ್ಣ ವಿವರಗಳನ್ನು ನಾನು ನಿಮಗೆ ಸರಳವಾಗಿ ವಿವರಿಸುತ್ತೇನೆ.');
    if (title) lines.push(`ಕೆಲಸದ ಹೆಸರು: ${title}.`);
    if (employer) lines.push(`ಉದ್ಯೋಗದಾತರು: ${employer}.`);
    if (category || jobType) {
      lines.push(`ಕೆಲಸದ ವಿಧ: ${[category, jobType].filter(Boolean).join(', ')}.`);
    }
    if (description) lines.push(`ಕೆಲಸದ ವಿವರ: ${description}`);
    if (skills) lines.push(`ಬೇಕಾದ ಕೌಶಲ್ಯಗಳು: ${skills}.`);
    if (experience) lines.push(`ಅನುಭವ: ${experience}.`);
    if (vacancies !== null) lines.push(`ಬೇಕಿರುವ ಕಾರ್ಮಿಕರ ಸಂಖ್ಯೆ: ${vacancies} ಮಂದಿ.`);
    if (wage !== null) {
      lines.push(`ದಿನಗೂಲಿ: ${wage} ರೂಪಾಯಿ${payFreq ? `. ಪಾವತಿ ವಿಧಾನ: ${payFreq}` : ''}.`);
    } else if (payFreq) {
      lines.push(`ಪಾವತಿ ವಿಧಾನ: ${payFreq}.`);
    }
    if (location) lines.push(`ಕೆಲಸದ ಸ್ಥಳ: ${location}.`);
    if (hours) lines.push(`ಕೆಲಸದ ಸಮಯ: ${hours}.`);
    if (start && end && durationDays) {
      lines.push(
        `ಈ ಕೆಲಸವು ${start} ರಂದು ಪ್ರಾರಂಭವಾಗಿ ${end} ವರೆಗೆ, ಒಟ್ಟು ${durationDays} ದಿನಗಳು ನಡೆಯುತ್ತದೆ.`,
      );
    } else if (start) {
      lines.push(`ಕೆಲಸ ಪ್ರಾರಂಭವಾಗುವ ದಿನಾಂಕ: ${start}.`);
    }
    lines.push(
      `ಊಟದ ಸೌಲಭ್ಯ: ${job.foodProvided ? 'ಲಭ್ಯವಿದೆ' : 'ಲಭ್ಯವಿಲ್ಲ'}. ವಸತಿ ಸೌಲಭ್ಯ: ${job.accommodationProvided ? 'ಲಭ್ಯವಿದೆ' : 'ಲಭ್ಯವಿಲ್ಲ'}.`,
    );
    if (instructions) lines.push(`ಹೆಚ್ಚುವರಿ ಸೂಚನೆಗಳು: ${instructions}`);
    if (deadline) lines.push(`ಅರ್ಜಿ ಸಲ್ಲಿಸಲು ಕೊನೆಯ ದಿನಾಂಕ: ${deadline}.`);
    lines.push(
      'ಈ ಕೆಲಸ ನಿಮಗೆ ಇಷ್ಟವಾಗಿದ್ದರೆ ಮತ್ತು ಅರ್ಹತೆ ಹೊಂದಿದ್ದರೆ, ಈಗ ಅರ್ಜಿ ಸಲ್ಲಿಸಿ ಬಟನ್ ಒತ್ತಿ ಅರ್ಜಿ ಸಲ್ಲಿಸಬಹುದು.',
    );
    return lines.join(' ');
  }

  if (lang === 'hi') {
    lines.push('नमस्ते! आइए मैं आपको इस काम की पूरी जानकारी आसान शब्दों में समझाता हूँ।');
    if (title) lines.push(`काम का नाम: ${title}।`);
    if (employer) lines.push(`नियोक्ता का नाम: ${employer}।`);
    if (category || jobType) {
      lines.push(`काम का प्रकार: ${[category, jobType].filter(Boolean).join(', ')}।`);
    }
    if (description) lines.push(`काम का विवरण: ${description}`);
    if (skills) lines.push(`आवश्यक कौशल: ${skills}।`);
    if (experience) lines.push(`आवश्यक अनुभव: ${experience}।`);
    if (vacancies !== null) lines.push(`कितने कामगार चाहिए: ${vacancies}।`);
    if (wage !== null) {
      lines.push(`दैनिक मजदूरी: ${wage} रुपये${payFreq ? `। भुगतान: ${payFreq}` : ''}।`);
    } else if (payFreq) {
      lines.push(`भुगतान का समय: ${payFreq}।`);
    }
    if (location) lines.push(`काम की जगह: ${location}।`);
    if (hours) lines.push(`काम के घंटे: ${hours}।`);
    if (start && end && durationDays) {
      lines.push(`यह काम ${start} से शुरू होकर ${end} तक कुल ${durationDays} दिनों के लिए है।`);
    } else if (start) {
      lines.push(`काम शुरू होने की तारीख: ${start}।`);
    }
    lines.push(
      `भोजन की सुविधा: ${job.foodProvided ? 'उपलब्ध है' : 'उपलब्ध नहीं है'}। रहने की सुविधा: ${job.accommodationProvided ? 'उपलब्ध है' : 'उपलब्ध नहीं है'}।`,
    );
    if (instructions) lines.push(`अतिरिक्त निर्देश: ${instructions}`);
    if (deadline) lines.push(`आवेदन की अंतिम तारीख: ${deadline}।`);
    lines.push('यदि आप इस काम के लिए इच्छुक हैं, तो अभी आवेदन करें बटन दबाकर आवेदन कर सकते हैं।');
    return lines.join(' ');
  }

  if (lang === 'te') {
    lines.push('నమస్కారం! ఈ పని పూర్తి వివరాలను నేను మీకు సులభంగా వివరిస్తాను.');
    if (title) lines.push(`పని పేరు: ${title}.`);
    if (employer) lines.push(`యజమాని పేరు: ${employer}.`);
    if (category || jobType) {
      lines.push(`పని రకం: ${[category, jobType].filter(Boolean).join(', ')}.`);
    }
    if (description) lines.push(`పని వివరణ: ${description}`);
    if (skills) lines.push(`అవసరమైన నైపుణ్యాలు: ${skills}.`);
    if (experience) lines.push(`అనుభవం: ${experience}.`);
    if (vacancies !== null) lines.push(`అవసరమైన కార్మికుల సంఖ్య: ${vacancies} మంది.`);
    if (wage !== null) {
      lines.push(`రోజువారీ వేతనం: ${wage} రూపాయలు${payFreq ? `. చెల్లింపు: ${payFreq}` : ''}.`);
    } else if (payFreq) {
      lines.push(`చెల్లింపు విధానం: ${payFreq}.`);
    }
    if (location) lines.push(`పని స్థలం: ${location}.`);
    if (hours) lines.push(`పని వేళలు: ${hours}.`);
    if (start && end && durationDays) {
      lines.push(`ఈ పని ${start} న ప్రారంభమై ${end} వరకు మొత్తం ${durationDays} రోజులు ఉంటుంది.`);
    } else if (start) {
      lines.push(`పని ప్రారంభ తేదీ: ${start}.`);
    }
    lines.push(
      `భోజన సౌకర్యం: ${job.foodProvided ? 'అందుబాటులో ఉంది' : 'అందుబాటులో లేదు'}. వసతి సౌకర్యం: ${job.accommodationProvided ? 'అందుబాటులో ఉంది' : 'అందుబాటులో లేదు'}.`,
    );
    if (instructions) lines.push(`అదనపు సూచనలు: ${instructions}`);
    if (deadline) lines.push(`దరఖాస్తుకు చివరి తేదీ: ${deadline}.`);
    lines.push(
      'మీరు ఈ పనికి ఆసక్తిగా ఉండి అర్హత కలిగి ఉంటే, ఇప్పుడే దరఖాస్తు చేయండి బటన్ నొక్కి దరఖాస్తు చేసుకోవచ్చు.',
    );
    return lines.join(' ');
  }

  if (lang === 'ta') {
    lines.push('வணக்கம்! இந்த வேலையின் முழு விவரங்களையும் எளிமையாக விளக்குகிறேன்.');
    if (title) lines.push(`வேலைப் பெயர்: ${title}.`);
    if (employer) lines.push(`முதலாளி: ${employer}.`);
    if (category || jobType) {
      lines.push(`வேலை வகை: ${[category, jobType].filter(Boolean).join(', ')}.`);
    }
    if (description) lines.push(`வேலை விவரம்: ${description}`);
    if (skills) lines.push(`தேவையான திறன்கள்: ${skills}.`);
    if (experience) lines.push(`அனுபவம்: ${experience}.`);
    if (vacancies !== null) lines.push(`தேவையான தொழிலாளர்கள்: ${vacancies} பேர்.`);
    if (wage !== null) {
      lines.push(`தினக்கூலி: ${wage} ரூபாய்${payFreq ? `. கொடுப்பனவு: ${payFreq}` : ''}.`);
    } else if (payFreq) {
      lines.push(`கொடுப்பனவு முறை: ${payFreq}.`);
    }
    if (location) lines.push(`வேலை இடம்: ${location}.`);
    if (hours) lines.push(`வேலை நேரம்: ${hours}.`);
    if (start && end && durationDays) {
      lines.push(
        `இந்த வேலை ${start} அன்று தொடங்கி ${end} வரை மொத்தம் ${durationDays} நாட்கள் நடைபெறும்.`,
      );
    } else if (start) {
      lines.push(`தொடக்கத் தேதி: ${start}.`);
    }
    lines.push(
      `உணவு வசதி: ${job.foodProvided ? 'உண்டு' : 'இல்லை'}. தங்குமிடம்: ${job.accommodationProvided ? 'உண்டு' : 'இல்லை'}.`,
    );
    if (instructions) lines.push(`கூடுதல் குறிப்புகள்: ${instructions}`);
    if (deadline) lines.push(`விண்ணப்பிக்க கடைசி தேதி: ${deadline}.`);
    lines.push('நீங்கள் விருப்பப்பட்டால் இப்போது விண்ணப்பிக்கவும் பொத்தானை அழுத்தி விண்ணப்பிக்கலாம்.');
    return lines.join(' ');
  }

  if (lang === 'ml') {
    lines.push('നമസ്കാരം! ഈ ജോലിയുടെ പൂർണ്ണ വിവരങ്ങൾ ലളിതമായി വിശദീകരിക്കാം.');
    if (title) lines.push(`ജോലിയുടെ പേര്: ${title}.`);
    if (employer) lines.push(`തൊഴിലുടമ: ${employer}.`);
    if (category || jobType) {
      lines.push(`ജോലി തരം: ${[category, jobType].filter(Boolean).join(', ')}.`);
    }
    if (description) lines.push(`ജോലി വിവരണം: ${description}`);
    if (skills) lines.push(`ആവശ്യമായ കഴിവുകൾ: ${skills}.`);
    if (experience) lines.push(`പരിചയം: ${experience}.`);
    if (vacancies !== null) lines.push(`ആവശ്യമായ തൊഴിലാളികൾ: ${vacancies} പേർ.`);
    if (wage !== null) {
      lines.push(`ദിവസവേതനം: ${wage} രൂപ${payFreq ? `. പേയ്മെന്റ്: ${payFreq}` : ''}.`);
    } else if (payFreq) {
      lines.push(`പേയ്മെന്റ് രീതി: ${payFreq}.`);
    }
    if (location) lines.push(`ജോലി സ്ഥലം: ${location}.`);
    if (hours) lines.push(`ജോലി സമയം: ${hours}.`);
    if (start && end && durationDays) {
      lines.push(`ഈ ജോലി ${start} മുതൽ ${end} വരെ ആകെ ${durationDays} ദിവസം നീണ്ടുനിൽക്കും.`);
    } else if (start) {
      lines.push(`ആരംഭ തീയതി: ${start}.`);
    }
    lines.push(
      `ഭക്ഷണം: ${job.foodProvided ? 'ലഭ്യമാണ്' : 'ലഭ്യമല്ല'}. താമസം: ${job.accommodationProvided ? 'ലഭ്യമാണ്' : 'ലഭ്യമല്ല'}.`,
    );
    if (instructions) lines.push(`കൂടുതൽ നിർദ്ദേശങ്ങൾ: ${instructions}`);
    if (deadline) lines.push(`അപേക്ഷിക്കാനുള്ള അവസാന തീയതി: ${deadline}.`);
    lines.push('താൽപ്പര്യമുണ്ടെങ്കിൽ ഇപ്പോൾ അപേക്ഷിക്കുക ബട്ടൺ അമർത്തി അപേക്ഷിക്കാം.');
    return lines.join(' ');
  }

  // English (default)
  lines.push('Hello! Let me explain this job for you.');
  if (title) lines.push(`Job title: ${title}.`);
  if (employer) lines.push(`Employer: ${employer}.`);
  if (category || jobType) {
    lines.push(`Type of work: ${[category, jobType].filter(Boolean).join(', ')}.`);
  }
  if (description) lines.push(`Work details: ${description}`);
  if (skills) lines.push(`Required skills: ${skills}.`);
  if (experience) lines.push(`Experience needed: ${experience}.`);
  if (vacancies !== null) {
    lines.push(`The employer needs ${vacancies} worker${vacancies === 1 ? '' : 's'}.`);
  }
  if (wage !== null) {
    lines.push(`The daily wage is ${wage} rupees${payFreq ? `, paid ${payFreq}` : ''}.`);
  } else if (payFreq) {
    lines.push(`Payment frequency: ${payFreq}.`);
  }
  if (location) lines.push(`Location: ${location}.`);
  if (hours) lines.push(`Working hours are ${hours}.`);
  if (start && end && durationDays) {
    lines.push(
      `The job starts on ${start} and continues until ${end} for ${durationDays} day${durationDays === 1 ? '' : 's'}.`,
    );
  } else if (start) {
    lines.push(`Start date: ${start}.`);
  }
  lines.push(
    `Food is ${job.foodProvided ? 'provided' : 'not provided'}, and accommodation is ${job.accommodationProvided ? 'available' : 'not available'}.`,
  );
  if (instructions) lines.push(`Additional requirements: ${instructions}`);
  if (deadline) lines.push(`Application deadline: ${deadline}.`);
  lines.push(
    'If you are interested and meet the requirements, you can apply for this job using the Apply Now button.',
  );
  return lines.join(' ');
}

export function JobVoiceExplainer({
  job,
  translatedJob,
  autoPlay = false,
  compact = false,
}: {
  job: JobPosting;
  translatedJob?: TranslatedJobFields;
  autoPlay?: boolean;
  compact?: boolean;
}) {
  const { lang, setLang, languages, t } = useLanguage();
  const [playbackState, setPlaybackState] = useState<AudioPlaybackState>('idle');
  const [rate, setRate] = useState(1);
  const [volume, setVolume] = useState(1);
  const [showScript, setShowScript] = useState(true);
  const [voiceError, setVoiceError] = useState('');
  const [fetchedTr, setFetchedTr] = useState<TranslatedJobFields | undefined>(undefined);
  const [translating, setTranslating] = useState(false);

  const playerRef = useRef<MultilingualVoicePlayer | null>(null);
  const hasAutoPlayedRef = useRef(false);

  if (!playerRef.current) {
    playerRef.current = new MultilingualVoicePlayer({
      onState: setPlaybackState,
      onError: setVoiceError,
    });
  }

  // Always ensure we have the genuine translated job fields when lang !== 'en'
  const activeTr = lang === 'en' ? undefined : translatedJob || fetchedTr;

  const ensureJobTranslation = useCallback(async (): Promise<TranslatedJobFields | undefined> => {
    if (lang === 'en') return undefined;
    if (translatedJob) return translatedJob;
    setTranslating(true);
    setVoiceError('');
    try {
      const res = await apiFetch<{ translations: Record<string, TranslatedJobFields> }>(
        '/api/jobs/translate',
        {
          method: 'POST',
          body: JSON.stringify({ targetLang: lang, jobIds: [job.id] }),
        },
      );
      const tr = res.translations?.[job.id];
      if (!tr) {
        throw new Error('Could not translate job details into the selected language.');
      }
      setFetchedTr(tr);
      return tr;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to translate job details right now.';
      setVoiceError(msg);
      return undefined;
    } finally {
      setTranslating(false);
    }
  }, [lang, job.id, translatedJob]);

  useEffect(() => {
    setFetchedTr(undefined);
    if (lang !== 'en' && !translatedJob) {
      void ensureJobTranslation();
    }
  }, [lang, job.id, translatedJob, ensureJobTranslation]);

  const scriptText = useMemo(
    () => buildJobExplanationText(job, lang, activeTr),
    [job, lang, activeTr],
  );

  // Sync rate & volume live
  useEffect(() => {
    playerRef.current?.setRate(rate);
  }, [rate]);
  useEffect(() => {
    playerRef.current?.setVolume(volume);
  }, [volume]);

  const stopSpeech = useCallback(() => {
    playerRef.current?.stop();
  }, []);

  // Stop speech when unmounting or changing job
  useEffect(() => {
    return () => {
      playerRef.current?.stop();
    };
  }, [job.id]);

  // Stop audio immediately when global language changes
  const prevLangRef = useRef(lang);
  useEffect(() => {
    if (prevLangRef.current !== lang) {
      prevLangRef.current = lang;
      setVoiceError('');
      playerRef.current?.stop();
    }
  }, [lang]);

  const playSpeech = useCallback(async () => {
    setVoiceError('');
    let trToUse = activeTr;
    if (lang !== 'en' && !trToUse) {
      trToUse = await ensureJobTranslation();
      if (!trToUse) {
        // NEVER read untranslated English job text when another language is selected!
        return;
      }
    }
    const textToSpeak = buildJobExplanationText(job, lang, trToUse);
    playerRef.current?.setRate(rate);
    playerRef.current?.setVolume(volume);
    await playerRef.current?.speak(textToSpeak, lang);
  }, [activeTr, lang, ensureJobTranslation, job, rate, volume]);

  // Allow VoiceAssistant ("Explain this job") to trigger playback directly
  useEffect(() => {
    const onExplainEvent = () => {
      void playSpeech();
    };
    window.addEventListener('wb:explain-job', onExplainEvent);
    return () => window.removeEventListener('wb:explain-job', onExplainEvent);
  }, [playSpeech]);

  useEffect(() => {
    if (autoPlay && !hasAutoPlayedRef.current) {
      hasAutoPlayedRef.current = true;
      void playSpeech();
    }
  }, [autoPlay, playSpeech]);

  const handlePause = () => playerRef.current?.pause();
  const handleResume = () => playerRef.current?.resume();

  const busy = translating || playbackState === 'loading';
  const langLabel = languages.find((l) => l.code === lang)?.nativeLabel || 'English';

  return (
    <div
      className={`rounded-2xl border-2 border-[#080B55]/15 bg-[#F8F9FD] overflow-hidden ${
        compact ? 'p-4' : 'p-5'
      } space-y-4`}
      aria-label={t('jobVoice.title')}
    >
      {/* Top Bar: Title + Primary Explain Button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors ${
              playbackState === 'playing'
                ? 'bg-[#FFC928] text-[#080B55] animate-pulse'
                : 'bg-[#080B55] text-[#FFC928]'
            }`}
          >
            {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <Volume2 className="w-5 h-5" />}
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold text-[#080B55] leading-snug">
              {t('jobVoice.title')}
            </h2>
            <p className="text-xs text-[#4B5563]">
              {translating
                ? t('jobCard.translating')
                : playbackState === 'loading'
                  ? `Preparing ${langLabel} audio...`
                  : playbackState === 'playing'
                    ? t('jobVoice.speaking')
                    : playbackState === 'paused'
                      ? t('jobVoice.paused')
                      : t('jobVoice.subtitle')}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={
            playbackState === 'playing'
              ? handlePause
              : playbackState === 'paused'
                ? handleResume
                : () => void playSpeech()
          }
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#FFC928] px-5 py-2.5 text-sm font-bold text-[#080B55] hover:bg-[#F0B810] disabled:opacity-65 transition-colors shadow-sm shrink-0"
        >
          {busy ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" /> {t('jobCard.translating')}
            </>
          ) : playbackState === 'playing' ? (
            <>
              <Pause className="w-4 h-4" /> {t('jobVoice.pause')}
            </>
          ) : playbackState === 'paused' ? (
            <>
              <Play className="w-4 h-4" /> {t('jobVoice.resume')}
            </>
          ) : (
            <>
              <Volume2 className="w-4 h-4" /> {t('jobVoice.listenBtn')}
            </>
          )}
        </button>
      </div>

      {/* Explicit error notice (never silently reads English instead) */}
      {voiceError && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{voiceError}</span>
        </div>
      )}

      {/* Playback Controls Row */}
      <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[#E5E7EB]">
        <button
          type="button"
          disabled={busy}
          onClick={() => void playSpeech()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#080B55] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#17165F] disabled:opacity-55"
        >
          <Play className="w-3.5 h-3.5" /> {t('jobVoice.play')}
        </button>
        {playbackState === 'playing' ? (
          <button
            type="button"
            onClick={handlePause}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#080B55]/25 bg-white px-3 py-1.5 text-xs font-semibold text-[#080B55] hover:bg-[#EEF2FF]"
          >
            <Pause className="w-3.5 h-3.5" /> {t('jobVoice.pause')}
          </button>
        ) : (
          <button
            type="button"
            onClick={handleResume}
            disabled={playbackState !== 'paused'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-semibold text-[#080B55] hover:bg-[#EEF2FF] disabled:opacity-45"
          >
            <Play className="w-3.5 h-3.5" /> {t('jobVoice.resume')}
          </button>
        )}
        <button
          type="button"
          onClick={stopSpeech}
          disabled={playbackState === 'idle'}
          className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-45"
        >
          <Square className="w-3.5 h-3.5" /> {t('jobVoice.stop')}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            stopSpeech();
            setTimeout(() => void playSpeech(), 60);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-semibold text-[#080B55] hover:bg-[#EEF2FF] disabled:opacity-55"
        >
          <RotateCcw className="w-3.5 h-3.5" /> {t('jobVoice.replay')}
        </button>

        {/* Speaking Language Selector (updates global app language too) */}
        <label className="ml-auto inline-flex items-center gap-1.5 text-xs font-medium text-[#080B55]">
          <Globe className="w-3.5 h-3.5 shrink-0" />
          <select
            aria-label={t('language')}
            value={lang}
            onChange={(e) => {
              stopSpeech();
              setLang(e.target.value as LanguageCode);
            }}
            className="rounded-lg border border-[#CBD5E1] bg-white px-2 py-1 text-xs font-semibold text-[#080B55] focus:border-[#080B55] focus:outline-none"
          >
            {languages.map((opt) => (
              <option key={opt.code} value={opt.code}>
                {opt.nativeLabel}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Speed & Volume Sliders */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1 text-xs">
        <label className="flex items-center gap-3">
          <span className="font-semibold text-[#374151] whitespace-nowrap min-w-[78px]">
            {t('jobVoice.speed')}:{' '}
            <span className="font-mono text-[#080B55]">{rate.toFixed(2)}x</span>
          </span>
          <input
            type="range"
            min={0.65}
            max={1.5}
            step={0.05}
            value={rate}
            onChange={(e) => setRate(Number(e.target.value))}
            className="flex-1 accent-[#080B55]"
            aria-label={t('jobVoice.speed')}
          />
        </label>
        <label className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1 font-semibold text-[#374151] whitespace-nowrap min-w-[78px]">
            {volume === 0 ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            {t('jobVoice.volume')}:{' '}
            <span className="font-mono text-[#080B55]">{Math.round(volume * 100)}%</span>
          </span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.1}
            value={volume}
            onChange={(e) => setVolume(Number(e.target.value))}
            className="flex-1 accent-[#080B55]"
            aria-label={t('jobVoice.volume')}
          />
        </label>
      </div>

      {/* Toggleable readable transcript of exact spoken explanation */}
      <div className="border-t border-[#E5E7EB] pt-3">
        <button
          type="button"
          onClick={() => setShowScript((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#17165F] hover:text-[#080B55]"
        >
          <FileText className="w-3.5 h-3.5" />
          {showScript ? t('jobVoice.hideText') : t('jobVoice.showText')}
        </button>
        {showScript && (
          <p className="mt-2 rounded-xl border border-[#E5E7EB] bg-white p-3.5 text-xs sm:text-sm leading-relaxed text-[#374151]">
            {translating ? t('jobCard.translating') : scriptText}
          </p>
        )}
      </div>
    </div>
  );
}
