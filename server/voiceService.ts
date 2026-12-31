import crypto from 'node:crypto';
import type { LanguageCode, RoleSlug } from '../shared/types.ts';
import type { DatabaseState } from './store.ts';
import {
  getAiClient,
  getAudioAiClient,
  LANG_LOCALES,
  LANG_NAMES,
  translateJobsForLang,
} from './translator.ts';

// Bounded in-memory WAV cache for TTS clips so replay & repeated job explanations are instant
const MAX_TTS_CACHE = 80;
const ttsCache = new Map<string, { audioBase64: string; mimeType: string; language: string }>();

function cacheTts(key: string, val: { audioBase64: string; mimeType: string; language: string }) {
  if (ttsCache.size >= MAX_TTS_CACHE) {
    const oldestKey = ttsCache.keys().next().value;
    if (oldestKey) ttsCache.delete(oldestKey);
  }
  ttsCache.set(key, val);
}

const VOICE_STYLE_MAP: Record<LanguageCode, string> = {
  en: 'Warm, clear, helpful Indian assistant voice speaking at a natural pace',
  kn: 'Warm, clear, natural Kannada assistant voice, easy to understand',
  hi: 'Warm, clear, natural Hindi assistant voice, friendly and helpful',
  te: 'Warm, clear, natural Telugu assistant voice, easy to understand',
  ta: 'Warm, clear, natural Tamil assistant voice, easy to understand',
  ml: 'Warm, clear, natural Malayalam assistant voice, easy to understand',
};

export async function synthesizeSpeechWav(params: {
  text: string;
  targetLang: LanguageCode;
  voice?: string;
}): Promise<{
  audioBase64: string;
  mimeType: string;
  language: string;
  cached: boolean;
}> {
  const cleanText = params.text.trim().slice(0, 2800);
  if (!cleanText) {
    throw new Error('Speech text cannot be empty.');
  }
  const locale = LANG_LOCALES[params.targetLang] || 'en-IN';
  const voice = params.voice || 'Kore';
  const cacheKey = crypto
    .createHash('sha256')
    .update(`${locale}:${voice}:${cleanText}`)
    .digest('hex')
    .slice(0, 24);

  const hit = ttsCache.get(cacheKey);
  if (hit) {
    return { ...hit, cached: true };
  }

  const audioAi = getAudioAiClient();
  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.8-flash-lite-tts',
    input: [
      {
        type: 'text',
        text: cleanText,
        annotations: [
          {
            type: 'speech_metadata',
            style: VOICE_STYLE_MAP[params.targetLang] || VOICE_STYLE_MAP.en,
          },
        ],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [
        {
          language: locale,
          voice,
        },
      ],
    },
    store: false,
  });

  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error('Speech service returned empty audio output.');
  }

  const result = {
    audioBase64: audio.data,
    mimeType: audio.mime_type || 'audio/wav',
    language: locale,
  };
  cacheTts(cacheKey, result);
  return { ...result, cached: false };
}

export interface VoiceAction {
  type: 'none' | 'navigate' | 'search_jobs' | 'explain_job' | 'logout';
  path?: string;
  portal?: 'worker' | 'employer' | 'admin' | 'support' | 'verification';
  tab?: string;
  query?: string;
  city?: string;
}

export interface VoiceChatResult {
  reply: string;
  language: LanguageCode;
  action: VoiceAction;
}

export async function runVoiceAssistantChat(params: {
  store: DatabaseState;
  message: string;
  targetLang: LanguageCode;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  user?: { id: string; role: RoleSlug; activeRole: RoleSlug; fullName: string } | null;
  jobId?: string;
  pathname?: string;
}): Promise<VoiceChatResult> {
  const { store, message, targetLang, history, user, jobId, pathname } = params;
  const targetLabel =
    targetLang === 'en' ? 'English (Indian English)' : LANG_NAMES[targetLang];

  // Grounding: active public jobs
  const activeJobs = store.jobs.filter((j) => j.status === 'active');
  const activeJobIdToFocus =
    jobId ||
    (pathname && pathname.startsWith('/jobs/')
      ? pathname.slice('/jobs/'.length).split(/[/?#]/)[0]
      : undefined);

  const focusedJob = activeJobIdToFocus
    ? store.jobs.find((j) => j.id === activeJobIdToFocus)
    : undefined;

  // If focused job exists and non-English, include its pre-translated fields for maximum accuracy
  let focusedJobLocalized: Record<string, unknown> | null = null;
  if (focusedJob) {
    let localized: {
      title: string;
      employerName: string;
      categoryName: string;
      jobType: string;
      description: string;
      requiredSkills: string[];
      experienceRequired: string;
      paymentFrequency: string;
      locationLabel: string;
      city: string;
      state: string;
      workingHours: string;
      instructions: string;
    } = {
      title: focusedJob.title,
      employerName: focusedJob.employerName,
      categoryName: focusedJob.categoryName,
      jobType: focusedJob.jobType,
      description: focusedJob.description,
      requiredSkills: focusedJob.requiredSkills,
      experienceRequired: focusedJob.experienceRequired,
      paymentFrequency: focusedJob.paymentFrequency,
      locationLabel: focusedJob.locationLabel,
      city: focusedJob.city,
      state: focusedJob.state,
      workingHours: focusedJob.workingHours,
      instructions: focusedJob.instructions,
    };
    if (targetLang !== 'en') {
      try {
        const res = await translateJobsForLang(store, [focusedJob], targetLang);
        const f = res.translations[focusedJob.id];
        if (f) {
          localized = {
            title: f.title || focusedJob.title,
            employerName: f.employerName || focusedJob.employerName,
            categoryName: f.categoryName || focusedJob.categoryName,
            jobType: f.jobType || focusedJob.jobType,
            description: f.description || focusedJob.description,
            requiredSkills: f.requiredSkills?.length ? f.requiredSkills : focusedJob.requiredSkills,
            experienceRequired: f.experienceRequired || focusedJob.experienceRequired,
            paymentFrequency: f.paymentFrequency || focusedJob.paymentFrequency,
            locationLabel: f.locationLabel || focusedJob.locationLabel,
            city: f.city || focusedJob.city,
            state: f.state || focusedJob.state,
            workingHours: f.workingHours || focusedJob.workingHours,
            instructions: f.instructions || focusedJob.instructions,
          };
        }
      } catch {
        // Proceed with raw facts — model will still respond strictly in targetLang
      }
    }
    focusedJobLocalized = {
      id: focusedJob.id,
      ...localized,
      vacancies: focusedJob.vacancies,
      dailyWageINR: focusedJob.dailyWage,
      startDate: focusedJob.startDate,
      endDate: focusedJob.endDate,
      foodProvided: focusedJob.foodProvided,
      accommodationProvided: focusedJob.accommodationProvided,
      applicationDeadline: focusedJob.applicationDeadline,
      isUrgent: focusedJob.isUrgent,
      isBulk: focusedJob.isBulk,
    };
  }

  const jobSummaries = activeJobs.slice(0, 15).map((j) => ({
    id: j.id,
    title: j.title,
    employerName: j.employerName,
    categoryName: j.categoryName,
    city: j.city,
    locationLabel: j.locationLabel,
    dailyWageINR: j.dailyWage,
    paymentFrequency: j.paymentFrequency,
    vacancies: j.vacancies,
    workingHours: j.workingHours,
    jobType: j.jobType,
    foodProvided: j.foodProvided,
    accommodationProvided: j.accommodationProvided,
    isUrgent: j.isUrgent,
    distanceKm: j.distanceKm,
  }));

  // Role-authorized user context (strictly respects RBAC)
  let userContext: Record<string, unknown> = { authenticated: false };
  if (user) {
    const role = user.activeRole || user.role;
    const myNotifications = store.notifications
      .filter((n) => n.userId === user.id)
      .slice(0, 5)
      .map((n) => ({ title: n.title, message: n.message, read: n.isRead }));

    userContext = {
      authenticated: true,
      fullName: user.fullName,
      role,
      unreadNotifications: store.notifications.filter((n) => n.userId === user.id && !n.isRead).length,
      recentNotifications: myNotifications,
    };

    if (role === 'worker') {
      const myApps = store.applications.filter((a) => a.workerUserId === user.id);
      const myWages = store.wages.filter((w) => w.workerUserId === user.id);
      const myAtt = store.attendance.filter((a) => a.workerUserId === user.id);
      userContext.workerSummary = {
        totalApplications: myApps.length,
        applications: myApps.slice(0, 5).map((a) => {
          const j = store.jobs.find((x) => x.id === a.jobId);
          return { jobTitle: j?.title || a.jobId, status: a.status };
        }),
        daysPresent: myAtt.filter((a) => a.status === 'present' || a.status === 'approved').length,
        paidWagesINR: myWages.reduce((s, w) => s + w.paidAmount, 0),
        pendingWagesINR: myWages.reduce((s, w) => s + w.pendingAmount, 0),
      };
    } else if (role === 'employer') {
      const myJobs = store.jobs.filter((j) => j.employerUserId === user.id);
      userContext.employerSummary = {
        postedJobs: myJobs.length,
        activeJobs: myJobs.filter((j) => j.status === 'active').length,
        pendingVerificationJobs: myJobs.filter((j) => j.status === 'pending_verification' || j.status === 'under_review').length,
        applicationsReceived: store.applications.filter((a) => myJobs.some((j) => j.id === a.jobId)).length,
      };
    } else if (role === 'support_manager' || role === 'super_admin' || role === 'admin') {
      userContext.supportSummary = {
        totalTickets: store.complaints.length,
        openTickets: store.complaints.filter((c) => !['Resolved', 'Closed'].includes(c.status)).length,
      };
      if (role === 'super_admin' || role === 'admin') {
        userContext.platformSummary = {
          activeJobs: activeJobs.length,
          workers: store.users.filter((u) => u.role === 'worker').length,
          employers: store.users.filter((u) => u.role === 'employer').length,
        };
      }
    } else if (role === 'verification_manager') {
      userContext.verificationSummary = {
        pendingJobs: store.jobs.filter((j) => j.status === 'pending_verification' || j.status === 'under_review').length,
        pendingEmployers: store.employerProfiles.filter((e) => e.verificationStatus === 'pending').length,
      };
    }
  }

  const ai = getAiClient();
  const contextPayload = {
    currentPage: pathname || '/',
    focusedJob: focusedJobLocalized,
    activeJobsCount: activeJobs.length,
    availableJobs: jobSummaries,
    user: userContext,
    recentConversation: history.slice(-6),
    userMessage: message,
  };

  const interaction = await ai.interactions.create({
    model: 'gemini-3.5-flash-lite',
    store: false,
    generation_config: { thinking_level: 'minimal' },
    system_instruction: [
      `You are the WorkBridge multilingual conversational voice assistant.`,
      `LANGUAGE REQUIREMENT (MANDATORY): ALWAYS write your entire "reply" strictly in ${targetLabel}.`,
      targetLang !== 'en'
        ? `NEVER respond in English or mix English status words (like "Confirmed", "Pending", "Selected", "Under Review") or other Indic scripts when ${targetLabel} is selected! Output strictly in ${targetLabel} script only: translate every job title, description, skill, status, and work detail naturally into ${targetLabel}, and transliterate proper names (employer names, people's names, cities, locations) into the ${targetLabel} script.`
        : `Respond in clear, simple, friendly Indian English.`,
      `STYLE: Speak naturally like Google Assistant. Plain spoken sentences ONLY — NO markdown, NO asterisks, NO bullet points, NO emojis. Keep answers clear and thorough enough to answer the user's question directly (typically 2-5 short sentences, or a full clear explanation if asked to explain a job).`,
      `ACCURACY: Use ONLY the real WorkBridge database facts supplied below. NEVER invent fake jobs, wages, hours, or user records. If something is missing or unavailable, say so clearly in ${targetLabel}.`,
      `ROLE SECURITY: Never reveal admin/other users' private info. If an unauthenticated user asks for private applications/wages/profile, ask them politely to sign in.`,
      `NAVIGATION ACTIONS (optional "action" object):`,
      `- Set action.type="search_jobs" with optional query & city when the user explicitly asks to search/open job listings for a skill or city.`,
      `- Set action.type="explain_job" when on a job detail page and the user asks to hear/explain the full job.`,
      `- Set action.type="navigate" with path ("/", "/find-jobs", "/login", "/register", "/for-employers", "/contact", "/about", "/how-it-works", "/support-manager/login", "/verification-manager/login", "/admin-login") OR portal+tab (worker/employer/admin/support/verification) when the user explicitly wants to go to a page.`,
      `- Set action.type="logout" ONLY if the user explicitly asks to log out / sign out.`,
      `- Otherwise set action.type="none".`,
    ].join('\n'),
    input: JSON.stringify(contextPayload),
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          reply: { type: 'string' },
          action: {
            type: 'object',
            properties: {
              type: {
                type: 'string',
                enum: ['none', 'navigate', 'search_jobs', 'explain_job', 'logout'],
              },
              path: { type: 'string' },
              portal: {
                type: 'string',
                enum: ['worker', 'employer', 'admin', 'support', 'verification'],
              },
              tab: { type: 'string' },
              query: { type: 'string' },
              city: { type: 'string' },
            },
            required: ['type'],
          },
        },
        required: ['reply', 'action'],
      },
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error(`Voice assistant returned an empty response for ${targetLabel}.`);
  }

  const parsed = JSON.parse(rawText) as { reply?: string; action?: VoiceAction };
  if (!parsed.reply || !parsed.reply.trim()) {
    throw new Error(`Voice assistant could not generate a reply in ${targetLabel}.`);
  }

  return {
    reply: parsed.reply.trim(),
    language: targetLang,
    action: parsed.action || { type: 'none' },
  };
}
