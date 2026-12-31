import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import type { JobPosting, LanguageCode, TranslatedJobFields } from '../shared/types.ts';
import type { DatabaseState } from './store.ts';
import { saveStore } from './store.ts';

export const LANG_NAMES: Record<Exclude<LanguageCode, 'en'>, string> = {
  kn: 'Kannada (ಕನ್ನಡ)',
  hi: 'Hindi (हिन्दी)',
  te: 'Telugu (తెలుగు)',
  ta: 'Tamil (தமிழ்)',
  ml: 'Malayalam (മലയാളം)',
};

export const LANG_LOCALES: Record<LanguageCode, string> = {
  en: 'en-IN',
  kn: 'kn-IN',
  hi: 'hi-IN',
  te: 'te-IN',
  ta: 'ta-IN',
  ml: 'ml-IN',
};

let aiClient: GoogleGenAI | null = null;
let audioAiClient: GoogleGenAI | null = null;

export function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  if (!aiClient) {
    aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return aiClient;
}

// Dedicated v1beta client for TTS (gemini-3.8-flash-lite-tts) and transcription
export function getAudioAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  if (!audioAiClient) {
    audioAiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return audioAiClient;
}

function hashJobFields(job: JobPosting): string {
  const raw = JSON.stringify({
    v: 3,
    title: job.title,
    description: job.description,
    categoryName: job.categoryName,
    employerName: job.employerName,
    locationLabel: job.locationLabel,
    city: job.city,
    state: job.state || '',
    requiredSkills: job.requiredSkills,
    jobType: job.jobType,
    paymentFrequency: job.paymentFrequency,
    experienceRequired: job.experienceRequired || '',
    workingHours: job.workingHours || '',
    instructions: job.instructions || '',
  });
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
}

function hashTextItem(text: string, mode: 'name' | 'text' | 'mixed'): string {
  return crypto
    .createHash('sha256')
    .update(`v1:${mode}:${text}`)
    .digest('hex')
    .slice(0, 20);
}

export async function translateJobsForLang(
  store: DatabaseState,
  jobs: JobPosting[],
  targetLang: LanguageCode,
): Promise<{
  translations: Record<string, TranslatedJobFields>;
  cachedCount: number;
  translatedCount: number;
}> {
  if (targetLang === 'en') {
    const out: Record<string, TranslatedJobFields> = {};
    for (const j of jobs) {
      out[j.id] = {
        title: j.title,
        description: j.description,
        categoryName: j.categoryName,
        employerName: j.employerName,
        locationLabel: j.locationLabel,
        city: j.city,
        state: j.state,
        requiredSkills: j.requiredSkills,
        jobType: j.jobType,
        paymentFrequency: j.paymentFrequency,
        experienceRequired: j.experienceRequired,
        workingHours: j.workingHours,
        instructions: j.instructions,
      };
    }
    return { translations: out, cachedCount: jobs.length, translatedCount: 0 };
  }

  if (!store.jobTranslations) store.jobTranslations = {};

  const translations: Record<string, TranslatedJobFields> = {};
  const missing: Array<{ job: JobPosting; hash: string }> = [];
  let cachedCount = 0;

  for (const job of jobs) {
    const hash = hashJobFields(job);
    const cached = store.jobTranslations[job.id]?.[targetLang];
    if (cached && cached.hash === hash) {
      const { hash: _h, ...fields } = cached;
      translations[job.id] = fields;
      cachedCount += 1;
    } else {
      missing.push({ job, hash });
    }
  }

  if (missing.length === 0) {
    return { translations, cachedCount, translatedCount: 0 };
  }

  const ai = getAiClient();
  const targetLabel = LANG_NAMES[targetLang];

  // Process in batches of up to 8 jobs to keep latency low and JSON well-formed
  const BATCH_SIZE = 8;
  let translatedCount = 0;

  for (let i = 0; i < missing.length; i += BATCH_SIZE) {
    const batch = missing.slice(i, i + BATCH_SIZE);
    const payload = batch.map(({ job }) => ({
      id: job.id,
      categoryName: job.categoryName,
      employerName: job.employerName,
      title: job.title,
      description: job.description,
      locationLabel: job.locationLabel,
      city: job.city,
      state: job.state || '',
      requiredSkills: job.requiredSkills,
      jobType: job.jobType,
      paymentFrequency: job.paymentFrequency,
      experienceRequired: job.experienceRequired || '',
      workingHours: job.workingHours || '',
      instructions: job.instructions || '',
    }));

    const interaction = await ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      store: false,
      system_instruction: [
        `You are a professional Indian-language localization engine for WorkBridge (a daily wage job portal).`,
        `Convert every job record completely into natural, clear, accurate ${targetLabel}.`,
        `STRICT RULES:`,
        `1. TRANSLATE meaning completely for: categoryName, title, description, requiredSkills, jobType, paymentFrequency, experienceRequired (keep numbers clear), workingHours (localize AM/PM and days naturally, e.g. "ಬೆಳಿಗ್ಗೆ 8:00 - ಸಂಜೆ 5:00" in Kannada), and instructions.`,
        `2. TRANSLITERATE (preserve identity, do NOT literally translate) proper names into the ${targetLabel} script: employerName (company names like "Deccan Civil Works Pvt. Ltd." or "Kaveri Facility Services"), locationLabel (neighbourhoods/industrial belts), city, and state.`,
        `3. Translate any "(Demo)" tag naturally (e.g. "(ಡೆಮೊ)" / "(डेमो)" / "(డెమో)" / "(டெமோ)" / "(ഡെമോ)").`,
        `4. STRICT SCRIPT PURITY: Output ONLY ${targetLabel} script (plus digits/punctuation). NEVER mix words or letters from Devanagari/Hindi into Kannada/Telugu/Tamil/Malayalam (or vice versa), and do NOT leave English words except standard acronyms like CPVC, CCTV, ITI, or GPS.`,
        `5. Preserve each record's exact "id" string and return concise, readable wording.`,
      ].join('\n'),
      input: JSON.stringify(payload),
      generation_config: { thinking_level: 'minimal' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            items: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  categoryName: { type: 'string' },
                  employerName: { type: 'string' },
                  title: { type: 'string' },
                  description: { type: 'string' },
                  locationLabel: { type: 'string' },
                  city: { type: 'string' },
                  state: { type: 'string' },
                  requiredSkills: { type: 'array', items: { type: 'string' } },
                  jobType: { type: 'string' },
                  paymentFrequency: { type: 'string' },
                  experienceRequired: { type: 'string' },
                  workingHours: { type: 'string' },
                  instructions: { type: 'string' },
                },
                required: [
                  'id',
                  'categoryName',
                  'employerName',
                  'title',
                  'description',
                  'locationLabel',
                  'city',
                  'state',
                  'requiredSkills',
                  'jobType',
                  'paymentFrequency',
                  'experienceRequired',
                  'workingHours',
                ],
              },
            },
          },
          required: ['items'],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      throw new Error(`Translation service returned empty output for ${targetLabel}.`);
    }

    const parsed = JSON.parse(rawText) as {
      items?: Array<TranslatedJobFields & { id: string }>;
    };
    const items = parsed.items || [];

    for (const item of items) {
      const match = batch.find((b) => b.job.id === item.id);
      if (!match) continue;
      const clean: TranslatedJobFields = {
        categoryName: item.categoryName || match.job.categoryName,
        employerName: item.employerName || match.job.employerName,
        title: item.title || match.job.title,
        description: item.description || match.job.description,
        locationLabel: item.locationLabel || match.job.locationLabel,
        city: item.city || match.job.city,
        state: item.state || match.job.state,
        requiredSkills:
          Array.isArray(item.requiredSkills) && item.requiredSkills.length > 0
            ? item.requiredSkills
            : match.job.requiredSkills,
        jobType: item.jobType || match.job.jobType,
        paymentFrequency: item.paymentFrequency || match.job.paymentFrequency,
        experienceRequired: item.experienceRequired || match.job.experienceRequired,
        workingHours: item.workingHours || match.job.workingHours,
        instructions: item.instructions || match.job.instructions,
      };
      if (!store.jobTranslations[match.job.id]) {
        store.jobTranslations[match.job.id] = {};
      }
      store.jobTranslations[match.job.id][targetLang] = {
        ...clean,
        hash: match.hash,
      };
      translations[match.job.id] = clean;
      translatedCount += 1;
    }
  }

  if (translatedCount > 0) {
    saveStore();
  }

  return { translations, cachedCount, translatedCount };
}

export interface TextTranslationInput {
  key: string;
  text: string;
  mode?: 'name' | 'text' | 'mixed';
}

export async function translateTextsForLang(
  store: DatabaseState,
  items: TextTranslationInput[],
  targetLang: LanguageCode,
): Promise<{
  translations: Record<string, string>;
  cachedCount: number;
  translatedCount: number;
}> {
  const translations: Record<string, string> = {};
  if (targetLang === 'en' || items.length === 0) {
    for (const item of items) {
      translations[item.key] = item.text;
    }
    return { translations, cachedCount: items.length, translatedCount: 0 };
  }

  if (!store.textTranslations) store.textTranslations = {};
  const bucket = (store.textTranslations[targetLang] ||= {});

  let cachedCount = 0;
  const missingByHash = new Map<
    string,
    { hash: string; text: string; mode: 'name' | 'text' | 'mixed'; keys: string[] }
  >();

  for (const item of items) {
    const cleanText = String(item.text ?? '').trim();
    if (!cleanText || /^[\d\s.,:/\-₹%+()•·]+$/.test(cleanText)) {
      translations[item.key] = item.text;
      cachedCount += 1;
      continue;
    }
    const mode: 'name' | 'text' | 'mixed' = item.mode || 'mixed';
    const hash = hashTextItem(cleanText, mode);
    if (bucket[hash]) {
      translations[item.key] = bucket[hash];
      cachedCount += 1;
    } else {
      const existing = missingByHash.get(hash);
      if (existing) {
        existing.keys.push(item.key);
      } else {
        missingByHash.set(hash, { hash, text: cleanText, mode, keys: [item.key] });
      }
    }
  }

  const missing = Array.from(missingByHash.values());
  if (missing.length === 0) {
    return { translations, cachedCount, translatedCount: 0 };
  }

  const ai = getAiClient();
  const targetLabel = LANG_NAMES[targetLang];
  const BATCH_SIZE = 30;
  let translatedCount = 0;

  for (let i = 0; i < missing.length; i += BATCH_SIZE) {
    const batch = missing.slice(i, i + BATCH_SIZE);
    const payload = batch.map((entry, idx) => ({
      i: idx,
      mode: entry.mode,
      text: entry.text,
    }));

    const interaction = await ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      store: false,
      system_instruction: [
        `You are a professional Indian-language localization engine for WorkBridge.`,
        `Convert every entry into natural, accurate ${targetLabel} script.`,
        `Rules per "mode":`,
        `- "name": TRANSLITERATE personal names, company names, city names, and neighbourhood names into ${targetLabel} script while preserving their identity and meaning.`,
        `- "text": TRANSLATE descriptive text, job categories, headings, messages, skills, notifications, and replies accurately into ${targetLabel}.`,
        `- "mixed": Translate descriptive prose into ${targetLabel} and transliterate embedded proper names (people, businesses, cities) into ${targetLabel} script.`,
        `Keep numbers, ₹ symbols, emails, codes (like WRK-101, EMP-202, CMP-001), and URLs intact.`,
        `Translate "(Demo)" naturally into ${targetLabel}.`,
        `STRICT SCRIPT PURITY: Never leave normal English words untranslated and NEVER mix characters from another Indic script into ${targetLabel}.`,
        `Return every item's exact index "i" and converted string "value".`,
      ].join('\n'),
      input: JSON.stringify(payload),
      generation_config: { thinking_level: 'minimal' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            items: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  i: { type: 'integer' },
                  value: { type: 'string' },
                },
                required: ['i', 'value'],
              },
            },
          },
          required: ['items'],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      throw new Error(`Dynamic translation returned empty output for ${targetLabel}.`);
    }

    const parsed = JSON.parse(rawText) as {
      items?: Array<{ i: number; value: string }>;
    };
    const outItems = parsed.items || [];

    for (const out of outItems) {
      const entry = batch[out.i];
      if (!entry || typeof out.value !== 'string' || !out.value.trim()) continue;
      bucket[entry.hash] = out.value.trim();
      for (const k of entry.keys) {
        translations[k] = out.value.trim();
      }
      translatedCount += 1;
    }
  }

  if (translatedCount > 0) {
    saveStore();
  }

  return { translations, cachedCount, translatedCount };
}
