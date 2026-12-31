import crypto from 'node:crypto';
import express, { type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import {
  addAuditLog,
  ALL_ACTIONS,
  ALL_MODULES,
  bumpTokenVersion,
  canSuperAdminHandleComplaint,
  computeWorkerProfileCompletion,
  enrichJob,
  ensureEmployerProfile,
  ensureWorkerProfile,
  getAvailableRoles,
  getStore,
  hashPassword,
  hasPermission,
  isAdminRole,
  isSuperAdminReady,
  makeId,
  recalculateWorkerWage,
  recordLoginActivity,
  sanitizeComplaintForUser,
  saveStore,
  signSessionToken,
  syncBulkCounts,
  toPublicUser,
  verifyPassword,
  verifySessionToken,
  type StoredUser,
} from './store.ts';
import type {
  ActionKey,
  ApplicationStatus,
  ComplaintCategory,
  ComplaintStatus,
  EscalationSeverity,
  LanguageCode,
  ModuleKey,
  PermissionMap,
  RoleSlug,
  SupportAttachment,
  SupportMessage,
} from '../shared/types.ts';
import { getDemoAccountInfos, isDemoModeEnabled } from './seedDemo.ts';
import { translateJobsForLang, translateTextsForLang } from './translator.ts';
import { runVoiceAssistantChat, synthesizeSpeechWav } from './voiceService.ts';

const ALLOWED_ATTACHMENT_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
  'text/plain',
]);
const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024; // 2 MB

const attachmentSchema = z.object({
  fileName: z.string().trim().min(1).max(160),
  mimeType: z.string().trim().max(100),
  sizeBytes: z.number().int().min(1).max(MAX_ATTACHMENT_BYTES),
  dataUrl: z.string().max(3_200_000).optional(),
});

function sanitizeAttachments(raw?: Array<z.infer<typeof attachmentSchema>>): {
  valid: SupportAttachment[];
  error?: string;
} {
  if (!raw || raw.length === 0) return { valid: [] };
  if (raw.length > 3) return { valid: [], error: 'Maximum 3 attachments allowed per message.' };
  const out: SupportAttachment[] = [];
  for (const att of raw) {
    if (!ALLOWED_ATTACHMENT_TYPES.has(att.mimeType)) {
      return { valid: [], error: `Unsupported file type: ${att.mimeType}. Allowed: PNG, JPG, WEBP, PDF, TXT.` };
    }
    if (att.dataUrl && !att.dataUrl.startsWith(`data:${att.mimeType};base64,`)) {
      return { valid: [], error: 'Invalid attachment encoding.' };
    }
    out.push({
      id: makeId('attf'),
      fileName: att.fileName.replace(/[^\w.\-() ]+/g, '_'),
      mimeType: att.mimeType,
      sizeBytes: att.sizeBytes,
      dataUrl: att.dataUrl,
      uploadedAt: new Date().toISOString(),
    });
  }
  return { valid: out };
}

function maybeActivateJobSideEffects(
  store: ReturnType<typeof getStore>,
  job: ReturnType<typeof getStore>['jobs'][number],
) {
  if (job.isUrgent && !store.urgentRequests.some((u) => u.jobId === job.id)) {
    const matchedWorkers = store.workerProfiles.filter(
      (w) => w.primaryCategoryId === job.categoryId || w.city.toLowerCase() === job.city.toLowerCase(),
    );
    store.urgentRequests.unshift({
      id: makeId('urg'),
      jobId: job.id,
      employerUserId: job.employerUserId,
      jobTitle: job.title,
      employerName: job.employerName,
      city: job.city,
      dailyWage: job.dailyWage,
      workersRequired: job.vacancies,
      workersNotified: Math.max(matchedWorkers.length, 4),
      applicationsReceived: 0,
      workersConfirmed: 0,
      joiningDate: job.startDate,
      workingHours: job.workingHours,
      urgencyLevel: job.urgencyLevel || 'High',
      requiredSkills: job.requiredSkills,
      status: 'open',
      createdAt: new Date().toISOString(),
    });
    for (const w of matchedWorkers) {
      store.notifications.unshift({
        id: makeId('not'),
        userId: w.userId,
        title: `Urgent Opening: ${job.title}`,
        message: `${job.employerName} needs ${job.vacancies} workers in ${job.city} at ₹${job.dailyWage}/day.`,
        category: 'Urgent Job Alert',
        channel: 'in_app',
        isRead: false,
        createdAt: new Date().toISOString(),
      });
    }
  }
  if (job.isBulk && !store.bulkRequests.some((b) => b.jobId === job.id)) {
    store.bulkRequests.unshift({
      id: makeId('blk'),
      jobId: job.id,
      employerUserId: job.employerUserId,
      jobTitle: job.title,
      employerName: job.employerName,
      city: job.city,
      dailyWage: job.dailyWage,
      workersRequired: job.vacancies,
      workersNotified: Math.min(job.vacancies + 10, store.workerProfiles.length * 4),
      applicationsReceived: 0,
      workersSelected: 0,
      workersConfirmed: 0,
      remainingVacancies: job.vacancies,
      status: 'open',
      createdAt: new Date().toISOString(),
    });
  }
}

function optionalUserFromHeader(req: Request): { user: StoredUser; activeRole: RoleSlug } | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const payload = verifySessionToken(header.slice('Bearer '.length).trim());
  if (!payload) return null;
  const store = getStore();
  const user = store.users.find((u) => u.id === payload.sub);
  if (!user || user.accountStatus !== 'active') return null;
  const currentVersion = typeof user.tokenVersion === 'number' ? user.tokenVersion : 1;
  if (payload.tv !== currentVersion) return null;
  const allowedRoles = getAvailableRoles(user);
  return {
    user,
    activeRole: allowedRoles.includes(payload.activeRole) ? payload.activeRole : user.role,
  };
}

interface AuthedRequest extends Request {
  user?: StoredUser;
  activeRole?: RoleSlug;
}

function csvCell(value: unknown): string {
  const text = String(value ?? '');
  return `"${text.replace(/"/g, '""')}"`;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }
  const store = getStore();
  const user = store.users.find((u) => u.id === payload.sub);
  if (!user || user.accountStatus !== 'active') {
    res.status(403).json({ error: 'Your account is not active or access has been revoked. Contact support.' });
    return;
  }
  const currentVersion = typeof user.tokenVersion === 'number' ? user.tokenVersion : 1;
  if (payload.tv !== currentVersion) {
    res.status(401).json({ error: 'Your session has been revoked. Please sign in again.' });
    return;
  }
  const allowedRoles = getAvailableRoles(user);
  req.user = user;
  req.activeRole = allowedRoles.includes(payload.activeRole) ? payload.activeRole : user.role;
  next();
}

function requireRole(...allowedRoles: RoleSlug[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const effectiveRole = req.activeRole || req.user?.role;
    if (!req.user || !effectiveRole || !allowedRoles.includes(effectiveRole)) {
      res.status(403).json({ error: 'You do not have access to this workspace.' });
      return;
    }
    next();
  };
}

function requirePermission(moduleKey: ModuleKey, action: ActionKey) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const effectiveRole = req.activeRole || req.user?.role;
    if (!req.user || !effectiveRole || !isAdminRole(effectiveRole)) {
      res.status(403).json({ error: 'Administrative access required.' });
      return;
    }
    if (!hasPermission(req.user.role, moduleKey, action)) {
      res.status(403).json({
        error: `Permission denied: ${moduleKey}.${action} is not granted for your role.`,
      });
      return;
    }
    next();
  };
}

export function createApiRouter(): express.Router {
  const router = express.Router();

  // ---------------- AUTH & BOOTSTRAP ----------------

  router.get('/auth/status', (_req, res) => {
    const status = isSuperAdminReady();
    res.json({
      adminSetupRequired: !status.hasEnvPassword && !status.adminClaimed && !status.superAdminExists,
      hasEnvPassword: status.hasEnvPassword,
      otpDemoMode: getStore().settings.otpDemoMode,
    });
  });

  // One-time Super Admin claim route (atomic, locks immediately once claimed or when env secret is set)
  router.post('/auth/bootstrap-admin', (req, res) => {
    const status = isSuperAdminReady();
    if (status.hasEnvPassword || status.adminClaimed || status.superAdminExists) {
      res.status(409).json({
        error: 'Super Admin setup is already locked. Sign in with your credentials.',
      });
      return;
    }

    const schema = z.object({
      fullName: z.string().trim().min(2).max(120),
      email: z.string().trim().email().max(191),
      mobile: z.string().trim().min(8).max(16),
      password: z.string().min(8).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please complete all fields (password min 8 characters).' });
      return;
    }

    const store = getStore();
    const emailLower = parsed.data.email.toLowerCase();
    if (store.users.some((u) => u.email.toLowerCase() === emailLower)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const user: StoredUser = {
      id: makeId('usr_sa'),
      fullName: parsed.data.fullName,
      email: emailLower,
      mobile: parsed.data.mobile,
      role: 'super_admin',
      accountStatus: 'active',
      emailVerified: true,
      mobileVerified: true,
      createdAt: new Date().toISOString(),
      passwordHash: hashPassword(parsed.data.password),
      tokenVersion: 1,
      preferredLanguage: 'en',
      allowedPortalRoles: ['worker', 'employer'],
    };
    recordLoginActivity(user, 'admin', 'Initial Super Admin claimed');
    store.users.push(user);
    store.adminClaimed = true;
    addAuditLog(user, 'SUPER_ADMIN_CLAIMED', 'user', 'Initial Super Admin account configured.', user.id);
    saveStore();

    const token = signSessionToken(user.id, user.role, user.role, user.tokenVersion);
    res.status(201).json({ token, user: toPublicUser(user, user.role) });
  });

  router.post('/auth/register', (req, res) => {
    const schema = z.object({
      role: z.enum(['worker', 'employer']),
      fullName: z.string().trim().min(2).max(120),
      mobile: z.string().trim().min(8).max(16),
      email: z.string().trim().email().max(191),
      password: z.string().min(6).max(128),
      city: z.string().trim().min(2).max(100),
      state: z.string().trim().min(2).max(100).optional(),
      pinCode: z.string().trim().max(12).optional(),
      preferredCategoryId: z.string().trim().optional(),
      businessName: z.string().trim().max(180).optional(),
      businessCategory: z.string().trim().max(120).optional(),
      address: z.string().trim().max(240).optional(),
      otpConfirmed: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please fill all required fields correctly.' });
      return;
    }

    const store = getStore();
    const emailLower = parsed.data.email.toLowerCase();
    if (
      store.users.some(
        (u) => u.email.toLowerCase() === emailLower || u.mobile === parsed.data.mobile,
      )
    ) {
      res.status(409).json({ error: 'An account with this email or mobile number already exists.' });
      return;
    }

    const userId = makeId(parsed.data.role === 'worker' ? 'usr_w' : 'usr_e');
    const user: StoredUser = {
      id: userId,
      fullName: parsed.data.fullName,
      email: emailLower,
      mobile: parsed.data.mobile,
      role: parsed.data.role,
      accountStatus: 'active',
      emailVerified: false,
      mobileVerified: Boolean(parsed.data.otpConfirmed),
      createdAt: new Date().toISOString(),
      passwordHash: hashPassword(parsed.data.password),
      tokenVersion: 1,
      preferredLanguage: 'en',
    };
    recordLoginActivity(user, 'public', 'Registered account');
    store.users.push(user);

    if (parsed.data.role === 'worker') {
      const catId =
        parsed.data.preferredCategoryId &&
        store.categories.some((c) => c.id === parsed.data.preferredCategoryId)
          ? parsed.data.preferredCategoryId
          : store.categories[0]?.id || 'cat_helper';
      store.workerProfiles.push({
        userId,
        workerCode: `WB-WRK-${Math.floor(1100 + Math.random() * 8800)}`,
        dateOfBirth: '',
        gender: '',
        address: parsed.data.address || '',
        city: parsed.data.city,
        state: parsed.data.state || 'Karnataka',
        pinCode: parsed.data.pinCode || '',
        preferredLocations: [parsed.data.city],
        primaryCategoryId: catId,
        categoryIds: [catId],
        skills: [],
        experienceYears: 1,
        expectedDailyWage: 650,
        availabilityStatus: 'available',
        verificationStatus: 'pending',
        documents: [],
        notificationPreferences: {
          jobAlerts: true,
          urgentAlerts: true,
          applicationUpdates: true,
          wageUpdates: true,
          smsEnabled: false,
        },
      });
    } else {
      store.employerProfiles.push({
        userId,
        employerCode: `WB-EMP-${Math.floor(2100 + Math.random() * 7800)}`,
        businessName: parsed.data.businessName || `${parsed.data.fullName} Enterprises`,
        businessCategory: parsed.data.businessCategory || 'General Staffing',
        description: '',
        address: parsed.data.address || '',
        city: parsed.data.city,
        state: parsed.data.state || 'Karnataka',
        pinCode: parsed.data.pinCode || '',
        verificationStatus: 'pending',
        documents: [],
      });
    }

    store.notifications.unshift({
      id: makeId('not'),
      userId,
      title: 'Welcome to WorkBridge',
      message:
        parsed.data.role === 'worker'
          ? 'Complete your profile and add skills to match with nearby and urgent jobs.'
          : 'Complete verification documents and post your first job requirement.',
      category: 'Account Update',
      channel: 'in_app',
      isRead: false,
      createdAt: new Date().toISOString(),
    });

    addAuditLog(user, 'USER_REGISTERED', 'user', `New ${user.role} registered.`, user.id);
    saveStore();

    const token = signSessionToken(user.id, user.role, user.role, user.tokenVersion);
    res.status(201).json({ token, user: toPublicUser(user, user.role) });
  });

  router.post('/auth/login', (req, res) => {
    const schema = z.object({
      email: z.string().trim().email().max(191),
      password: z.string().min(1).max(128),
      portal: z.enum(['public', 'admin', 'support', 'verification']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid email and password.' });
      return;
    }

    const store = getStore();
    const emailLower = parsed.data.email.toLowerCase();

    // Environment-configured Super Admin passcode always takes precedence when set.
    const envAdminPwd = process.env.WORKBRIDGE_SUPER_ADMIN_PASSWORD?.trim();
    if (parsed.data.portal === 'admin' && envAdminPwd) {
      const candidateBuf = Buffer.from(parsed.data.password, 'utf8');
      const envBuf = Buffer.from(envAdminPwd, 'utf8');
      const envMatches =
        candidateBuf.length === envBuf.length &&
        crypto.timingSafeEqual(candidateBuf, envBuf);
      if (envMatches) {
        let sa = store.users.find((u) => u.role === 'super_admin');
        if (!sa) {
          sa = {
            id: makeId('usr_sa'),
            fullName: 'Platform Super Admin',
            email: emailLower,
            mobile: '0000000000',
            role: 'super_admin',
            accountStatus: 'active',
            emailVerified: true,
            mobileVerified: true,
            createdAt: new Date().toISOString(),
            passwordHash: hashPassword(envAdminPwd),
            tokenVersion: 1,
            preferredLanguage: 'en',
            allowedPortalRoles: ['worker', 'employer'],
          };
          store.users.push(sa);
        }
        recordLoginActivity(sa, 'admin', 'Signed in via Super Admin portal');
        addAuditLog(sa, 'ADMIN_LOGIN', 'user', 'Super Admin signed in.', sa.id);
        saveStore();
        const token = signSessionToken(sa.id, sa.role, sa.role, sa.tokenVersion ?? 1);
        res.json({ token, user: toPublicUser(sa, sa.role) });
        return;
      }
    }

    const user = store.users.find((u) => u.email.toLowerCase() === emailLower);
    if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (user.accountStatus === 'pending_verification') {
      res.status(403).json({ error: 'Account is pending Super Admin approval.' });
      return;
    }
    if (user.accountStatus === 'rejected') {
      res.status(403).json({ error: 'Account request was rejected. Contact Super Admin.' });
      return;
    }
    if (user.accountStatus !== 'active') {
      res.status(403).json({ error: 'Account is suspended, deactivated, or blocked. Contact administrator.' });
      return;
    }

    if (parsed.data.portal === 'admin' && !isAdminRole(user.role)) {
      res.status(403).json({ error: 'Use the standard Worker/Employer login for this account.' });
      return;
    }
    if (parsed.data.portal === 'support' && user.role !== 'support_manager') {
      res.status(403).json({
        error: 'Access denied. Only authorized Support Manager accounts can sign in here.',
      });
      return;
    }
    if (parsed.data.portal === 'verification' && user.role !== 'verification_manager') {
      res.status(403).json({
        error: 'Access denied. Only authorized Verification Manager accounts can sign in here.',
      });
      return;
    }

    const portalLabel = parsed.data.portal || 'public';
    recordLoginActivity(
      user,
      portalLabel,
      portalLabel === 'support'
        ? 'Support Manager portal sign in'
        : portalLabel === 'verification'
          ? 'Verification Manager portal sign in'
          : portalLabel === 'admin'
            ? 'Admin console sign in'
            : 'Portal sign in',
    );
    if (isAdminRole(user.role)) {
      addAuditLog(user, 'ADMIN_LOGIN', 'user', `${user.role} signed in via ${portalLabel} portal.`, user.id);
    }
    saveStore();

    const token = signSessionToken(user.id, user.role, user.role, user.tokenVersion ?? 1);
    res.json({ token, user: toPublicUser(user, user.role) });
  });

  // Safe non-privileged demo session for Worker and Employer exploration only
  router.post('/auth/demo-session', (req, res) => {
    const schema = z.object({ role: z.enum(['worker', 'employer']) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Select worker or employer demo view.' });
      return;
    }
    const store = getStore();
    const targetId = parsed.data.role === 'worker' ? 'usr_worker_1' : 'usr_employer_1';
    const user = store.users.find((u) => u.id === targetId);
    if (!user) {
      res.status(404).json({ error: 'Demo profile unavailable.' });
      return;
    }
    if (user.accountStatus !== 'active') {
      res.status(403).json({ error: 'Demo profile is currently inactive.' });
      return;
    }
    recordLoginActivity(user, 'demo', 'Opened preview session');
    saveStore();
    const token = signSessionToken(user.id, user.role, user.role, user.tokenVersion ?? 1);
    res.json({ token, user: toPublicUser(user, user.role), demoNotice: true });
  });

  // Environment-gated Quick Test Accounts list (actual seeded DB records only; never exposed in locked production)
  router.get('/auth/demo-accounts', (_req, res) => {
    if (!isDemoModeEnabled()) {
      res.status(403).json({ error: 'Demo accounts are disabled in this environment.' });
      return;
    }
    const store = getStore();
    res.json({
      enabled: true,
      accounts: getDemoAccountInfos(store),
    });
  });

  // Authenticate any seeded demo account through the real server-side session pipeline
  router.post('/auth/demo-login', (req, res) => {
    if (!isDemoModeEnabled()) {
      res.status(403).json({ error: 'Demo login is disabled in this environment.' });
      return;
    }
    const schema = z.object({
      email: z.string().trim().email(),
      portal: z.enum(['public', 'admin', 'support', 'verification']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid demo account email required.' });
      return;
    }
    const store = getStore();
    const user = store.users.find(
      (u) => u.email.toLowerCase() === parsed.data.email.toLowerCase() && u.isDemo === true,
    );
    if (!user) {
      res.status(404).json({ error: 'Seeded demo account not found in database.' });
      return;
    }
    if (user.accountStatus !== 'active') {
      res.status(403).json({ error: 'This demo account is currently inactive.' });
      return;
    }
    const portal = parsed.data.portal || 'public';
    if (portal === 'support' && user.role !== 'support_manager') {
      res.status(403).json({ error: 'Only Support Manager accounts can access this portal.' });
      return;
    }
    if (portal === 'verification' && user.role !== 'verification_manager') {
      res.status(403).json({ error: 'Only Verification Manager accounts can access this portal.' });
      return;
    }
    if (portal === 'admin' && !isAdminRole(user.role)) {
      res.status(403).json({ error: 'Administrator privileges required.' });
      return;
    }
    recordLoginActivity(user, portal, 'Authenticated via seeded demo account');
    if (isAdminRole(user.role)) {
      addAuditLog(user, 'DEMO_ACCOUNT_LOGIN', 'user', `${user.role} signed in using seeded demo account.`, user.id);
    }
    saveStore();
    const token = signSessionToken(user.id, user.role, user.role, user.tokenVersion ?? 1);
    res.json({ token, user: toPublicUser(user, user.role), demoNotice: true });
  });

  // Dynamic multilingual translation & transliteration for Job Cards (preserves original DB values)
  router.post('/jobs/translate', async (req, res) => {
    const schema = z.object({
      targetLang: z.enum(['en', 'kn', 'hi', 'te', 'ta', 'ml']),
      jobIds: z.array(z.string().min(1)).max(40).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid translation request.' });
      return;
    }
    const store = getStore();
    const { targetLang, jobIds } = parsed.data;
    const jobsToTranslate = jobIds?.length
      ? store.jobs.filter((j) => jobIds.includes(j.id) && j.status === 'active')
      : store.jobs.filter((j) => j.status === 'active');

    if (jobsToTranslate.length === 0) {
      res.json({ targetLang, translations: {}, cachedCount: 0, translatedCount: 0 });
      return;
    }

    try {
      const result = await translateJobsForLang(store, jobsToTranslate, targetLang as LanguageCode);
      res.json({ targetLang, ...result });
    } catch (err) {
      console.error('Job translation failed:', err);
      res.status(502).json({
        error:
          err instanceof Error
            ? `Job translation failed: ${err.message}`
            : 'Unable to translate job postings right now.',
      });
    }
  });

  // Generic dynamic translation & proper-name transliteration for all DB-driven UI text
  router.post('/translate/texts', async (req, res) => {
    const schema = z.object({
      targetLang: z.enum(['en', 'kn', 'hi', 'te', 'ta', 'ml']),
      items: z
        .array(
          z.object({
            key: z.string().min(1).max(200),
            text: z.string().max(4000),
            mode: z.enum(['name', 'text', 'mixed']).optional(),
          }),
        )
        .max(80),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid text translation request.' });
      return;
    }
    const store = getStore();
    try {
      const result = await translateTextsForLang(
        store,
        parsed.data.items,
        parsed.data.targetLang as LanguageCode,
      );
      res.json({ targetLang: parsed.data.targetLang, ...result });
    } catch (err) {
      console.error('Dynamic text translation failed:', err);
      res.status(502).json({
        error:
          err instanceof Error
            ? `Translation service error: ${err.message}`
            : 'Unable to translate content right now.',
      });
    }
  });

  // Server-side multilingual Text-to-Speech (gemini-3.8-flash-lite-tts returning audio/wav)
  router.post('/voice/tts', async (req, res) => {
    const schema = z.object({
      text: z.string().min(1).max(3500),
      targetLang: z.enum(['en', 'kn', 'hi', 'te', 'ta', 'ml']),
      voice: z.enum(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid speech synthesis request.' });
      return;
    }
    try {
      const audio = await synthesizeSpeechWav({
        text: parsed.data.text,
        targetLang: parsed.data.targetLang as LanguageCode,
        voice: parsed.data.voice,
      });
      res.json(audio);
    } catch (err) {
      console.error('TTS synthesis failed:', err);
      res.status(502).json({
        error:
          err instanceof Error
            ? `Voice synthesis failed: ${err.message}`
            : 'Unable to generate speech audio right now.',
      });
    }
  });

  // Multilingual conversational Voice Assistant grounded in real WorkBridge DB records
  router.post('/voice/chat', async (req, res) => {
    const schema = z.object({
      message: z.string().min(1).max(1200),
      targetLang: z.enum(['en', 'kn', 'hi', 'te', 'ta', 'ml']),
      history: z
        .array(
          z.object({
            role: z.enum(['user', 'assistant']),
            text: z.string().max(1500),
          }),
        )
        .max(12)
        .optional(),
      jobId: z.string().max(120).optional(),
      pathname: z.string().max(240).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid voice assistant request.' });
      return;
    }
    const store = getStore();
    const authCtx = optionalUserFromHeader(req);
    try {
      const result = await runVoiceAssistantChat({
        store,
        message: parsed.data.message,
        targetLang: parsed.data.targetLang as LanguageCode,
        history: parsed.data.history || [],
        user: authCtx
          ? {
              id: authCtx.user.id,
              role: authCtx.user.role,
              activeRole: authCtx.activeRole,
              fullName: authCtx.user.fullName,
            }
          : null,
        jobId: parsed.data.jobId,
        pathname: parsed.data.pathname,
      });
      res.json(result);
    } catch (err) {
      console.error('Voice assistant chat failed:', err);
      res.status(502).json({
        error:
          err instanceof Error
            ? `Voice assistant error: ${err.message}`
            : 'Unable to process your question right now.',
      });
    }
  });

  router.post('/auth/verify-otp', (_req, res) => {
    // Transparent demo OTP simulation — never claims live SMS provider delivery
    res.json({
      verified: true,
      mode: 'demo_preview',
      message: 'OTP verified in preview mode. Configure an SMS gateway for live mobile verification.',
    });
  });

  router.post('/auth/forgot-password', (req, res) => {
    const email = String(req.body?.email || '').trim();
    if (!email) {
      res.status(400).json({ error: 'Please provide your email address.' });
      return;
    }
    res.json({
      message: 'If an account matches this email, recovery instructions are queued once email delivery is configured.',
    });
  });

  router.get('/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: toPublicUser(req.user!, req.activeRole) });
  });

  router.put('/auth/preferences', requireAuth, (req: AuthedRequest, res) => {
    const schema = z.object({
      preferredLanguage: z.enum(['en', 'kn', 'hi', 'te', 'ta', 'ml']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Select a supported language.' });
      return;
    }
    req.user!.preferredLanguage = parsed.data.preferredLanguage;
    saveStore();
    res.json({ user: toPublicUser(req.user!, req.activeRole) });
  });

  router.post('/auth/switch-role', requireAuth, (req: AuthedRequest, res) => {
    const schema = z.object({
      role: z.enum([
        'super_admin',
        'admin',
        'verification_manager',
        'support_manager',
        'worker',
        'employer',
      ]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid target workspace.' });
      return;
    }
    const targetRole = parsed.data.role;
    const allowedRoles = getAvailableRoles(req.user!);
    if (!allowedRoles.includes(targetRole)) {
      res.status(403).json({
        error: 'You are not authorized to switch to this workspace.',
      });
      return;
    }
    if (targetRole === 'worker') {
      ensureWorkerProfile(req.user!);
    } else if (targetRole === 'employer') {
      ensureEmployerProfile(req.user!);
    }
    addAuditLog(
      req.user!,
      'PORTAL_SWITCHED',
      'user',
      `Switched active workspace from ${req.activeRole || req.user!.role} to ${targetRole}.`,
      req.user!.id,
    );
    saveStore();
    const token = signSessionToken(
      req.user!.id,
      req.user!.role,
      targetRole,
      req.user!.tokenVersion ?? 1,
    );
    res.json({ token, user: toPublicUser(req.user!, targetRole) });
  });

  router.post('/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    bumpTokenVersion(req.user!);
    recordLoginActivity(req.user!, req.activeRole || req.user!.role, 'Signed out');
    addAuditLog(req.user!, 'USER_LOGOUT', 'user', 'User signed out and session invalidated.', req.user!.id);
    saveStore();
    res.json({ ok: true });
  });

  // ---------------- PUBLIC WEBSITE ----------------

  router.get('/public/overview', (_req, res) => {
    const store = getStore();
    const activeJobs = store.jobs.filter((j) => j.status === 'active').map(enrichJob);
    const categories = store.categories
      .filter((c) => c.isActive)
      .map((c) => ({
        ...c,
        jobCount: activeJobs.filter((j) => j.categoryId === c.id).length,
      }));
    const totalVacancies = activeJobs.reduce((sum, j) => sum + j.vacancies, 0);
    const urgentJobs = activeJobs.filter((j) => j.isUrgent);
    const bulkRequests = store.bulkRequests.filter((b) => b.status === 'open');
    res.json({
      categories,
      featuredJobs: activeJobs.slice(0, 6),
      urgentJobs: urgentJobs.slice(0, 4),
      bulkRequests: bulkRequests.slice(0, 2),
      counts: {
        activeJobs: activeJobs.length,
        totalVacancies,
        categoriesCount: categories.length,
        urgentCount: urgentJobs.length,
        isDemoPlaceholder: true,
      },
      settings: {
        platformName: store.settings.platformName,
        tagline: store.settings.tagline,
        supportEmail: store.settings.supportEmail,
        supportPhone: store.settings.supportPhone,
        officeAddress: store.settings.officeAddress,
      },
    });
  });

  router.get('/categories', (_req, res) => {
    const store = getStore();
    const activeJobs = store.jobs.filter((j) => j.status === 'active');
    res.json({
      categories: store.categories.map((c) => ({
        ...c,
        jobCount: activeJobs.filter((j) => j.categoryId === c.id).length,
      })),
    });
  });

  router.get('/jobs', (req, res) => {
    const store = getStore();
    const q = String(req.query.q || '').trim().toLowerCase();
    const categoryId = String(req.query.categoryId || '').trim();
    const city = String(req.query.city || '').trim().toLowerCase();
    const minWage = Number(req.query.minWage || 0);
    const maxWage = Number(req.query.maxWage || 999999);
    const maxDistance = Number(req.query.maxDistance || 9999);
    const skill = String(req.query.skill || '').trim().toLowerCase();
    const experience = String(req.query.experience || '').trim().toLowerCase();
    const urgentOnly = req.query.urgent === 'true';
    const bulkOnly = req.query.bulk === 'true';
    // Public job discovery strictly exposes approved/published ('active') jobs only.
    let jobs = store.jobs.filter((j) => j.status === 'active');

    if (q) {
      jobs = jobs.filter(
        (j) =>
          j.title.toLowerCase().includes(q) ||
          j.employerName.toLowerCase().includes(q) ||
          j.categoryName.toLowerCase().includes(q) ||
          j.requiredSkills.some((s) => s.toLowerCase().includes(q)),
      );
    }
    if (categoryId && categoryId !== 'all') {
      jobs = jobs.filter((j) => j.categoryId === categoryId);
    }
    if (city && city !== 'all') {
      jobs = jobs.filter(
        (j) => j.city.toLowerCase().includes(city) || j.locationLabel.toLowerCase().includes(city),
      );
    }
    if (minWage > 0) jobs = jobs.filter((j) => j.dailyWage >= minWage);
    if (maxWage < 999999) jobs = jobs.filter((j) => j.dailyWage <= maxWage);
    if (maxDistance < 9999) jobs = jobs.filter((j) => j.distanceKm <= maxDistance);
    if (skill) {
      jobs = jobs.filter((j) => j.requiredSkills.some((s) => s.toLowerCase().includes(skill)));
    }
    if (experience) {
      jobs = jobs.filter((j) => j.experienceRequired.toLowerCase().includes(experience));
    }
    if (urgentOnly) jobs = jobs.filter((j) => j.isUrgent);
    if (bulkOnly) jobs = jobs.filter((j) => j.isBulk);

    res.json({ jobs: jobs.map(enrichJob) });
  });

  router.get('/jobs/:id', (req, res) => {
    const store = getStore();
    const job = store.jobs.find((j) => j.id === req.params.id && j.status === 'active');
    if (!job) {
      const candidate = store.jobs.find((j) => j.id === req.params.id && j.status !== 'removed');
      const viewer = optionalUserFromHeader(req);
      const canInspectUnpublished =
        candidate &&
        viewer &&
        (candidate.employerUserId === viewer.user.id ||
          viewer.user.role === 'super_admin' ||
          viewer.user.role === 'verification_manager' ||
          viewer.user.role === 'admin' ||
          viewer.user.role === 'support_manager');
      if (!canInspectUnpublished) {
        res.status(404).json({ error: 'Job posting not found.' });
        return;
      }
      const emp = store.employerProfiles.find((e) => e.userId === candidate.employerUserId);
      res.json({
        job: enrichJob(candidate),
        employer: emp
          ? {
              businessName: emp.businessName,
              businessCategory: emp.businessCategory,
              city: emp.city,
              state: emp.state,
              description: emp.description,
              verificationStatus: emp.verificationStatus,
            }
          : null,
      });
      return;
    }
    const emp = store.employerProfiles.find((e) => e.userId === job.employerUserId);
    res.json({
      job: enrichJob(job),
      employer: emp
        ? {
            businessName: emp.businessName,
            businessCategory: emp.businessCategory,
            city: emp.city,
            state: emp.state,
            description: emp.description,
            verificationStatus: emp.verificationStatus,
          }
        : null,
    });
  });

  router.post('/contact', (req, res) => {
    const schema = z.object({
      fullName: z.string().trim().min(2).max(120),
      email: z.string().trim().email().max(191),
      mobile: z.string().trim().min(8).max(16),
      roleType: z.string().trim().max(50),
      message: z.string().trim().min(10).max(1500),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please complete all contact form fields.' });
      return;
    }
    const store = getStore();
    const entry = {
      id: makeId('msg'),
      ...parsed.data,
      createdAt: new Date().toISOString(),
    };
    store.contactMessages.unshift(entry);
    saveStore();
    res.status(201).json({ ok: true, message: 'Thank you. Our team has recorded your inquiry.' });
  });

  // ---------------- WORKER PORTAL ----------------

  router.get('/worker/dashboard', requireAuth, requireRole('worker'), (req: AuthedRequest, res) => {
    const store = getStore();
    const uid = req.user!.id;
    const profile = store.workerProfiles.find((p) => p.userId === uid);
    const apps = store.applications.filter((a) => a.workerUserId === uid);
    const att = store.attendance.filter((a) => a.workerUserId === uid);
    const wages = store.wages.filter((w) => w.workerUserId === uid);
    const notifications = store.notifications.filter((n) => n.userId === uid).slice(0, 8);

    const activeJobs = store.jobs.filter((j) => j.status === 'active').map(enrichJob);
    const recommended = activeJobs
      .filter((j) => !profile || j.categoryId === profile.primaryCategoryId || j.city === profile.city)
      .slice(0, 4);
    const nearby = [...activeJobs].sort((a, b) => a.distanceKm - b.distanceKm).slice(0, 4);
    const urgent = activeJobs.filter((j) => j.isUrgent).slice(0, 4);

    const totalWorkingDays = att.reduce(
      (sum, r) => (r.status === 'half_day' ? sum + 0.5 : r.status === 'absent' ? sum : sum + 1),
      0,
    );
    const paidWages = wages.reduce((sum, w) => sum + w.paidAmount, 0);
    const pendingWages = wages.reduce((sum, w) => sum + w.pendingAmount, 0);

    res.json({
      stats: {
        totalApplications: apps.length,
        pendingApplications: apps.filter((a) => ['Applied', 'Under Review', 'Shortlisted'].includes(a.status)).length,
        selectedJobs: apps.filter((a) => a.status === 'Selected').length,
        activeAssignments: apps.filter((a) => a.status === 'Selected').length,
        completedJobs: apps.filter((a) => a.status === 'Completed').length,
        totalWorkingDays,
        paidWages,
        pendingWages,
      },
      profileCompletion: profile ? computeWorkerProfileCompletion(profile) : 0,
      recommendedJobs: recommended,
      nearbyJobs: nearby,
      urgentJobs: urgent,
      recentApplications: apps.slice(0, 5).map((a) => ({
        ...a,
        job: store.jobs.find((j) => j.id === a.jobId),
      })),
      notifications,
      savedJobIds: store.savedJobs.filter((s) => s.workerUserId === uid).map((s) => s.jobId),
    });
  });

  router.get('/worker/profile', requireAuth, requireRole('worker'), (req: AuthedRequest, res) => {
    const store = getStore();
    const profile = store.workerProfiles.find((p) => p.userId === req.user!.id);
    if (!profile) {
      res.status(404).json({ error: 'Worker profile not found.' });
      return;
    }
    res.json({
      user: toPublicUser(req.user!, req.activeRole),
      profile,
      completion: computeWorkerProfileCompletion(profile),
    });
  });

  router.put('/worker/profile', requireAuth, requireRole('worker'), (req: AuthedRequest, res) => {
    const schema = z.object({
      fullName: z.string().trim().min(2).max(120).optional(),
      dateOfBirth: z.string().trim().max(20).optional(),
      gender: z.string().trim().max(32).optional(),
      address: z.string().trim().max(240).optional(),
      city: z.string().trim().min(2).max(100).optional(),
      state: z.string().trim().min(2).max(100).optional(),
      pinCode: z.string().trim().max(12).optional(),
      gpsLabel: z.string().trim().max(120).optional(),
      preferredLocations: z.array(z.string().trim()).optional(),
      primaryCategoryId: z.string().trim().optional(),
      skills: z.array(z.string().trim()).optional(),
      experienceYears: z.number().min(0).max(60).optional(),
      expectedDailyWage: z.number().min(100).max(20000).optional(),
      availabilityStatus: z.enum(['available', 'busy', 'unavailable']).optional(),
      notificationPreferences: z
        .object({
          jobAlerts: z.boolean(),
          urgentAlerts: z.boolean(),
          applicationUpdates: z.boolean(),
          wageUpdates: z.boolean(),
          smsEnabled: z.boolean(),
        })
        .optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid profile fields submitted.' });
      return;
    }
    const store = getStore();
    const profile = store.workerProfiles.find((p) => p.userId === req.user!.id);
    if (!profile) {
      res.status(404).json({ error: 'Worker profile not found.' });
      return;
    }
    if (parsed.data.fullName) {
      req.user!.fullName = parsed.data.fullName;
    }
    Object.assign(profile, {
      ...(parsed.data.dateOfBirth !== undefined && { dateOfBirth: parsed.data.dateOfBirth }),
      ...(parsed.data.gender !== undefined && { gender: parsed.data.gender }),
      ...(parsed.data.address !== undefined && { address: parsed.data.address }),
      ...(parsed.data.city !== undefined && { city: parsed.data.city }),
      ...(parsed.data.state !== undefined && { state: parsed.data.state }),
      ...(parsed.data.pinCode !== undefined && { pinCode: parsed.data.pinCode }),
      ...(parsed.data.gpsLabel !== undefined && { gpsLabel: parsed.data.gpsLabel }),
      ...(parsed.data.preferredLocations !== undefined && {
        preferredLocations: parsed.data.preferredLocations.filter(Boolean),
      }),
      ...(parsed.data.primaryCategoryId !== undefined && {
        primaryCategoryId: parsed.data.primaryCategoryId,
        categoryIds: Array.from(new Set([parsed.data.primaryCategoryId, ...profile.categoryIds])),
      }),
      ...(parsed.data.skills !== undefined && { skills: parsed.data.skills.filter(Boolean) }),
      ...(parsed.data.experienceYears !== undefined && {
        experienceYears: parsed.data.experienceYears,
      }),
      ...(parsed.data.expectedDailyWage !== undefined && {
        expectedDailyWage: parsed.data.expectedDailyWage,
      }),
      ...(parsed.data.availabilityStatus !== undefined && {
        availabilityStatus: parsed.data.availabilityStatus,
      }),
      ...(parsed.data.notificationPreferences !== undefined && {
        notificationPreferences: parsed.data.notificationPreferences,
      }),
    });
    addAuditLog(req.user!, 'WORKER_PROFILE_UPDATED', 'worker', `${req.user!.fullName} updated worker profile.`, req.user!.id);
    saveStore();
    res.json({ profile, completion: computeWorkerProfileCompletion(profile) });
  });

  router.post('/worker/documents', requireAuth, requireRole('worker'), (req: AuthedRequest, res) => {
    const schema = z.object({
      docType: z.string().trim().min(2).max(80),
      docNumber: z.string().trim().min(4).max(40),
      fileName: z.string().trim().min(3).max(160),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide document type, number, and file name.' });
      return;
    }
    const store = getStore();
    const profile = store.workerProfiles.find((p) => p.userId === req.user!.id);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }
    const masked =
      parsed.data.docNumber.length > 4
        ? `${'X'.repeat(Math.min(8, parsed.data.docNumber.length - 4))}-${parsed.data.docNumber.slice(-4)}`
        : 'XXXX';
    profile.documents.push({
      id: makeId('doc'),
      docType: parsed.data.docType,
      docNumberMasked: masked,
      fileName: parsed.data.fileName,
      uploadedAt: new Date().toISOString(),
      verificationStatus: 'pending',
    });
    profile.verificationStatus = 'pending';
    saveStore();
    res.status(201).json({ documents: profile.documents, verificationStatus: profile.verificationStatus });
  });

  router.post('/worker/jobs/:id/apply', requireAuth, requireRole('worker'), (req: AuthedRequest, res) => {
    const store = getStore();
    const job = store.jobs.find((j) => j.id === req.params.id && j.status === 'active');
    if (!job) {
      res.status(404).json({ error: 'This job is not accepting applications.' });
      return;
    }
    const existing = store.applications.find(
      (a) => a.jobId === job.id && a.workerUserId === req.user!.id,
    );
    if (existing) {
      res.status(409).json({ error: 'You have already applied for this job.' });
      return;
    }
    const note = String(req.body?.note || '').trim().slice(0, 600);
    const app = {
      id: makeId('app'),
      jobId: job.id,
      workerUserId: req.user!.id,
      note,
      status: 'Applied' as ApplicationStatus,
      appliedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    store.applications.unshift(app);
    syncBulkCounts(job.id);
    store.notifications.unshift({
      id: makeId('not'),
      userId: job.employerUserId,
      title: 'New Job Application',
      message: `${req.user!.fullName} applied for ${job.title}.`,
      category: 'Application Update',
      channel: 'in_app',
      isRead: false,
      createdAt: new Date().toISOString(),
    });
    store.notifications.unshift({
      id: makeId('not'),
      userId: req.user!.id,
      title: 'Application Submitted',
      message: `Your application for ${job.title} has been submitted.`,
      category: 'Application Update',
      channel: 'in_app',
      isRead: false,
      createdAt: new Date().toISOString(),
    });
    addAuditLog(req.user!, 'JOB_APPLIED', 'application', `${req.user!.fullName} applied for "${job.title}".`, app.id);
    saveStore();
    res.status(201).json({ application: app });
  });

  router.get('/worker/applications', requireAuth, requireRole('worker'), (req: AuthedRequest, res) => {
    const store = getStore();
    const list = store.applications
      .filter((a) => a.workerUserId === req.user!.id)
      .map((a) => ({ ...a, job: store.jobs.find((j) => j.id === a.jobId) }));
    res.json({ applications: list });
  });

  router.delete('/worker/applications/:id', requireAuth, requireRole('worker'), (req: AuthedRequest, res) => {
    const store = getStore();
    const app = store.applications.find(
      (a) => a.id === req.params.id && a.workerUserId === req.user!.id,
    );
    if (!app) {
      res.status(404).json({ error: 'Application not found.' });
      return;
    }
    if (!['Applied', 'Under Review', 'Shortlisted'].includes(app.status)) {
      res.status(400).json({ error: 'Only pending applications can be cancelled.' });
      return;
    }
    app.status = 'Cancelled';
    app.updatedAt = new Date().toISOString();
    saveStore();
    res.json({ application: app });
  });

  router.get('/worker/saved-jobs', requireAuth, requireRole('worker'), (req: AuthedRequest, res) => {
    const store = getStore();
    const ids = store.savedJobs
      .filter((s) => s.workerUserId === req.user!.id)
      .map((s) => s.jobId);
    const jobs = store.jobs.filter((j) => ids.includes(j.id)).map(enrichJob);
    res.json({ jobs, savedJobIds: ids });
  });

  router.post('/worker/saved-jobs/:id', requireAuth, requireRole('worker'), (req: AuthedRequest, res) => {
    const store = getStore();
    const job = store.jobs.find((j) => j.id === req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }
    const exists = store.savedJobs.some(
      (s) => s.workerUserId === req.user!.id && s.jobId === job.id,
    );
    if (!exists) {
      store.savedJobs.unshift({
        workerUserId: req.user!.id,
        jobId: job.id,
        savedAt: new Date().toISOString(),
      });
      saveStore();
    }
    res.json({ saved: true });
  });

  router.delete('/worker/saved-jobs/:id', requireAuth, requireRole('worker'), (req: AuthedRequest, res) => {
    const store = getStore();
    store.savedJobs = store.savedJobs.filter(
      (s) => !(s.workerUserId === req.user!.id && s.jobId === req.params.id),
    );
    saveStore();
    res.json({ saved: false });
  });

  router.get('/worker/work', requireAuth, requireRole('worker'), (req: AuthedRequest, res) => {
    const store = getStore();
    const uid = req.user!.id;
    const assigned = store.applications
      .filter((a) => a.workerUserId === uid && (a.status === 'Selected' || a.status === 'Completed'))
      .map((a) => ({
        ...a,
        job: store.jobs.find((j) => j.id === a.jobId),
        wage: store.wages.find((w) => w.jobId === a.jobId && w.workerUserId === uid),
      }));
    res.json({ assignments: assigned });
  });

  router.post('/worker/work/:jobId/confirm-completion', requireAuth, requireRole('worker'), (req: AuthedRequest, res) => {
    const store = getStore();
    const app = store.applications.find(
      (a) => a.jobId === req.params.jobId && a.workerUserId === req.user!.id && a.status === 'Selected',
    );
    if (!app) {
      res.status(404).json({ error: 'Active assignment not found.' });
      return;
    }
    app.status = 'Completed';
    app.updatedAt = new Date().toISOString();
    const wage = store.wages.find(
      (w) => w.jobId === req.params.jobId && w.workerUserId === req.user!.id,
    );
    if (wage) {
      wage.workCompleted = true;
      wage.updatedAt = new Date().toISOString();
    }
    saveStore();
    res.json({ application: app });
  });

  router.get('/worker/attendance', requireAuth, requireRole('worker'), (req: AuthedRequest, res) => {
    const store = getStore();
    const records = store.attendance.filter((a) => a.workerUserId === req.user!.id);
    res.json({ records });
  });

  router.post('/worker/attendance/check-in', requireAuth, requireRole('worker'), (req: AuthedRequest, res) => {
    const jobId = String(req.body?.jobId || '');
    const store = getStore();
    const app = store.applications.find(
      (a) => a.jobId === jobId && a.workerUserId === req.user!.id && a.status === 'Selected',
    );
    if (!app) {
      res.status(403).json({ error: 'You are not assigned to this job.' });
      return;
    }
    const job = store.jobs.find((j) => j.id === jobId)!;
    const today = new Date().toISOString().slice(0, 10);
    const nowTime = new Date().toTimeString().slice(0, 5);
    let rec = store.attendance.find(
      (a) => a.jobId === jobId && a.workerUserId === req.user!.id && a.workDate === today,
    );
    if (!rec) {
      rec = {
        id: makeId('att'),
        jobId,
        jobTitle: job.title,
        workerUserId: req.user!.id,
        workerName: req.user!.fullName,
        employerUserId: job.employerUserId,
        employerName: job.employerName,
        workDate: today,
        checkIn: nowTime,
        checkOut: '',
        hoursWorked: 0,
        status: 'present',
        notes: 'Worker check-in logged',
        updatedAt: new Date().toISOString(),
      };
      store.attendance.unshift(rec);
    } else if (!rec.checkIn) {
      rec.checkIn = nowTime;
      rec.updatedAt = new Date().toISOString();
    }
    recalculateWorkerWage(jobId, req.user!.id);
    saveStore();
    res.json({ record: rec });
  });

  router.post('/worker/attendance/check-out', requireAuth, requireRole('worker'), (req: AuthedRequest, res) => {
    const jobId = String(req.body?.jobId || '');
    const store = getStore();
    const today = new Date().toISOString().slice(0, 10);
    const nowTime = new Date().toTimeString().slice(0, 5);
    const rec = store.attendance.find(
      (a) => a.jobId === jobId && a.workerUserId === req.user!.id && a.workDate === today,
    );
    if (!rec) {
      res.status(404).json({ error: 'Check in first before checking out.' });
      return;
    }
    rec.checkOut = nowTime;
    const [inH, inM] = rec.checkIn.split(':').map(Number);
    const [outH, outM] = nowTime.split(':').map(Number);
    const diff = Math.max(0.5, Number(((outH * 60 + outM - (inH * 60 + inM)) / 60).toFixed(1)));
    rec.hoursWorked = diff > 0 ? diff : 8;
    rec.notes = `${rec.notes} · Checked out at ${nowTime}`;
    rec.updatedAt = new Date().toISOString();
    recalculateWorkerWage(jobId, req.user!.id);
    saveStore();
    res.json({ record: rec });
  });

  router.get('/worker/wages', requireAuth, requireRole('worker'), (req: AuthedRequest, res) => {
    const store = getStore();
    const uid = req.user!.id;
    res.json({
      wages: store.wages.filter((w) => w.workerUserId === uid),
      payments: store.payments.filter((p) => p.workerUserId === uid),
    });
  });

  router.get('/worker/notifications', requireAuth, requireRole('worker'), (req: AuthedRequest, res) => {
    const store = getStore();
    res.json({
      notifications: store.notifications.filter((n) => n.userId === req.user!.id),
    });
  });

  router.patch('/worker/notifications/:id/read', requireAuth, (req: AuthedRequest, res) => {
    const store = getStore();
    const note = store.notifications.find(
      (n) => n.id === req.params.id && n.userId === req.user!.id,
    );
    if (!note) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    note.isRead = true;
    saveStore();
    res.json({ notification: note });
  });

  router.get('/worker/complaints', requireAuth, requireRole('worker'), (req: AuthedRequest, res) => {
    const store = getStore();
    res.json({
      complaints: store.complaints
        .filter((c) => c.submittedByUserId === req.user!.id)
        .map(sanitizeComplaintForUser),
    });
  });

  router.post('/worker/complaints', requireAuth, requireRole('worker'), (req: AuthedRequest, res) => {
    const schema = z.object({
      subject: z.string().trim().min(4).max(160),
      description: z.string().trim().min(10).max(2000),
      category: z
        .enum([
          'Job Issue',
          'Wage / Payment',
          'Attendance',
          'Verification',
          'Account Access',
          'Safety / Conduct',
          'Technical',
          'General',
        ])
        .optional(),
      relatedJobId: z.string().trim().optional(),
      priority: z.enum(['Low', 'Medium', 'High']).optional(),
      attachments: z.array(attachmentSchema).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a clear subject and complaint description.' });
      return;
    }
    const { valid: validAttachments, error: attErr } = sanitizeAttachments(parsed.data.attachments);
    if (attErr) {
      res.status(400).json({ error: attErr });
      return;
    }
    const store = getStore();
    const relJob = parsed.data.relatedJobId
      ? store.jobs.find((j) => j.id === parsed.data.relatedJobId)
      : undefined;
    const now = new Date().toISOString();
    const cmpId = makeId('cmp');
    const initialMsg: SupportMessage = {
      id: makeId('smsg'),
      complaintId: cmpId,
      senderId: req.user!.id,
      senderName: req.user!.fullName,
      senderRole: 'worker',
      body: parsed.data.description,
      isInternal: false,
      attachments: validAttachments,
      createdAt: now,
    };
    const item = {
      id: cmpId,
      ticketNo: `WB-TKT-${Math.floor(200 + Math.random() * 799)}`,
      submittedByUserId: req.user!.id,
      submittedByName: req.user!.fullName,
      submittedByRole: 'worker' as const,
      category: (parsed.data.category || 'General') as ComplaintCategory,
      relatedJobId: relJob?.id,
      relatedJobTitle: relJob?.title,
      subject: parsed.data.subject,
      description: parsed.data.description,
      status: 'New' as ComplaintStatus,
      priority: parsed.data.priority || 'Medium',
      attachments: validAttachments,
      messages: [initialMsg],
      escalated: false,
      createdAt: now,
      updatedAt: now,
    };
    store.complaints.unshift(item);
    addAuditLog(req.user!, 'SUPPORT_TICKET_CREATED', 'complaint', `Worker opened ${item.ticketNo}: ${item.subject}`, item.id);
    saveStore();
    res.status(201).json({ complaint: sanitizeComplaintForUser(item) });
  });

  router.post('/worker/complaints/:id/messages', requireAuth, requireRole('worker'), (req: AuthedRequest, res) => {
    const schema = z.object({
      body: z.string().trim().min(1).max(2000),
      attachments: z.array(attachmentSchema).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a message before sending.' });
      return;
    }
    const { valid: validAttachments, error: attErr } = sanitizeAttachments(parsed.data.attachments);
    if (attErr) {
      res.status(400).json({ error: attErr });
      return;
    }
    const store = getStore();
    const cmp = store.complaints.find(
      (c) => c.id === req.params.id && c.submittedByUserId === req.user!.id,
    );
    if (!cmp) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    if (cmp.status === 'Closed') {
      res.status(400).json({ error: 'This conversation is closed.' });
      return;
    }
    const now = new Date().toISOString();
    if (!Array.isArray(cmp.messages)) cmp.messages = [];
    const msg: SupportMessage = {
      id: makeId('smsg'),
      complaintId: cmp.id,
      senderId: req.user!.id,
      senderName: req.user!.fullName,
      senderRole: 'worker',
      body: parsed.data.body,
      isInternal: false,
      attachments: validAttachments,
      createdAt: now,
    };
    cmp.messages.push(msg);
    if (cmp.status === 'Awaiting User' || cmp.status === 'Resolved') {
      cmp.status = 'In Progress';
    }
    cmp.updatedAt = now;
    saveStore();
    res.status(201).json({ complaint: sanitizeComplaintForUser(cmp), message: msg });
  });

  // ---------------- EMPLOYER PORTAL ----------------

  router.get('/employer/dashboard', requireAuth, requireRole('employer'), (req: AuthedRequest, res) => {
    const store = getStore();
    const uid = req.user!.id;
    const myJobs = store.jobs.filter((j) => j.employerUserId === uid && j.status !== 'removed');
    const myJobIds = new Set(myJobs.map((j) => j.id));
    const myApps = store.applications.filter((a) => myJobIds.has(a.jobId));
    const myUrgent = store.urgentRequests.filter((u) => u.employerUserId === uid);
    const myBulk = store.bulkRequests.filter((b) => b.employerUserId === uid);
    const myAtt = store.attendance.filter((a) => a.employerUserId === uid);
    const myWages = store.wages.filter((w) => w.employerUserId === uid);
    const profile = store.employerProfiles.find((e) => e.userId === uid);

    const workersRequired = myJobs.reduce((s, j) => s + j.vacancies, 0);
    const workersConfirmed = myApps.filter((a) => a.status === 'Selected' || a.status === 'Completed').length;

    res.json({
      profile,
      stats: {
        totalJobsPosted: myJobs.length,
        activeJobs: myJobs.filter((j) => j.status === 'active').length,
        closedJobs: myJobs.filter((j) => j.status === 'closed').length,
        totalApplications: myApps.length,
        workersSelected: workersConfirmed,
        workersRequired,
        workersConfirmed,
        remainingVacancies: Math.max(0, workersRequired - workersConfirmed),
        urgentRequests: myUrgent.length,
        bulkRequests: myBulk.length,
        activeAssignments: myApps.filter((a) => a.status === 'Selected').length,
        attendanceLogs: myAtt.length,
        totalPayable: myWages.reduce((s, w) => s + w.grossPayable, 0),
        totalPaid: myWages.reduce((s, w) => s + w.paidAmount, 0),
        totalPending: myWages.reduce((s, w) => s + w.pendingAmount, 0),
      },
      recentApplications: myApps.slice(0, 6).map((a) => {
        const w = store.users.find((u) => u.id === a.workerUserId);
        const wp = store.workerProfiles.find((p) => p.userId === a.workerUserId);
        return {
          ...a,
          job: myJobs.find((j) => j.id === a.jobId),
          worker: w && wp ? { ...wp, fullName: w.fullName, mobile: w.mobile } : undefined,
        };
      }),
      activeJobList: myJobs.filter((j) => j.status === 'active').map(enrichJob),
      bulkRequests: myBulk,
      notifications: store.notifications.filter((n) => n.userId === uid).slice(0, 8),
    });
  });

  router.get('/employer/profile', requireAuth, requireRole('employer'), (req: AuthedRequest, res) => {
    const store = getStore();
    const profile = store.employerProfiles.find((p) => p.userId === req.user!.id);
    if (!profile) {
      res.status(404).json({ error: 'Employer profile not found.' });
      return;
    }
    res.json({ user: toPublicUser(req.user!, req.activeRole), profile });
  });

  router.put('/employer/profile', requireAuth, requireRole('employer'), (req: AuthedRequest, res) => {
    const schema = z.object({
      fullName: z.string().trim().min(2).max(120).optional(),
      businessName: z.string().trim().min(2).max(180).optional(),
      businessCategory: z.string().trim().max(120).optional(),
      description: z.string().trim().max(1000).optional(),
      address: z.string().trim().max(240).optional(),
      city: z.string().trim().min(2).max(100).optional(),
      state: z.string().trim().min(2).max(100).optional(),
      pinCode: z.string().trim().max(12).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid employer profile input.' });
      return;
    }
    const store = getStore();
    const profile = store.employerProfiles.find((p) => p.userId === req.user!.id);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }
    if (parsed.data.fullName) req.user!.fullName = parsed.data.fullName;
    if (parsed.data.businessName) {
      profile.businessName = parsed.data.businessName;
      for (const j of store.jobs) {
        if (j.employerUserId === req.user!.id) j.employerName = parsed.data.businessName;
      }
    }
    Object.assign(profile, {
      ...(parsed.data.businessCategory !== undefined && { businessCategory: parsed.data.businessCategory }),
      ...(parsed.data.description !== undefined && { description: parsed.data.description }),
      ...(parsed.data.address !== undefined && { address: parsed.data.address }),
      ...(parsed.data.city !== undefined && { city: parsed.data.city }),
      ...(parsed.data.state !== undefined && { state: parsed.data.state }),
      ...(parsed.data.pinCode !== undefined && { pinCode: parsed.data.pinCode }),
    });
    addAuditLog(req.user!, 'EMPLOYER_PROFILE_UPDATED', 'employer', `${profile.businessName} updated business profile.`, req.user!.id);
    saveStore();
    res.json({ profile });
  });

  router.post('/employer/documents', requireAuth, requireRole('employer'), (req: AuthedRequest, res) => {
    const schema = z.object({
      docType: z.string().trim().min(2).max(80),
      docNumber: z.string().trim().min(4).max(40),
      fileName: z.string().trim().min(3).max(160),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide document type, number, and file name.' });
      return;
    }
    const store = getStore();
    const profile = store.employerProfiles.find((p) => p.userId === req.user!.id);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }
    const masked =
      parsed.data.docNumber.length > 4
        ? `${'X'.repeat(Math.min(8, parsed.data.docNumber.length - 4))}-${parsed.data.docNumber.slice(-4)}`
        : 'XXXX';
    profile.documents.push({
      id: makeId('doc'),
      docType: parsed.data.docType,
      docNumberMasked: masked,
      fileName: parsed.data.fileName,
      uploadedAt: new Date().toISOString(),
      verificationStatus: 'pending',
    });
    profile.verificationStatus = 'pending';
    saveStore();
    res.status(201).json({ documents: profile.documents });
  });

  router.get('/employer/jobs', requireAuth, requireRole('employer'), (req: AuthedRequest, res) => {
    const store = getStore();
    const jobs = store.jobs
      .filter((j) => j.employerUserId === req.user!.id && j.status !== 'removed')
      .map(enrichJob);
    res.json({ jobs });
  });

  router.post('/employer/jobs', requireAuth, requireRole('employer'), (req: AuthedRequest, res) => {
    const schema = z.object({
      title: z.string().trim().min(3).max(180),
      categoryId: z.string().trim().min(1),
      description: z.string().trim().min(10).max(2000),
      vacancies: z.number().int().min(1).max(1000),
      dailyWage: z.number().int().min(150).max(20000),
      paymentFrequency: z.enum(['Daily', 'Weekly', 'Bi-weekly', 'Upon Completion']),
      locationLabel: z.string().trim().min(3).max(200),
      city: z.string().trim().min(2).max(100),
      state: z.string().trim().min(2).max(100),
      startDate: z.string().trim().min(4),
      endDate: z.string().trim().min(4),
      workingHours: z.string().trim().min(2).max(80),
      requiredSkills: z.array(z.string().trim()).min(1),
      experienceRequired: z.string().trim().min(1).max(64),
      foodProvided: z.boolean(),
      accommodationProvided: z.boolean(),
      instructions: z.string().trim().max(1000).optional(),
      applicationDeadline: z.string().trim().min(4),
      jobType: z.enum(['Daily Wage', 'Contract', 'Shift-Based', 'Bulk Project']),
      isUrgent: z.boolean().optional(),
      isBulk: z.boolean().optional(),
      urgencyLevel: z.enum(['High', 'Critical']).optional(),
      contactInfo: z.string().trim().max(180).optional(),
      status: z.enum(['draft', 'active']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please complete all required job posting fields.' });
      return;
    }
    const store = getStore();
    const emp = store.employerProfiles.find((e) => e.userId === req.user!.id);
    const cat = store.categories.find((c) => c.id === parsed.data.categoryId);
    if (!emp || !cat) {
      res.status(400).json({ error: 'Invalid category or employer profile.' });
      return;
    }

    const jobId = makeId('job');
    const isBulk = Boolean(parsed.data.isBulk || parsed.data.vacancies >= 10 || parsed.data.jobType === 'Bulk Project');
    const requestedStatus = parsed.data.status || 'active';
    const initialStatus =
      requestedStatus === 'draft'
        ? 'draft'
        : store.settings.requireJobApproval
          ? 'pending_verification'
          : 'active';
    const now = new Date().toISOString();
    const job = {
      id: jobId,
      employerUserId: req.user!.id,
      employerName: emp.businessName,
      employerVerified: emp.verificationStatus === 'approved',
      categoryId: cat.id,
      categoryName: cat.name,
      title: parsed.data.title,
      description: parsed.data.description,
      vacancies: parsed.data.vacancies,
      dailyWage: parsed.data.dailyWage,
      paymentFrequency: parsed.data.paymentFrequency,
      locationLabel: parsed.data.locationLabel,
      city: parsed.data.city,
      state: parsed.data.state,
      distanceKm: Math.floor(2 + Math.random() * 14),
      startDate: parsed.data.startDate,
      endDate: parsed.data.endDate,
      workingHours: parsed.data.workingHours,
      requiredSkills: parsed.data.requiredSkills.filter(Boolean),
      experienceRequired: parsed.data.experienceRequired,
      foodProvided: parsed.data.foodProvided,
      accommodationProvided: parsed.data.accommodationProvided,
      instructions: parsed.data.instructions || '',
      applicationDeadline: parsed.data.applicationDeadline,
      jobType: parsed.data.jobType,
      isUrgent: Boolean(parsed.data.isUrgent),
      isBulk,
      urgencyLevel: parsed.data.isUrgent ? parsed.data.urgencyLevel || 'High' : undefined,
      contactInfo: parsed.data.contactInfo || `${req.user!.fullName} · ${req.user!.mobile}`,
      status: initialStatus as typeof store.jobs[number]['status'],
      postedAt: now,
      submittedForVerificationAt: initialStatus === 'pending_verification' ? now : undefined,
    };
    store.jobs.unshift(job);

    if (job.status === 'active') {
      maybeActivateJobSideEffects(store, job);
    } else if (job.status === 'pending_verification') {
      store.notifications.unshift({
        id: makeId('not'),
        userId: req.user!.id,
        title: 'Job Submitted for Verification',
        message: `"${job.title}" is pending Verification Manager review before becoming visible to workers.`,
        category: 'Verification Update',
        channel: 'in_app',
        isRead: false,
        createdAt: now,
      });
    }

    addAuditLog(
      req.user!,
      'JOB_CREATED',
      'job',
      `Posted job: ${job.title} (status: ${job.status})`,
      job.id,
    );
    saveStore();
    res.status(201).json({ job: enrichJob(job) });
  });

  // Employer edits & resubmits a job (draft, changes_required, rejected, or paused)
  router.put('/employer/jobs/:id', requireAuth, requireRole('employer'), (req: AuthedRequest, res) => {
    const schema = z.object({
      title: z.string().trim().min(3).max(180).optional(),
      categoryId: z.string().trim().min(1).optional(),
      description: z.string().trim().min(10).max(2000).optional(),
      vacancies: z.number().int().min(1).max(1000).optional(),
      dailyWage: z.number().int().min(150).max(20000).optional(),
      paymentFrequency: z.enum(['Daily', 'Weekly', 'Bi-weekly', 'Upon Completion']).optional(),
      locationLabel: z.string().trim().min(3).max(200).optional(),
      city: z.string().trim().min(2).max(100).optional(),
      state: z.string().trim().min(2).max(100).optional(),
      startDate: z.string().trim().min(4).optional(),
      endDate: z.string().trim().min(4).optional(),
      workingHours: z.string().trim().min(2).max(80).optional(),
      requiredSkills: z.array(z.string().trim()).min(1).optional(),
      experienceRequired: z.string().trim().min(1).max(64).optional(),
      foodProvided: z.boolean().optional(),
      accommodationProvided: z.boolean().optional(),
      instructions: z.string().trim().max(1000).optional(),
      applicationDeadline: z.string().trim().min(4).optional(),
      contactInfo: z.string().trim().max(180).optional(),
      resubmitForVerification: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid job update fields.' });
      return;
    }
    const store = getStore();
    const job = store.jobs.find(
      (j) => j.id === req.params.id && j.employerUserId === req.user!.id && j.status !== 'removed',
    );
    if (!job) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }
    if (parsed.data.categoryId) {
      const cat = store.categories.find((c) => c.id === parsed.data.categoryId);
      if (cat) {
        job.categoryId = cat.id;
        job.categoryName = cat.name;
      }
    }
    const { resubmitForVerification, categoryId: _c, ...updates } = parsed.data;
    Object.assign(job, updates);
    if (resubmitForVerification) {
      const now = new Date().toISOString();
      job.status = store.settings.requireJobApproval ? 'pending_verification' : 'active';
      job.submittedForVerificationAt = now;
      job.rejectionReason = '';
      if (job.status === 'active') maybeActivateJobSideEffects(store, job);
      addAuditLog(req.user!, 'JOB_RESUBMITTED', 'job', `Resubmitted "${job.title}" for verification.`, job.id);
    }
    saveStore();
    res.json({ job: enrichJob(job) });
  });

  router.patch('/employer/jobs/:id/status', requireAuth, requireRole('employer'), (req: AuthedRequest, res) => {
    const schema = z.object({ status: z.enum(['active', 'paused', 'closed', 'draft', 'pending_verification']) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid job status.' });
      return;
    }
    const store = getStore();
    const job = store.jobs.find(
      (j) => j.id === req.params.id && j.employerUserId === req.user!.id,
    );
    if (!job) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }
    // Enforce verification gate: unverified/rejected/changes_required/draft jobs cannot skip directly to active
    const unapprovedStatuses = new Set(['draft', 'pending_verification', 'under_review', 'changes_required', 'rejected']);
    if (
      parsed.data.status === 'active' &&
      unapprovedStatuses.has(job.status) &&
      store.settings.requireJobApproval
    ) {
      job.status = 'pending_verification';
      job.submittedForVerificationAt = new Date().toISOString();
      addAuditLog(req.user!, 'JOB_SUBMITTED_FOR_VERIFICATION', 'job', `"${job.title}" sent for verification.`, job.id);
    } else {
      job.status = parsed.data.status;
    }
    saveStore();
    res.json({ job: enrichJob(job) });
  });

  router.get('/employer/applications', requireAuth, requireRole('employer'), (req: AuthedRequest, res) => {
    const store = getStore();
    const myJobs = store.jobs.filter((j) => j.employerUserId === req.user!.id);
    const myJobIds = new Set(myJobs.map((j) => j.id));
    const list = store.applications
      .filter((a) => myJobIds.has(a.jobId))
      .map((a) => {
        const w = store.users.find((u) => u.id === a.workerUserId);
        const wp = store.workerProfiles.find((p) => p.userId === a.workerUserId);
        return {
          ...a,
          job: myJobs.find((j) => j.id === a.jobId),
          worker: w && wp
            ? {
                userId: w.id,
                fullName: w.fullName,
                workerCode: wp.workerCode,
                mobile: w.mobile,
                city: wp.city,
                state: wp.state,
                skills: wp.skills,
                experienceYears: wp.experienceYears,
                expectedDailyWage: wp.expectedDailyWage,
                availabilityStatus: wp.availabilityStatus,
                verificationStatus: wp.verificationStatus,
              }
            : undefined,
        };
      });
    res.json({ applications: list });
  });

  router.patch('/employer/applications/:id/status', requireAuth, requireRole('employer'), (req: AuthedRequest, res) => {
    const schema = z.object({
      status: z.enum(['Under Review', 'Shortlisted', 'Selected', 'Rejected', 'Completed']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid application status.' });
      return;
    }
    const store = getStore();
    const app = store.applications.find((a) => a.id === req.params.id);
    if (!app) {
      res.status(404).json({ error: 'Application not found.' });
      return;
    }
    const job = store.jobs.find(
      (j) => j.id === app.jobId && j.employerUserId === req.user!.id,
    );
    if (!job) {
      res.status(403).json({ error: 'You cannot modify applications for another employer.' });
      return;
    }
    app.status = parsed.data.status;
    app.updatedAt = new Date().toISOString();
    if (parsed.data.status === 'Selected') {
      recalculateWorkerWage(job.id, app.workerUserId);
    }
    syncBulkCounts(job.id);
    store.notifications.unshift({
      id: makeId('not'),
      userId: app.workerUserId,
      title: `Application ${parsed.data.status}`,
      message: `Your application for ${job.title} is now marked "${parsed.data.status}".`,
      category: 'Application Update',
      channel: 'in_app',
      isRead: false,
      createdAt: new Date().toISOString(),
    });
    addAuditLog(req.user!, 'APPLICATION_STATUS_UPDATED', 'application', `${job.title}: application ${app.id} → ${parsed.data.status}.`, app.id);
    saveStore();
    res.json({ application: app });
  });

  router.get('/employer/workers', requireAuth, requireRole('employer'), (req: AuthedRequest, res) => {
    const store = getStore();
    const q = String(req.query.q || '').trim().toLowerCase();
    const city = String(req.query.city || '').trim().toLowerCase();
    let workers = store.workerProfiles.map((wp) => {
      const u = store.users.find((x) => x.id === wp.userId);
      const cat = store.categories.find((c) => c.id === wp.primaryCategoryId);
      return {
        userId: wp.userId,
        fullName: u?.fullName || 'Worker',
        workerCode: wp.workerCode,
        city: wp.city,
        state: wp.state,
        categoryName: cat?.name || 'General',
        skills: wp.skills,
        experienceYears: wp.experienceYears,
        expectedDailyWage: wp.expectedDailyWage,
        availabilityStatus: wp.availabilityStatus,
        verificationStatus: wp.verificationStatus,
      };
    });
    if (q) {
      workers = workers.filter(
        (w) =>
          w.fullName.toLowerCase().includes(q) ||
          w.categoryName.toLowerCase().includes(q) ||
          w.skills.some((s) => s.toLowerCase().includes(q)),
      );
    }
    if (city && city !== 'all') {
      workers = workers.filter((w) => w.city.toLowerCase().includes(city));
    }
    res.json({ workers });
  });

  router.get('/employer/urgent', requireAuth, requireRole('employer'), (req: AuthedRequest, res) => {
    const store = getStore();
    res.json({
      requests: store.urgentRequests.filter((u) => u.employerUserId === req.user!.id),
    });
  });

  router.get('/employer/bulk', requireAuth, requireRole('employer'), (req: AuthedRequest, res) => {
    const store = getStore();
    res.json({
      requests: store.bulkRequests.filter((b) => b.employerUserId === req.user!.id),
    });
  });

  router.post('/employer/bulk/:id/confirm-workers', requireAuth, requireRole('employer'), (req: AuthedRequest, res) => {
    const schema = z.object({ applicationIds: z.array(z.string()).min(1) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Select at least one worker application.' });
      return;
    }
    const store = getStore();
    const bulk = store.bulkRequests.find(
      (b) => b.id === req.params.id && b.employerUserId === req.user!.id,
    );
    if (!bulk) {
      res.status(404).json({ error: 'Bulk recruitment request not found.' });
      return;
    }
    let confirmed = 0;
    for (const appId of parsed.data.applicationIds) {
      const app = store.applications.find((a) => a.id === appId && a.jobId === bulk.jobId);
      if (app) {
        app.status = 'Selected';
        app.updatedAt = new Date().toISOString();
        recalculateWorkerWage(bulk.jobId, app.workerUserId);
        confirmed += 1;
      }
    }
    syncBulkCounts(bulk.jobId);
    saveStore();
    res.json({ bulk, confirmedCount: confirmed });
  });

  router.patch('/employer/bulk/:id/close', requireAuth, requireRole('employer'), (req: AuthedRequest, res) => {
    const store = getStore();
    const bulk = store.bulkRequests.find(
      (b) => b.id === req.params.id && b.employerUserId === req.user!.id,
    );
    if (!bulk) {
      res.status(404).json({ error: 'Bulk request not found.' });
      return;
    }
    bulk.status = 'closed';
    saveStore();
    res.json({ bulk });
  });

  router.get('/employer/attendance', requireAuth, requireRole('employer'), (req: AuthedRequest, res) => {
    const store = getStore();
    const uid = req.user!.id;
    const myJobs = store.jobs.filter((j) => j.employerUserId === uid);
    const myJobIds = new Set(myJobs.map((j) => j.id));
    const assigned = store.applications
      .filter((a) => myJobIds.has(a.jobId) && (a.status === 'Selected' || a.status === 'Completed'))
      .map((a) => ({
        jobId: a.jobId,
        jobTitle: myJobs.find((j) => j.id === a.jobId)?.title || '',
        workerUserId: a.workerUserId,
        workerName: store.users.find((u) => u.id === a.workerUserId)?.fullName || 'Worker',
      }));
    res.json({
      records: store.attendance.filter((a) => a.employerUserId === uid),
      assignedWorkers: assigned,
    });
  });

  router.post('/employer/attendance', requireAuth, requireRole('employer'), (req: AuthedRequest, res) => {
    const schema = z.object({
      jobId: z.string().min(1),
      workerUserId: z.string().min(1),
      workDate: z.string().min(4),
      checkIn: z.string().default('08:00'),
      checkOut: z.string().default('17:00'),
      hoursWorked: z.number().min(0).max(24),
      status: z.enum(['present', 'half_day', 'absent', 'approved']),
      notes: z.string().max(250).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid attendance data.' });
      return;
    }
    const store = getStore();
    const job = store.jobs.find(
      (j) => j.id === parsed.data.jobId && j.employerUserId === req.user!.id,
    );
    const worker = store.users.find((u) => u.id === parsed.data.workerUserId);
    if (!job || !worker) {
      res.status(404).json({ error: 'Job or worker not found.' });
      return;
    }
    let rec = store.attendance.find(
      (a) =>
        a.jobId === job.id &&
        a.workerUserId === worker.id &&
        a.workDate === parsed.data.workDate,
    );
    if (rec) {
      Object.assign(rec, {
        checkIn: parsed.data.checkIn,
        checkOut: parsed.data.checkOut,
        hoursWorked: parsed.data.hoursWorked,
        status: parsed.data.status,
        notes: parsed.data.notes || '',
        updatedAt: new Date().toISOString(),
      });
    } else {
      rec = {
        id: makeId('att'),
        jobId: job.id,
        jobTitle: job.title,
        workerUserId: worker.id,
        workerName: worker.fullName,
        employerUserId: req.user!.id,
        employerName: job.employerName,
        workDate: parsed.data.workDate,
        checkIn: parsed.data.checkIn,
        checkOut: parsed.data.checkOut,
        hoursWorked: parsed.data.hoursWorked,
        status: parsed.data.status,
        notes: parsed.data.notes || '',
        updatedAt: new Date().toISOString(),
      };
      store.attendance.unshift(rec);
    }
    const wage = recalculateWorkerWage(job.id, worker.id);
    addAuditLog(
      req.user!,
      'ATTENDANCE_MARKED',
      'attendance',
      `${worker.fullName} marked ${parsed.data.status} on ${parsed.data.workDate} (${parsed.data.hoursWorked} hrs).`,
      rec.id,
    );
    saveStore();
    res.json({ record: rec, wage });
  });

  router.get('/employer/wages', requireAuth, requireRole('employer'), (req: AuthedRequest, res) => {
    const store = getStore();
    const uid = req.user!.id;
    res.json({
      wages: store.wages.filter((w) => w.employerUserId === uid),
      payments: store.payments.filter((p) => p.employerUserId === uid),
    });
  });

  router.patch('/employer/wages/:id/adjust', requireAuth, requireRole('employer'), (req: AuthedRequest, res) => {
    const schema = z.object({
      adjustmentAmount: z.number().int().min(-50000).max(50000),
      adjustmentReason: z.string().trim().min(3).max(250),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide adjustment amount and reason.' });
      return;
    }
    const store = getStore();
    const wage = store.wages.find(
      (w) => w.id === req.params.id && w.employerUserId === req.user!.id,
    );
    if (!wage) {
      res.status(404).json({ error: 'Wage record not found.' });
      return;
    }
    wage.adjustmentAmount = parsed.data.adjustmentAmount;
    wage.adjustmentReason = parsed.data.adjustmentReason;
    wage.grossPayable = Math.max(
      0,
      Math.round(wage.dailyWage * wage.approvedDays + wage.adjustmentAmount),
    );
    wage.pendingAmount = Math.max(0, wage.grossPayable - wage.paidAmount);
    wage.updatedAt = new Date().toISOString();
    addAuditLog(
      req.user!,
      'WAGE_ADJUSTMENT',
      'wage',
      `Adjustment ₹${parsed.data.adjustmentAmount} for ${wage.workerName}: ${parsed.data.adjustmentReason}`,
      wage.id,
    );
    saveStore();
    res.json({ wage });
  });

  router.post('/employer/wages/:id/payment', requireAuth, requireRole('employer'), (req: AuthedRequest, res) => {
    const schema = z.object({
      amount: z.number().int().min(1).max(200000),
      paymentMethod: z.enum(['Cash', 'Bank Transfer (Recorded)', 'UPI (Recorded)']),
      referenceNote: z.string().trim().max(240).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid payment amount and method.' });
      return;
    }
    const store = getStore();
    const wage = store.wages.find(
      (w) => w.id === req.params.id && w.employerUserId === req.user!.id,
    );
    if (!wage) {
      res.status(404).json({ error: 'Wage record not found.' });
      return;
    }
    const receiptNo = `WB-RCPT-${new Date().getFullYear()}-${String(store.payments.length + 1).padStart(3, '0')}`;
    const payment = {
      id: makeId('pay'),
      wageRecordId: wage.id,
      jobTitle: wage.jobTitle,
      workerUserId: wage.workerUserId,
      workerName: wage.workerName,
      employerUserId: wage.employerUserId,
      employerName: wage.employerName,
      receiptNo,
      amount: parsed.data.amount,
      paymentMethod: parsed.data.paymentMethod,
      referenceNote: parsed.data.referenceNote || 'Recorded manual settlement',
      recordedAt: new Date().toISOString(),
      recordedByName: req.user!.fullName,
    };
    store.payments.unshift(payment);
    wage.paidAmount += parsed.data.amount;
    wage.pendingAmount = Math.max(0, wage.grossPayable - wage.paidAmount);
    wage.updatedAt = new Date().toISOString();
    store.notifications.unshift({
      id: makeId('not'),
      userId: wage.workerUserId,
      title: 'Wage Payment Recorded',
      message: `₹${parsed.data.amount} payment recorded by ${wage.employerName} (Receipt ${receiptNo}).`,
      category: 'Wage Update',
      channel: 'in_app',
      isRead: false,
      createdAt: new Date().toISOString(),
    });
    addAuditLog(
      req.user!,
      'PAYMENT_RECORDED',
      'payment',
      `Recorded ₹${parsed.data.amount} (${receiptNo}) for ${wage.workerName}.`,
      payment.id,
    );
    saveStore();
    res.status(201).json({ payment, wage });
  });

  router.get('/employer/complaints', requireAuth, requireRole('employer'), (req: AuthedRequest, res) => {
    const store = getStore();
    res.json({
      complaints: store.complaints
        .filter((c) => c.submittedByUserId === req.user!.id)
        .map(sanitizeComplaintForUser),
    });
  });

  router.post('/employer/complaints', requireAuth, requireRole('employer'), (req: AuthedRequest, res) => {
    const schema = z.object({
      subject: z.string().trim().min(4).max(160),
      description: z.string().trim().min(10).max(2000),
      category: z
        .enum([
          'Job Issue',
          'Wage / Payment',
          'Attendance',
          'Verification',
          'Account Access',
          'Safety / Conduct',
          'Technical',
          'General',
        ])
        .optional(),
      relatedJobId: z.string().trim().optional(),
      priority: z.enum(['Low', 'Medium', 'High']).optional(),
      attachments: z.array(attachmentSchema).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide subject and details.' });
      return;
    }
    const { valid: validAttachments, error: attErr } = sanitizeAttachments(parsed.data.attachments);
    if (attErr) {
      res.status(400).json({ error: attErr });
      return;
    }
    const store = getStore();
    const relJob = parsed.data.relatedJobId
      ? store.jobs.find((j) => j.id === parsed.data.relatedJobId && j.employerUserId === req.user!.id)
      : undefined;
    const now = new Date().toISOString();
    const cmpId = makeId('cmp');
    const initialMsg: SupportMessage = {
      id: makeId('smsg'),
      complaintId: cmpId,
      senderId: req.user!.id,
      senderName: req.user!.fullName,
      senderRole: 'employer',
      body: parsed.data.description,
      isInternal: false,
      attachments: validAttachments,
      createdAt: now,
    };
    const item = {
      id: cmpId,
      ticketNo: `WB-TKT-${Math.floor(200 + Math.random() * 799)}`,
      submittedByUserId: req.user!.id,
      submittedByName: req.user!.fullName,
      submittedByRole: 'employer' as const,
      category: (parsed.data.category || 'General') as ComplaintCategory,
      relatedJobId: relJob?.id,
      relatedJobTitle: relJob?.title,
      subject: parsed.data.subject,
      description: parsed.data.description,
      status: 'New' as ComplaintStatus,
      priority: parsed.data.priority || 'Medium',
      attachments: validAttachments,
      messages: [initialMsg],
      escalated: false,
      createdAt: now,
      updatedAt: now,
    };
    store.complaints.unshift(item);
    addAuditLog(req.user!, 'SUPPORT_TICKET_CREATED', 'complaint', `Employer opened ${item.ticketNo}: ${item.subject}`, item.id);
    saveStore();
    res.status(201).json({ complaint: sanitizeComplaintForUser(item) });
  });

  router.post('/employer/complaints/:id/messages', requireAuth, requireRole('employer'), (req: AuthedRequest, res) => {
    const schema = z.object({
      body: z.string().trim().min(1).max(2000),
      attachments: z.array(attachmentSchema).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a message before sending.' });
      return;
    }
    const { valid: validAttachments, error: attErr } = sanitizeAttachments(parsed.data.attachments);
    if (attErr) {
      res.status(400).json({ error: attErr });
      return;
    }
    const store = getStore();
    const cmp = store.complaints.find(
      (c) => c.id === req.params.id && c.submittedByUserId === req.user!.id,
    );
    if (!cmp) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    if (cmp.status === 'Closed') {
      res.status(400).json({ error: 'This conversation is closed.' });
      return;
    }
    const now = new Date().toISOString();
    if (!Array.isArray(cmp.messages)) cmp.messages = [];
    const msg: SupportMessage = {
      id: makeId('smsg'),
      complaintId: cmp.id,
      senderId: req.user!.id,
      senderName: req.user!.fullName,
      senderRole: 'employer',
      body: parsed.data.body,
      isInternal: false,
      attachments: validAttachments,
      createdAt: now,
    };
    cmp.messages.push(msg);
    if (cmp.status === 'Awaiting User' || cmp.status === 'Resolved') {
      cmp.status = 'In Progress';
    }
    cmp.updatedAt = now;
    saveStore();
    res.status(201).json({ complaint: sanitizeComplaintForUser(cmp), message: msg });
  });

  router.get('/employer/notifications', requireAuth, requireRole('employer'), (req: AuthedRequest, res) => {
    const store = getStore();
    res.json({
      notifications: store.notifications.filter((n) => n.userId === req.user!.id),
    });
  });

  // ---------------- ADMIN PANEL (RBAC ENFORCED) ----------------

  router.get('/admin/dashboard', requireAuth, requirePermission('dashboard', 'view'), (_req: AuthedRequest, res) => {
    const store = getStore();
    const workers = store.users.filter((u) => u.role === 'worker');
    const employers = store.users.filter((u) => u.role === 'employer');
    const admins = store.users.filter((u) => isAdminRole(u.role));

    const cityMap = new Map<string, { city: string; jobs: number; workers: number }>();
    for (const j of store.jobs.filter((x) => x.status !== 'removed')) {
      const entry = cityMap.get(j.city) || { city: j.city, jobs: 0, workers: 0 };
      entry.jobs += 1;
      cityMap.set(j.city, entry);
    }
    for (const w of store.workerProfiles) {
      const entry = cityMap.get(w.city) || { city: w.city, jobs: 0, workers: 0 };
      entry.workers += 1;
      cityMap.set(w.city, entry);
    }

    res.json({
      stats: {
        totalWorkers: workers.length,
        totalEmployers: employers.length,
        totalAdmins: admins.length,
        verifiedWorkers: store.workerProfiles.filter((w) => w.verificationStatus === 'approved').length,
        verifiedEmployers: store.employerProfiles.filter((e) => e.verificationStatus === 'approved').length,
        activeJobs: store.jobs.filter((j) => j.status === 'active').length,
        totalApplications: store.applications.length,
        workersHired: store.applications.filter((a) => ['Selected', 'Completed'].includes(a.status)).length,
        pendingVerifications:
          store.employerProfiles.filter((e) => e.verificationStatus === 'pending').length +
          store.jobs.filter((j) => j.status === 'pending_verification' || j.status === 'under_review').length,
        urgentRecruitment: store.urgentRequests.length,
        bulkRecruitment: store.bulkRequests.length,
        openComplaints: store.complaints.filter((c) => ['Open', 'Assigned', 'In Progress'].includes(c.status)).length,
      },
      charts: {
        cityActivity: Array.from(cityMap.values()),
        categoryJobs: store.categories.map((c) => ({
          name: c.name.split(' ')[0],
          jobs: store.jobs.filter((j) => j.categoryId === c.id).length,
        })).filter((x) => x.jobs > 0),
        applicationPipeline: [
          { stage: 'Applied', count: store.applications.filter((a) => a.status === 'Applied').length },
          { stage: 'Review', count: store.applications.filter((a) => a.status === 'Under Review').length },
          { stage: 'Shortlisted', count: store.applications.filter((a) => a.status === 'Shortlisted').length },
          { stage: 'Selected', count: store.applications.filter((a) => a.status === 'Selected').length },
          { stage: 'Completed', count: store.applications.filter((a) => a.status === 'Completed').length },
        ],
        registrationTrend: [
          { month: 'Oct', workers: 1, employers: 1, jobs: 1 },
          { month: 'Nov', workers: 3, employers: 2, jobs: 2 },
          { month: 'Dec', workers: workers.length, employers: employers.length, jobs: store.jobs.length },
        ],
      },
      recentLogs: store.auditLogs.slice(0, 8),
      isDemoLabel: true,
    });
  });

  router.get('/admin/workers', requireAuth, requirePermission('workers', 'view'), (_req, res) => {
    const store = getStore();
    const list = store.users
      .filter((u) => u.role === 'worker')
      .map((u) => {
        const profile = store.workerProfiles.find((p) => p.userId === u.id);
        const cat = profile ? store.categories.find((c) => c.id === profile.primaryCategoryId) : undefined;
        return {
          ...toPublicUser(u),
          profile,
          categoryName: cat?.name || 'General',
        };
      });
    res.json({ workers: list });
  });

  router.patch('/admin/workers/:id', requireAuth, requirePermission('workers', 'edit'), (req: AuthedRequest, res) => {
    const schema = z.object({
      accountStatus: z.enum(['active', 'inactive', 'blocked']).optional(),
      verificationStatus: z.enum(['pending', 'approved', 'rejected']).optional(),
      reason: z.string().max(300).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid worker update.' });
      return;
    }
    const store = getStore();
    const user = store.users.find((u) => u.id === req.params.id && u.role === 'worker');
    const wp = store.workerProfiles.find((p) => p.userId === req.params.id);
    if (!user || !wp) {
      res.status(404).json({ error: 'Worker not found.' });
      return;
    }
    if (parsed.data.accountStatus) user.accountStatus = parsed.data.accountStatus;
    if (parsed.data.verificationStatus) {
      wp.verificationStatus = parsed.data.verificationStatus;
      if (parsed.data.reason) wp.rejectionReason = parsed.data.reason;
    }
    addAuditLog(req.user!, 'WORKER_UPDATED', 'worker', `Updated ${user.fullName}`, user.id);
    saveStore();
    res.json({ user: toPublicUser(user), profile: wp });
  });

  router.get('/admin/employers', requireAuth, requirePermission('employers', 'view'), (_req, res) => {
    const store = getStore();
    const list = store.users
      .filter((u) => u.role === 'employer')
      .map((u) => ({
        ...toPublicUser(u),
        profile: store.employerProfiles.find((p) => p.userId === u.id),
        jobsCount: store.jobs.filter((j) => j.employerUserId === u.id).length,
      }));
    res.json({ employers: list });
  });

  router.patch('/admin/employers/:id', requireAuth, (req: AuthedRequest, res) => {
    addAuditLog(
      req.user!,
      'EMPLOYER_ACCESS_CHANGE_DENIED',
      'employer',
      `Unauthorized attempt by ${req.user!.role} to modify employer access/verification.`,
      String(req.params.id),
      'denied',
    );
    saveStore();
    res.status(403).json({
      error: 'Only the Verification Manager is authorized to approve, reject, revoke, or restore Employer access.',
    });
  });

  router.get('/admin/verifications', requireAuth, requireRole('verification_manager'), (_req, res) => {
    const store = getStore();
    const employers = store.employerProfiles.map((ep) => ({
      ...ep,
      user: toPublicUser(store.users.find((u) => u.id === ep.userId)!),
    }));
    res.json({
      workers: [],
      employers,
      history: store.verificationHistory.filter((h) => h.subjectType !== 'worker'),
    });
  });

  router.post(
    '/admin/verifications/:type/:id/decision',
    requireAuth,
    (req: AuthedRequest, res) => {
      if (req.params.type === 'worker') {
        res.status(403).json({
          error: 'Worker profile approval and rejection is excluded. Only Employer and Job postings require verification.',
        });
        return;
      }
      const effectiveRole = req.activeRole || req.user!.role;
      if (effectiveRole !== 'verification_manager') {
        addAuditLog(
          req.user!,
          'EMPLOYER_VERIFICATION_DENIED',
          'employer',
          `Unauthorized attempt by ${effectiveRole} to decide employer verification.`,
          String(req.params.id),
          'denied',
        );
        saveStore();
        res.status(403).json({
          error: 'Only the Verification Manager is authorized to verify, reject, revoke, or restore Employer access.',
        });
        return;
      }
      const rawDecision = String(req.body?.decision || '');
      if (!['approved', 'rejected', 'revoked', 'restored'].includes(rawDecision)) {
        res.status(400).json({ error: 'Invalid verification decision.' });
        return;
      }
      const decision = rawDecision as 'approved' | 'rejected' | 'revoked' | 'restored';
      const checklist = Array.isArray(req.body?.checklist) ? req.body.checklist.map(String) : [];
      const reason = String(req.body?.reason || '').trim().slice(0, 400);
      if ((decision === 'rejected' || decision === 'revoked') && reason.length < 3) {
        res.status(400).json({
          error: decision === 'revoked' ? 'Provide a reason for revoking employer access.' : 'Provide a rejection reason.',
        });
        return;
      }

      const store = getStore();
      const ep = store.employerProfiles.find((p) => p.userId === req.params.id);
      const empUser = store.users.find((u) => u.id === req.params.id && u.role === 'employer');
      if (!ep || !empUser) {
        res.status(404).json({ error: 'Employer record not found.' });
        return;
      }
      const now = new Date().toISOString();
      if (decision === 'approved' || decision === 'restored') {
        ep.verificationStatus = 'approved';
        ep.rejectionReason = '';
        empUser.accountStatus = 'active';
        ep.documents.forEach((d) => (d.verificationStatus = 'approved'));
        for (const j of store.jobs) {
          if (j.employerUserId === ep.userId) j.employerVerified = true;
        }
      } else if (decision === 'revoked') {
        ep.verificationStatus = 'revoked';
        ep.rejectionReason = reason;
        empUser.accountStatus = 'suspended';
        bumpTokenVersion(empUser);
        for (const j of store.jobs) {
          if (j.employerUserId === ep.userId) j.employerVerified = false;
        }
      } else {
        ep.verificationStatus = 'rejected';
        ep.rejectionReason = reason;
        ep.documents.forEach((d) => (d.verificationStatus = 'rejected'));
        for (const j of store.jobs) {
          if (j.employerUserId === ep.userId) j.employerVerified = false;
        }
      }
      const subjectName = ep.businessName;

      store.verificationHistory.unshift({
        id: makeId('vh'),
        subjectType: 'employer',
        subjectId: empUser.id,
        subjectName,
        reviewedByName: req.user!.fullName,
        decision,
        checklist,
        reason:
          reason ||
          (decision === 'restored'
            ? 'Employer access restored by Verification Manager.'
            : 'All verification checklist items approved.'),
        decidedAt: now,
      });
      store.notifications.unshift({
        id: makeId('not'),
        userId: empUser.id,
        title:
          decision === 'approved'
            ? 'Employer Access Approved'
            : decision === 'restored'
              ? 'Employer Access Restored'
              : decision === 'revoked'
                ? 'Employer Access Revoked'
                : 'Employer Verification Rejected',
        message:
          decision === 'approved'
            ? 'Your WorkBridge employer profile has been verified and approved.'
            : decision === 'restored'
              ? 'Your WorkBridge employer access has been restored by the Verification Manager.'
              : decision === 'revoked'
                ? `Your employer access has been revoked: ${reason}`
                : `Verification rejected: ${reason}`,
        category: 'Verification Update',
        channel: 'in_app',
        isRead: false,
        createdAt: now,
      });
      addAuditLog(
        req.user!,
        `EMPLOYER_${decision.toUpperCase()}`,
        'employer',
        `${subjectName} employer access ${decision}. ${reason}`.trim(),
        empUser.id,
      );
      saveStore();
      res.json({ ok: true, decision, verificationStatus: ep.verificationStatus, accountStatus: empUser.accountStatus });
    },
  );

  router.post('/admin/categories', requireAuth, requirePermission('categories', 'create'), (req: AuthedRequest, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(80),
      description: z.string().trim().max(240),
      iconName: z.string().trim().max(40).default('Briefcase'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a valid category name.' });
      return;
    }
    const store = getStore();
    const cat = {
      id: makeId('cat'),
      name: parsed.data.name,
      slug: parsed.data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      description: parsed.data.description,
      iconName: parsed.data.iconName,
      isActive: true,
    };
    store.categories.push(cat);
    addAuditLog(req.user!, 'CATEGORY_CREATED', 'category', `Created category ${cat.name}`, cat.id);
    saveStore();
    res.status(201).json({ category: cat });
  });

  router.patch('/admin/categories/:id/toggle', requireAuth, requirePermission('categories', 'edit'), (req: AuthedRequest, res) => {
    const store = getStore();
    const cat = store.categories.find((c) => c.id === req.params.id);
    if (!cat) {
      res.status(404).json({ error: 'Category not found.' });
      return;
    }
    cat.isActive = !cat.isActive;
    saveStore();
    res.json({ category: cat });
  });

  router.get('/admin/jobs', requireAuth, requirePermission('jobs', 'view'), (_req, res) => {
    const store = getStore();
    res.json({
      jobs: store.jobs.filter((j) => j.status !== 'removed').map(enrichJob),
    });
  });

  router.patch('/admin/jobs/:id/status', requireAuth, requirePermission('jobs', 'edit'), (req: AuthedRequest, res) => {
    const schema = z.object({
      status: z.enum(['active', 'paused', 'closed', 'removed']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid status.' });
      return;
    }
    const store = getStore();
    const job = store.jobs.find((j) => j.id === req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }
    if (
      parsed.data.status === 'active' &&
      ['pending_verification', 'under_review', 'changes_required', 'rejected'].includes(job.status)
    ) {
      addAuditLog(
        req.user!,
        'JOB_VERIFICATION_DENIED',
        'job',
        `Unauthorized attempt by ${req.user!.role} to approve unverified job "${job.title}".`,
        job.id,
        'denied',
      );
      saveStore();
      res.status(403).json({
        error: 'Only the Verification Manager can verify and approve Employer job postings.',
      });
      return;
    }
    job.status = parsed.data.status;
    addAuditLog(req.user!, 'JOB_STATUS_CHANGED', 'job', `${job.title} → ${parsed.data.status}`, job.id);
    saveStore();
    res.json({ job: enrichJob(job) });
  });

  router.get('/admin/applications', requireAuth, requirePermission('applications', 'view'), (_req, res) => {
    const store = getStore();
    const list = store.applications.map((a) => ({
      ...a,
      job: store.jobs.find((j) => j.id === a.jobId),
      workerName: store.users.find((u) => u.id === a.workerUserId)?.fullName || 'Worker',
    }));
    res.json({ applications: list });
  });

  router.get('/admin/recruitment', requireAuth, requirePermission('recruitment', 'view'), (_req, res) => {
    const store = getStore();
    res.json({
      urgent: store.urgentRequests,
      bulk: store.bulkRequests,
    });
  });

  router.get('/admin/attendance-wages', requireAuth, requirePermission('attendance_wages', 'view'), (_req, res) => {
    const store = getStore();
    res.json({
      attendance: store.attendance,
      wages: store.wages,
      payments: store.payments,
    });
  });

  router.get('/admin/complaints', requireAuth, (req: AuthedRequest, res) => {
    addAuditLog(
      req.user!,
      'COMPLAINTS_ACCESS_DENIED',
      'complaint',
      `Unauthorized attempt by ${req.user!.role} to access /admin/complaints.`,
      undefined,
      'denied',
    );
    saveStore();
    res.status(403).json({
      error:
        req.user!.role === 'super_admin'
          ? 'Use the read-only Support Monitoring panel to inspect support conversations.'
          : 'Only the Support Manager is authorized to view and handle complaints and queries.',
    });
  });

  router.patch('/admin/complaints/:id', requireAuth, (req: AuthedRequest, res) => {
    addAuditLog(
      req.user!,
      'COMPLAINT_MUTATION_DENIED',
      'complaint',
      `Unauthorized attempt by ${req.user!.role} to modify complaint ${req.params.id}.`,
      String(req.params.id),
      'denied',
    );
    saveStore();
    res.status(403).json({
      error: 'Only the Support Manager can reply to, update, resolve, or close complaints and queries. Staff reassignment is disabled.',
    });
  });

  router.get('/admin/notifications', requireAuth, requirePermission('notifications', 'view'), (_req, res) => {
    const store = getStore();
    res.json({
      notifications: store.notifications.slice(0, 60),
      templates: store.notificationTemplates,
    });
  });

  router.post('/admin/notifications/broadcast', requireAuth, requirePermission('notifications', 'create'), (req: AuthedRequest, res) => {
    const schema = z.object({
      title: z.string().trim().min(3).max(140),
      message: z.string().trim().min(5).max(800),
      targetRole: z.enum(['all', 'worker', 'employer', 'admin']),
      channel: z.enum(['in_app', 'email', 'sms', 'push', 'whatsapp']).default('in_app'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Complete notification title and message.' });
      return;
    }
    const store = getStore();
    const recipients = store.users.filter((u) => {
      if (parsed.data.targetRole === 'all') return true;
      if (parsed.data.targetRole === 'admin') return isAdminRole(u.role);
      return u.role === parsed.data.targetRole;
    });
    for (const u of recipients) {
      store.notifications.unshift({
        id: makeId('not'),
        userId: u.id,
        title: parsed.data.title,
        message: parsed.data.message,
        category: 'Platform Announcement',
        channel: parsed.data.channel,
        isRead: false,
        createdAt: new Date().toISOString(),
      });
    }
    addAuditLog(
      req.user!,
      'NOTIFICATION_BROADCAST',
      'notification',
      `Sent "${parsed.data.title}" to ${recipients.length} users (${parsed.data.targetRole}).`,
    );
    saveStore();
    res.status(201).json({ sentCount: recipients.length });
  });

  router.get('/admin/reports', requireAuth, requirePermission('reports', 'view'), (req, res) => {
    const store = getStore();
    const city = String(req.query.city || '').trim().toLowerCase();
    let jobs = store.jobs.filter((j) => j.status !== 'removed');
    if (city && city !== 'all') {
      jobs = jobs.filter((j) => j.city.toLowerCase().includes(city));
    }
    const format = String(req.query.format || 'json');
    if (format === 'csv') {
      const header = ['Job ID', 'Title', 'Employer', 'Category', 'City', 'Daily Wage (INR)', 'Vacancies', 'Status', 'Urgent', 'Bulk']
        .map(csvCell)
        .join(',');
      const rows = jobs.map((j) =>
        [j.id, j.title, j.employerName, j.categoryName, j.city, j.dailyWage, j.vacancies, j.status, j.isUrgent ? 'Yes' : 'No', j.isBulk ? 'Yes' : 'No']
          .map(csvCell)
          .join(','),
      );
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="workbridge-jobs-report.csv"');
      res.send([header, ...rows].join('\n'));
      return;
    }
    res.json({
      generatedAt: new Date().toISOString(),
      summary: {
        workers: store.users.filter((u) => u.role === 'worker').length,
        employers: store.users.filter((u) => u.role === 'employer').length,
        jobs: jobs.length,
        applications: store.applications.length,
        urgentCount: store.urgentRequests.length,
        bulkCount: store.bulkRequests.length,
        attendanceLogs: store.attendance.length,
        grossWages: store.wages.reduce((s, w) => s + w.grossPayable, 0),
        paidWages: store.wages.reduce((s, w) => s + w.paidAmount, 0),
        complaints: store.complaints.length,
      },
      jobs: jobs.map(enrichJob),
    });
  });

  // Super Admin only: Roles, Permissions & Admin Accounts
  router.get('/admin/roles', requireAuth, requireRole('super_admin'), (_req, res) => {
    res.json({
      roles: getStore().roles,
      modules: ALL_MODULES,
      actions: ALL_ACTIONS,
    });
  });

  router.put('/admin/roles/:id/permissions', requireAuth, requireRole('super_admin'), (req: AuthedRequest, res) => {
    const store = getStore();
    const role = store.roles.find((r) => r.id === req.params.id);
    if (!role) {
      res.status(404).json({ error: 'Role not found.' });
      return;
    }
    if (role.slug === 'super_admin') {
      res.status(400).json({ error: 'Super Admin permissions are locked to protect role boundaries.' });
      return;
    }
    const incoming = req.body?.permissions;
    if (!incoming || typeof incoming !== 'object') {
      res.status(400).json({ error: 'Invalid permission matrix.' });
      return;
    }
    const sanitized: PermissionMap = { ...incoming };
    // Never allow bypassing the strict Role Authority Matrix
    if (role.slug === 'admin') {
      delete sanitized.verifications;
      delete sanitized.complaints;
      if (Array.isArray(sanitized.employers)) {
        sanitized.employers = sanitized.employers.filter((a) => a === 'view' || a === 'export');
      }
      if (Array.isArray(sanitized.jobs)) {
        sanitized.jobs = sanitized.jobs.filter((a) => a !== 'approve' && a !== 'reject');
      }
      if (Array.isArray(sanitized.workers)) {
        sanitized.workers = sanitized.workers.filter((a) => a !== 'approve' && a !== 'reject');
      }
    } else if (role.slug === 'verification_manager') {
      delete sanitized.complaints;
      sanitized.verifications = ['view', 'approve', 'reject'];
      sanitized.employers = ['view', 'approve', 'reject'];
      sanitized.jobs = ['view', 'approve', 'reject'];
    } else if (role.slug === 'support_manager') {
      delete sanitized.verifications;
      if (Array.isArray(sanitized.employers)) {
        sanitized.employers = sanitized.employers.filter((a) => a === 'view');
      }
      if (Array.isArray(sanitized.jobs)) {
        sanitized.jobs = sanitized.jobs.filter((a) => a === 'view');
      }
    }
    role.permissions = sanitized;
    addAuditLog(
      req.user!,
      'PERMISSIONS_UPDATED',
      'role',
      `Updated permission matrix for ${role.name}`,
      role.id,
    );
    saveStore();
    res.json({ role });
  });

  router.get('/admin/admins', requireAuth, requireRole('super_admin'), (_req, res) => {
    const store = getStore();
    res.json({
      admins: store.users.filter((u) => isAdminRole(u.role)).map((u) => toPublicUser(u)),
    });
  });

  router.post('/admin/admins', requireAuth, requireRole('super_admin'), (req: AuthedRequest, res) => {
    const schema = z.object({
      fullName: z.string().trim().min(2).max(120),
      email: z.string().trim().email().max(191),
      mobile: z.string().trim().min(8).max(16),
      password: z.string().min(8).max(128),
      role: z.enum(['admin', 'verification_manager', 'support_manager']),
      accountStatus: z.enum(['active', 'pending_verification']).optional(),
      allowedPortalRoles: z.array(z.enum(['worker', 'employer'])).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Complete all admin account fields (password min 8 chars).' });
      return;
    }
    const store = getStore();
    const emailLower = parsed.data.email.toLowerCase();
    if (store.users.some((u) => u.email.toLowerCase() === emailLower)) {
      res.status(409).json({ error: 'Email is already registered.' });
      return;
    }
    const allowedPortalRoles =
      parsed.data.role === 'admin'
        ? Array.from(new Set(parsed.data.allowedPortalRoles || []))
        : [];
    const user: StoredUser = {
      id: makeId('usr_adm'),
      fullName: parsed.data.fullName,
      email: emailLower,
      mobile: parsed.data.mobile,
      role: parsed.data.role,
      accountStatus: parsed.data.accountStatus || 'active',
      emailVerified: true,
      mobileVerified: true,
      createdAt: new Date().toISOString(),
      passwordHash: hashPassword(parsed.data.password),
      tokenVersion: 1,
      preferredLanguage: 'en',
      allowedPortalRoles,
    };
    store.users.push(user);
    addAuditLog(
      req.user!,
      user.accountStatus === 'pending_verification' ? 'ADMIN_REQUEST_CREATED' : 'ADMIN_CREATED',
      'user',
      `Created ${user.role} (${user.accountStatus}): ${user.email}`,
      user.id,
    );
    saveStore();
    res.status(201).json({ admin: toPublicUser(user) });
  });

  router.patch('/admin/admins/:id', requireAuth, requireRole('super_admin'), (req: AuthedRequest, res) => {
    const schema = z.object({
      fullName: z.string().trim().min(2).max(120).optional(),
      mobile: z.string().trim().min(8).max(16).optional(),
      accountStatus: z
        .enum(['active', 'inactive', 'suspended', 'blocked', 'pending_verification', 'rejected'])
        .optional(),
      role: z.enum(['admin', 'verification_manager', 'support_manager']).optional(),
      allowedPortalRoles: z.array(z.enum(['worker', 'employer'])).optional(),
      revokeSessions: z.boolean().optional(),
      reason: z.string().trim().max(300).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid admin update.' });
      return;
    }
    const store = getStore();
    const target = store.users.find((u) => u.id === req.params.id && isAdminRole(u.role));
    if (!target || target.role === 'super_admin') {
      res.status(400).json({ error: 'Target administrator cannot be modified here.' });
      return;
    }
    const changes: string[] = [];
    let shouldRevoke = Boolean(parsed.data.revokeSessions);

    if (parsed.data.fullName && parsed.data.fullName !== target.fullName) {
      target.fullName = parsed.data.fullName;
      changes.push('name');
    }
    if (parsed.data.mobile && parsed.data.mobile !== target.mobile) {
      target.mobile = parsed.data.mobile;
      changes.push('mobile');
    }
    const previousStatus = target.accountStatus;
    if (parsed.data.accountStatus && parsed.data.accountStatus !== target.accountStatus) {
      target.accountStatus = parsed.data.accountStatus;
      changes.push(`status->${parsed.data.accountStatus}`);
      if (parsed.data.accountStatus !== 'active') shouldRevoke = true;
    }
    if (parsed.data.role && parsed.data.role !== target.role) {
      target.role = parsed.data.role;
      changes.push(`role->${parsed.data.role}`);
      if (parsed.data.role !== 'admin') {
        target.allowedPortalRoles = [];
      }
      shouldRevoke = true;
    }
    if (parsed.data.allowedPortalRoles !== undefined) {
      const nextPortals =
        target.role === 'admin' ? Array.from(new Set(parsed.data.allowedPortalRoles)) : [];
      target.allowedPortalRoles = nextPortals;
      changes.push(`portals->${nextPortals.join(',') || 'none'}`);
      shouldRevoke = true;
    }
    if (shouldRevoke) {
      bumpTokenVersion(target);
      changes.push('sessions_revoked');
    }
    const reasonSuffix = parsed.data.reason ? ` Reason: ${parsed.data.reason}` : '';
    const auditAction =
      parsed.data.accountStatus === 'active' && previousStatus === 'pending_verification'
        ? 'ADMIN_APPROVED'
        : parsed.data.accountStatus === 'rejected'
          ? 'ADMIN_REJECTED'
          : parsed.data.accountStatus && parsed.data.accountStatus !== 'active'
            ? 'ADMIN_ACCESS_REVOKED'
            : 'ADMIN_UPDATED';
    addAuditLog(
      req.user!,
      auditAction,
      'user',
      `Updated admin ${target.email} (${changes.join(', ') || 'no changes'})${reasonSuffix}`,
      target.id,
    );
    saveStore();
    res.json({ admin: toPublicUser(target) });
  });

  router.post('/admin/admins/:id/reset-password', requireAuth, requireRole('super_admin'), (req: AuthedRequest, res) => {
    const schema = z.object({
      newPassword: z.string().min(8).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'New password must be at least 8 characters.' });
      return;
    }
    const store = getStore();
    const target = store.users.find((u) => u.id === req.params.id && isAdminRole(u.role));
    if (!target || target.role === 'super_admin') {
      res.status(400).json({ error: 'Target administrator password cannot be reset here.' });
      return;
    }
    target.passwordHash = hashPassword(parsed.data.newPassword);
    bumpTokenVersion(target);
    addAuditLog(
      req.user!,
      'ADMIN_PASSWORD_RESET',
      'user',
      `Password reset and active sessions invalidated for ${target.email}`,
      target.id,
    );
    saveStore();
    res.json({ ok: true, admin: toPublicUser(target) });
  });

  // Read-only immutable Activity Logs (Admin & Super Admin ONLY)
  router.get('/admin/audit-logs', requireAuth, requireRole('super_admin', 'admin'), (req, res) => {
    const store = getStore();
    const q = String(req.query.q || '').trim().toLowerCase();
    const roleFilter = String(req.query.role || 'all').trim();
    const actionFilter = String(req.query.action || req.query.activityType || 'all').trim();
    const dateFrom = String(req.query.dateFrom || '').trim();
    const dateTo = String(req.query.dateTo || '').trim();
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const pageSize = Math.min(100, Math.max(5, parseInt(String(req.query.pageSize || '20'), 10) || 20));

    const userRoleMap = new Map(store.users.map((u) => [u.id, u.role]));
    const enriched = store.auditLogs.map((l) => ({
      ...l,
      actorRole: l.actorRole || (l.actorUserId ? userRoleMap.get(l.actorUserId) : undefined),
      module: l.module || l.entityType,
      status: l.status || 'success',
    }));

    const actionTypes = Array.from(new Set(enriched.map((l) => l.action))).sort();

    let filtered = enriched.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    if (roleFilter && roleFilter !== 'all') {
      filtered = filtered.filter((l) => l.actorRole === roleFilter);
    }
    if (actionFilter && actionFilter !== 'all') {
      filtered = filtered.filter((l) => l.action === actionFilter);
    }
    if (dateFrom) {
      filtered = filtered.filter((l) => l.createdAt.slice(0, 10) >= dateFrom);
    }
    if (dateTo) {
      filtered = filtered.filter((l) => l.createdAt.slice(0, 10) <= dateTo);
    }
    if (q) {
      filtered = filtered.filter(
        (l) =>
          l.actorName.toLowerCase().includes(q) ||
          l.action.toLowerCase().includes(q) ||
          l.details.toLowerCase().includes(q) ||
          (l.module || '').toLowerCase().includes(q) ||
          (l.entityId || '').toLowerCase().includes(q),
      );
    }

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * pageSize;

    res.json({
      logs: filtered.slice(start, start + pageSize),
      total,
      page: safePage,
      pageSize,
      totalPages,
      actionTypes,
      readOnly: true,
    });
  });

  // Explicitly block any mutation or deletion of Activity Logs
  for (const method of ['post', 'put', 'patch', 'delete'] as const) {
    router[method]('/admin/audit-logs', requireAuth, (_req, res) => {
      res.status(405).json({ error: 'Activity logs are read-only and cannot be modified or deleted.' });
    });
    router[method]('/admin/audit-logs/:id', requireAuth, (_req, res) => {
      res.status(405).json({ error: 'Activity logs are read-only and cannot be modified or deleted.' });
    });
  }

  router.get('/admin/settings', requireAuth, requirePermission('settings', 'view'), (_req, res) => {
    res.json({ settings: getStore().settings });
  });

  router.put('/admin/settings', requireAuth, requireRole('super_admin'), (req: AuthedRequest, res) => {
    const schema = z.object({
      platformName: z.string().trim().min(2).max(120).optional(),
      tagline: z.string().trim().max(160).optional(),
      supportEmail: z.string().trim().email().max(191).optional(),
      supportPhone: z.string().trim().max(40).optional(),
      officeAddress: z.string().trim().max(300).optional(),
      requireJobApproval: z.boolean().optional(),
      otpDemoMode: z.boolean().optional(),
      termsSummary: z.string().trim().max(2000).optional(),
      privacySummary: z.string().trim().max(2000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid settings payload.' });
      return;
    }
    const store = getStore();
    Object.assign(store.settings, parsed.data);
    addAuditLog(req.user!, 'SETTINGS_UPDATED', 'settings', 'Updated platform configuration.');
    saveStore();
    res.json({ settings: store.settings });
  });

  // ---------------- VERIFICATION MANAGER PORTAL ----------------

  function requireVerifier(req: AuthedRequest, res: Response, next: NextFunction): void {
    const role = req.activeRole || req.user?.role;
    if (!req.user || role !== 'verification_manager') {
      res.status(403).json({ error: 'Verification Manager access required.' });
      return;
    }
    next();
  }

  router.get('/verification/dashboard', requireAuth, requireVerifier, (_req, res) => {
    const store = getStore();
    const nonRemoved = store.jobs.filter((j) => j.status !== 'removed' && j.status !== 'draft');
    res.json({
      stats: {
        totalSubmitted: nonRemoved.length,
        awaitingVerification: nonRemoved.filter((j) => j.status === 'pending_verification').length,
        underReview: nonRemoved.filter((j) => j.status === 'under_review').length,
        approved: nonRemoved.filter((j) => j.status === 'active' || j.status === 'paused' || j.status === 'closed').length,
        rejected: nonRemoved.filter((j) => j.status === 'rejected').length,
        changesRequired: nonRemoved.filter((j) => j.status === 'changes_required').length,
        pendingEmployers: store.employerProfiles.filter((e) => e.verificationStatus === 'pending').length,
        revokedEmployers: store.employerProfiles.filter((e) => e.verificationStatus === 'revoked').length,
      },
      recentHistory: store.verificationHistory.filter((h) => h.subjectType === 'job' || h.subjectType === 'employer').slice(0, 12),
    });
  });

  // Verification Manager exclusive Employer / Job Provider Access Control
  router.get('/verification/employers', requireAuth, requireVerifier, (req: AuthedRequest, res) => {
    const store = getStore();
    const statusFilter = String(req.query.status || 'all').trim();
    const q = String(req.query.q || '').trim().toLowerCase();

    let employers = store.employerProfiles
      .map((ep) => {
        const empUser = store.users.find((u) => u.id === ep.userId);
        if (!empUser) return null;
        return {
          ...ep,
          user: toPublicUser(empUser),
          jobsCount: store.jobs.filter((j) => j.employerUserId === empUser.id && j.status !== 'removed').length,
          history: store.verificationHistory
            .filter((h) => h.subjectType === 'employer' && h.subjectId === empUser.id)
            .slice(0, 10),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    if (statusFilter !== 'all') {
      employers = employers.filter((e) => e.verificationStatus === statusFilter);
    }
    if (q) {
      employers = employers.filter(
        (e) =>
          e.businessName.toLowerCase().includes(q) ||
          e.user.fullName.toLowerCase().includes(q) ||
          e.user.email.toLowerCase().includes(q) ||
          e.employerCode.toLowerCase().includes(q) ||
          e.city.toLowerCase().includes(q),
      );
    }

    res.json({
      employers,
      history: store.verificationHistory.filter((h) => h.subjectType === 'employer').slice(0, 40),
    });
  });

  router.post('/verification/employers/:id/decision', requireAuth, requireVerifier, (req: AuthedRequest, res) => {
    const schema = z.object({
      decision: z.enum(['approved', 'rejected', 'revoked', 'restored']),
      reason: z.string().trim().max(500).optional(),
      checklist: z.array(z.string().trim().max(160)).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid employer access decision.' });
      return;
    }
    const { decision, reason = '', checklist = [] } = parsed.data;
    if ((decision === 'rejected' || decision === 'revoked') && reason.trim().length < 5) {
      res.status(400).json({
        error:
          decision === 'revoked'
            ? 'Provide a clear reason for revoking employer access (min 5 characters).'
            : 'Provide a clear rejection reason (min 5 characters).',
      });
      return;
    }

    const store = getStore();
    const ep = store.employerProfiles.find((p) => p.userId === req.params.id);
    const empUser = store.users.find((u) => u.id === req.params.id && u.role === 'employer');
    if (!ep || !empUser) {
      res.status(404).json({ error: 'Employer record not found.' });
      return;
    }

    const now = new Date().toISOString();
    if (decision === 'approved' || decision === 'restored') {
      ep.verificationStatus = 'approved';
      ep.rejectionReason = '';
      empUser.accountStatus = 'active';
      ep.documents.forEach((d) => (d.verificationStatus = 'approved'));
      for (const j of store.jobs) {
        if (j.employerUserId === empUser.id) j.employerVerified = true;
      }
    } else if (decision === 'revoked') {
      ep.verificationStatus = 'revoked';
      ep.rejectionReason = reason;
      empUser.accountStatus = 'suspended';
      bumpTokenVersion(empUser);
      for (const j of store.jobs) {
        if (j.employerUserId === empUser.id) j.employerVerified = false;
      }
    } else {
      ep.verificationStatus = 'rejected';
      ep.rejectionReason = reason;
      ep.documents.forEach((d) => (d.verificationStatus = 'rejected'));
      for (const j of store.jobs) {
        if (j.employerUserId === empUser.id) j.employerVerified = false;
      }
    }

    store.verificationHistory.unshift({
      id: makeId('vh'),
      subjectType: 'employer',
      subjectId: empUser.id,
      subjectName: ep.businessName,
      reviewedByName: req.user!.fullName,
      decision,
      checklist,
      reason:
        reason ||
        (decision === 'restored'
          ? 'Employer access restored by Verification Manager.'
          : 'All employer verification checks passed.'),
      decidedAt: now,
    });
    store.notifications.unshift({
      id: makeId('not'),
      userId: empUser.id,
      title:
        decision === 'approved'
          ? 'Employer Access Approved'
          : decision === 'restored'
            ? 'Employer Access Restored'
            : decision === 'revoked'
              ? 'Employer Access Revoked'
              : 'Employer Verification Rejected',
      message:
        decision === 'approved'
          ? 'Your WorkBridge employer profile has been verified and approved.'
          : decision === 'restored'
            ? 'Your WorkBridge employer access has been restored by the Verification Manager.'
            : decision === 'revoked'
              ? `Your employer access has been revoked: ${reason}. Historical records remain preserved.`
              : `Verification rejected: ${reason}`,
      category: 'Verification Update',
      channel: 'in_app',
      isRead: false,
      createdAt: now,
    });
    addAuditLog(
      req.user!,
      `EMPLOYER_${decision.toUpperCase()}`,
      'employer',
      `${ep.businessName} → ${decision}. ${reason}`.trim(),
      empUser.id,
    );
    saveStore();
    res.json({
      ok: true,
      decision,
      employer: {
        ...ep,
        user: toPublicUser(empUser),
      },
    });
  });

  router.get('/verification/jobs', requireAuth, requireVerifier, (req, res) => {
    const store = getStore();
    const status = String(req.query.status || 'all').trim();
    const q = String(req.query.q || '').trim().toLowerCase();
    let jobs = store.jobs.filter((j) => j.status !== 'removed' && j.status !== 'draft');
    if (status && status !== 'all') {
      if (status === 'approved') {
        jobs = jobs.filter((j) => j.status === 'active' || j.status === 'paused' || j.status === 'closed');
      } else {
        jobs = jobs.filter((j) => j.status === status);
      }
    }
    if (q) {
      jobs = jobs.filter(
        (j) =>
          j.title.toLowerCase().includes(q) ||
          j.employerName.toLowerCase().includes(q) ||
          j.city.toLowerCase().includes(q) ||
          j.categoryName.toLowerCase().includes(q),
      );
    }

    const enriched = jobs.map((job) => {
      const empProfile = store.employerProfiles.find((e) => e.userId === job.employerUserId);
      const empUser = store.users.find((u) => u.id === job.employerUserId);
      const duplicateTitleCount = store.jobs.filter(
        (other) =>
          other.id !== job.id &&
          other.status !== 'removed' &&
          other.employerUserId === job.employerUserId &&
          other.title.trim().toLowerCase() === job.title.trim().toLowerCase(),
      ).length;
      return {
        ...enrichJob(job),
        employerDetails: empProfile
          ? {
              businessName: empProfile.businessName,
              employerCode: empProfile.employerCode,
              businessCategory: empProfile.businessCategory,
              city: empProfile.city,
              state: empProfile.state,
              address: empProfile.address,
              verificationStatus: empProfile.verificationStatus,
              documents: empProfile.documents,
              contactName: empUser?.fullName || job.employerName,
              contactEmail: empUser?.email || '',
              contactMobile: empUser?.mobile || '',
            }
          : null,
        flags: {
          possibleDuplicate: duplicateTitleCount > 0,
          unverifiedEmployer: empProfile?.verificationStatus !== 'approved',
          unusuallyHighWage: job.dailyWage > 5000,
        },
      };
    });

    res.json({ jobs: enriched });
  });

  router.post('/verification/jobs/:id/decision', requireAuth, requireVerifier, (req: AuthedRequest, res) => {
    const schema = z.object({
      decision: z.enum(['under_review', 'approved', 'rejected', 'changes_required']),
      reason: z.string().trim().max(800).optional(),
      checklist: z.array(z.string().trim().max(160)).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid verification decision.' });
      return;
    }
    const { decision, reason = '', checklist = [] } = parsed.data;
    if ((decision === 'rejected' || decision === 'changes_required') && reason.trim().length < 5) {
      res.status(400).json({
        error:
          decision === 'rejected'
            ? 'Provide a clear rejection reason (min 5 characters).'
            : 'Provide clear feedback explaining the requested changes (min 5 characters).',
      });
      return;
    }

    const store = getStore();
    const job = store.jobs.find((j) => j.id === req.params.id && j.status !== 'removed');
    if (!job) {
      res.status(404).json({ error: 'Job posting not found.' });
      return;
    }

    const now = new Date().toISOString();
    job.verifiedByUserId = req.user!.id;
    job.verifiedByName = req.user!.fullName;
    job.verifiedAt = now;
    job.verificationNotes = reason || undefined;

    if (decision === 'approved') {
      job.status = 'active';
      job.rejectionReason = '';
      maybeActivateJobSideEffects(store, job);
      store.notifications.unshift({
        id: makeId('not'),
        userId: job.employerUserId,
        title: `Job Approved: ${job.title}`,
        message: 'Your job posting passed verification and is now live for workers.',
        category: 'Verification Update',
        channel: 'in_app',
        isRead: false,
        createdAt: now,
      });
    } else if (decision === 'rejected') {
      job.status = 'rejected';
      job.rejectionReason = reason;
      store.notifications.unshift({
        id: makeId('not'),
        userId: job.employerUserId,
        title: `Job Rejected: ${job.title}`,
        message: `Reason: ${reason}. You can edit and resubmit this job.`,
        category: 'Verification Update',
        channel: 'in_app',
        isRead: false,
        createdAt: now,
      });
    } else if (decision === 'changes_required') {
      job.status = 'changes_required';
      job.rejectionReason = reason;
      store.notifications.unshift({
        id: makeId('not'),
        userId: job.employerUserId,
        title: `Changes Requested: ${job.title}`,
        message: `Feedback: ${reason}. Please update and resubmit for approval.`,
        category: 'Verification Update',
        channel: 'in_app',
        isRead: false,
        createdAt: now,
      });
    } else {
      job.status = 'under_review';
    }

    store.verificationHistory.unshift({
      id: makeId('vh'),
      subjectType: 'job',
      subjectId: job.id,
      subjectName: job.title,
      reviewedByName: req.user!.fullName,
      decision,
      checklist,
      reason: reason || (decision === 'approved' ? 'All job verification checks passed.' : 'Marked under review.'),
      decidedAt: now,
    });

    addAuditLog(
      req.user!,
      `JOB_VERIFICATION_${decision.toUpperCase()}`,
      'job',
      `"${job.title}" → ${decision}. ${reason}`.trim(),
      job.id,
    );
    saveStore();
    res.json({ job: enrichJob(job), decision });
  });

  router.get('/verification/history', requireAuth, requireVerifier, (_req, res) => {
    const store = getStore();
    res.json({
      history: store.verificationHistory.filter((h) => h.subjectType === 'job' || h.subjectType === 'employer'),
    });
  });

  // ---------------- SUPPORT MANAGER PORTAL ----------------

  function requireSupport(req: AuthedRequest, res: Response, next: NextFunction): void {
    const role = req.activeRole || req.user?.role;
    if (!req.user || role !== 'support_manager') {
      res.status(403).json({
        error:
          role === 'super_admin'
            ? 'Super Admin has read-only access via Support Monitoring and cannot handle or modify support queries.'
            : 'Support Manager access required.',
      });
      return;
    }
    next();
  }

  router.get('/support/dashboard', requireAuth, requireSupport, (req: AuthedRequest, res) => {
    const store = getStore();
    const list = store.complaints.filter(
      (c) => !c.assignedToUserId || c.assignedToUserId === req.user!.id,
    );
    res.json({
      stats: {
        total: list.length,
        newCount: list.filter((c) => c.status === 'New' || c.status === 'Open').length,
        pending: list.filter((c) => c.status === 'Pending' || c.status === 'Awaiting User' || c.status === 'Assigned').length,
        inProgress: list.filter((c) => c.status === 'In Progress').length,
        resolved: list.filter((c) => c.status === 'Resolved').length,
        closed: list.filter((c) => c.status === 'Closed').length,
        workerQueries: list.filter((c) => c.submittedByRole === 'worker').length,
        employerQueries: list.filter((c) => c.submittedByRole === 'employer').length,
        escalated: list.filter((c) => Boolean(c.escalated)).length,
      },
      staff: [{ id: req.user!.id, fullName: req.user!.fullName, role: req.user!.role }],
    });
  });

  router.get('/support/tickets', requireAuth, requireSupport, (req: AuthedRequest, res) => {
    const store = getStore();
    const status = String(req.query.status || 'all').trim();
    const priority = String(req.query.priority || 'all').trim();
    const role = String(req.query.role || 'all').trim();
    const category = String(req.query.category || 'all').trim();
    const escalatedOnly = req.query.escalated === 'true';
    const q = String(req.query.q || '').trim().toLowerCase();

    let list = store.complaints.filter(
      (c) => !c.assignedToUserId || c.assignedToUserId === req.user!.id,
    );
    if (status && status !== 'all') {
      if (status === 'New') list = list.filter((c) => c.status === 'New' || c.status === 'Open');
      else if (status === 'Pending')
        list = list.filter((c) => c.status === 'Pending' || c.status === 'Awaiting User' || c.status === 'Assigned');
      else list = list.filter((c) => c.status === status);
    }
    if (priority && priority !== 'all') list = list.filter((c) => c.priority === priority);
    if (role && role !== 'all') list = list.filter((c) => c.submittedByRole === role);
    if (category && category !== 'all') list = list.filter((c) => (c.category || 'General') === category);
    if (escalatedOnly) list = list.filter((c) => Boolean(c.escalated));
    if (q) {
      list = list.filter(
        (c) =>
          c.ticketNo.toLowerCase().includes(q) ||
          c.subject.toLowerCase().includes(q) ||
          c.submittedByName.toLowerCase().includes(q) ||
          c.description.toLowerCase().includes(q),
      );
    }

    res.json({
      tickets: list.map((c) => ({
        ...c,
        messageCount: (c.messages || []).length,
        lastMessageAt: (c.messages || []).at(-1)?.createdAt || c.updatedAt,
      })),
    });
  });

  router.get('/support/tickets/:id', requireAuth, requireSupport, (req: AuthedRequest, res) => {
    const store = getStore();
    const cmp = store.complaints.find((c) => c.id === req.params.id);
    if (!cmp) {
      res.status(404).json({ error: 'Support ticket not found.' });
      return;
    }
    if (cmp.assignedToUserId && cmp.assignedToUserId !== req.user!.id) {
      res.status(403).json({ error: 'This query is not assigned to your account.' });
      return;
    }
    addAuditLog(req.user!, 'SUPPORT_TICKET_VIEWED', 'complaint', `Viewed ticket ${cmp.ticketNo}`, cmp.id);
    saveStore();
    const submitter = store.users.find((u) => u.id === cmp.submittedByUserId);
    const wp = store.workerProfiles.find((p) => p.userId === cmp.submittedByUserId);
    const ep = store.employerProfiles.find((p) => p.userId === cmp.submittedByUserId);
    res.json({
      ticket: cmp,
      submitterAccount: submitter
        ? {
            id: submitter.id,
            fullName: submitter.fullName,
            email: submitter.email,
            mobile: submitter.mobile,
            role: submitter.role,
            accountStatus: submitter.accountStatus,
            city: wp?.city || ep?.city || '',
            code: wp?.workerCode || ep?.employerCode || '',
            businessName: ep?.businessName,
            verificationStatus: wp?.verificationStatus || ep?.verificationStatus,
          }
        : null,
    });
  });

  router.post('/support/tickets/:id/messages', requireAuth, requireSupport, (req: AuthedRequest, res) => {
    const schema = z.object({
      body: z.string().trim().min(1).max(2500),
      isInternal: z.boolean().optional(),
      isInfoRequest: z.boolean().optional(),
      attachments: z.array(attachmentSchema).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a message before sending.' });
      return;
    }
    const { valid: validAttachments, error: attErr } = sanitizeAttachments(parsed.data.attachments);
    if (attErr) {
      res.status(400).json({ error: attErr });
      return;
    }
    const store = getStore();
    const cmp = store.complaints.find((c) => c.id === req.params.id);
    if (!cmp) {
      res.status(404).json({ error: 'Support ticket not found.' });
      return;
    }
    const now = new Date().toISOString();
    const isInternal = Boolean(parsed.data.isInternal);
    const isInfoRequest = !isInternal && Boolean(parsed.data.isInfoRequest);
    if (!Array.isArray(cmp.messages)) cmp.messages = [];
    const msg: SupportMessage = {
      id: makeId('smsg'),
      complaintId: cmp.id,
      senderId: req.user!.id,
      senderName: req.user!.fullName,
      senderRole: req.user!.role,
      body: parsed.data.body,
      isInternal,
      isInfoRequest,
      attachments: validAttachments,
      createdAt: now,
    };
    cmp.messages.push(msg);

    if (!cmp.assignedToUserId) {
      cmp.assignedToUserId = req.user!.id;
      cmp.assignedToName = req.user!.fullName;
    }
    if (!isInternal) {
      if (!cmp.firstResponseAt) cmp.firstResponseAt = now;
      if (isInfoRequest) cmp.status = 'Awaiting User';
      else if (cmp.status === 'New' || cmp.status === 'Open' || cmp.status === 'Pending') {
        cmp.status = 'In Progress';
      }
      store.notifications.unshift({
        id: makeId('not'),
        userId: cmp.submittedByUserId,
        title: isInfoRequest
          ? `More Info Requested (${cmp.ticketNo})`
          : `New Support Reply (${cmp.ticketNo})`,
        message: parsed.data.body.slice(0, 140),
        category: 'Support Update',
        channel: 'in_app',
        isRead: false,
        createdAt: now,
      });
    }
    cmp.updatedAt = now;
    addAuditLog(
      req.user!,
      isInternal ? 'SUPPORT_INTERNAL_NOTE_ADDED' : 'SUPPORT_REPLY_SENT',
      'complaint',
      `${isInternal ? 'Internal note' : 'Reply'} on ${cmp.ticketNo}`,
      cmp.id,
    );
    saveStore();
    res.status(201).json({ ticket: cmp, message: msg });
  });

  router.patch('/support/tickets/:id', requireAuth, requireSupport, (req: AuthedRequest, res) => {
    const schema = z.object({
      status: z
        .enum(['Open', 'New', 'Pending', 'Assigned', 'In Progress', 'Awaiting User', 'Resolved', 'Closed'])
        .optional(),
      priority: z.enum(['Low', 'Medium', 'High']).optional(),
      assignedToUserId: z.string().optional(),
      escalated: z.boolean().optional(),
      escalationNote: z.string().trim().max(600).optional(),
      escalationSeverity: z.enum(['High', 'Critical']).optional(),
      resolutionNote: z.string().max(1000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid ticket update.' });
      return;
    }
    const store = getStore();
    const cmp = store.complaints.find((c) => c.id === req.params.id);
    if (!cmp) {
      res.status(404).json({ error: 'Support ticket not found.' });
      return;
    }
    if (!Array.isArray(cmp.escalationHistory)) cmp.escalationHistory = [];
    const now = new Date().toISOString();
    const previousStatus = cmp.status;

    if (parsed.data.escalated === true) {
      const reason = String(parsed.data.escalationNote || '').trim();
      if (reason.length < 5) {
        res.status(400).json({
          error: 'Provide a clear escalation reason (minimum 5 characters) before escalating to Super Admin.',
        });
        return;
      }
      const severity: EscalationSeverity = parsed.data.escalationSeverity || 'High';
      cmp.escalated = true;
      cmp.escalationNote = reason;
      cmp.escalationSeverity = severity;
      cmp.escalationStatus = 'pending_super_admin';
      cmp.escalatedByUserId = req.user!.id;
      cmp.escalatedByName = req.user!.fullName;
      cmp.escalatedAt = now;
      cmp.priority = 'High';
      cmp.escalationHistory.unshift({
        id: makeId('esc'),
        action: 'escalated',
        actorUserId: req.user!.id,
        actorName: req.user!.fullName,
        actorRole: req.user!.role,
        severity,
        reason,
        previousStatus,
        nextStatus: parsed.data.status || cmp.status,
        createdAt: now,
      });
      // Notify all active Super Admins of the escalated complaint
      for (const sa of store.users.filter((u) => u.role === 'super_admin' && u.accountStatus === 'active')) {
        store.notifications.unshift({
          id: makeId('not'),
          userId: sa.id,
          title: `Escalated ${severity} Ticket: ${cmp.ticketNo}`,
          message: `${req.user!.fullName} escalated "${cmp.subject}": ${reason.slice(0, 140)}`,
          category: 'Support Escalation',
          channel: 'in_app',
          isRead: false,
          createdAt: now,
        });
      }
      addAuditLog(
        req.user!,
        'SUPPORT_TICKET_ESCALATED',
        'complaint',
        `Escalated ${cmp.ticketNo} [${severity}] to Super Admin. Reason: ${reason}`,
        cmp.id,
      );
    }

    if (parsed.data.status) {
      cmp.status = parsed.data.status;
      if (parsed.data.status === 'Resolved' && !cmp.resolvedAt) cmp.resolvedAt = now;
      if (parsed.data.status === 'Closed' && !cmp.closedAt) {
        cmp.closedAt = now;
        if (!cmp.resolvedAt) cmp.resolvedAt = now;
      }
      if (canSuperAdminHandleComplaint(cmp) && parsed.data.status !== previousStatus) {
        cmp.escalationHistory.unshift({
          id: makeId('esc'),
          action:
            parsed.data.status === 'Resolved'
              ? 'resolved'
              : parsed.data.status === 'Closed'
                ? 'closed'
                : 'status_changed',
          actorUserId: req.user!.id,
          actorName: req.user!.fullName,
          actorRole: req.user!.role,
          severity: cmp.escalationSeverity,
          note: parsed.data.resolutionNote,
          previousStatus,
          nextStatus: parsed.data.status,
          createdAt: now,
        });
      }
      store.notifications.unshift({
        id: makeId('not'),
        userId: cmp.submittedByUserId,
        title: `Ticket ${cmp.ticketNo} Status: ${cmp.status}`,
        message: `Your support request "${cmp.subject}" is now marked ${cmp.status}.`,
        category: 'Support Update',
        channel: 'in_app',
        isRead: false,
        createdAt: now,
      });
    }
    if (parsed.data.priority) cmp.priority = parsed.data.priority;
    if (parsed.data.assignedToUserId !== undefined) {
      if (parsed.data.assignedToUserId && parsed.data.assignedToUserId !== req.user!.id) {
        addAuditLog(
          req.user!,
          'SUPPORT_ASSIGNMENT_DENIED',
          'complaint',
          `Blocked attempt to reassign ${cmp.ticketNo} to another staff account.`,
          cmp.id,
          'denied',
        );
        saveStore();
        res.status(403).json({ error: 'Support queries cannot be reassigned to other staff members.' });
        return;
      }
      cmp.assignedToUserId = req.user!.id;
      cmp.assignedToName = req.user!.fullName;
    }
    if (parsed.data.resolutionNote !== undefined) cmp.resolutionNote = parsed.data.resolutionNote;
    cmp.updatedAt = now;
    addAuditLog(req.user!, 'SUPPORT_TICKET_UPDATED', 'complaint', `${cmp.ticketNo} updated (${cmp.status}, ${cmp.priority})`, cmp.id);
    saveStore();
    res.json({ ticket: cmp });
  });

  // ---------------- SUPER ADMIN SUPPORT MONITORING ----------------

  router.get('/admin/support-monitoring', requireAuth, requireRole('super_admin'), (req, res) => {
    const store = getStore();
    const roleFilter = String(req.query.role || 'all').trim();
    const staffFilter = String(req.query.assignedToUserId || 'all').trim();
    const statusFilter = String(req.query.status || 'all').trim();
    const categoryFilter = String(req.query.category || 'all').trim();
    const escalatedOnly = req.query.escalated === 'true';
    const dateFrom = String(req.query.dateFrom || '').trim();
    const dateTo = String(req.query.dateTo || '').trim();
    const q = String(req.query.q || '').trim().toLowerCase();

    let list = [...store.complaints];
    if (roleFilter !== 'all') list = list.filter((c) => c.submittedByRole === roleFilter);
    if (staffFilter !== 'all') list = list.filter((c) => c.assignedToUserId === staffFilter);
    if (statusFilter !== 'all') {
      if (statusFilter === 'unresolved') list = list.filter((c) => c.status !== 'Resolved' && c.status !== 'Closed');
      else list = list.filter((c) => c.status === statusFilter);
    }
    if (categoryFilter !== 'all') list = list.filter((c) => (c.category || 'General') === categoryFilter);
    if (escalatedOnly) list = list.filter((c) => Boolean(c.escalated));
    if (dateFrom) list = list.filter((c) => c.createdAt >= dateFrom);
    if (dateTo) list = list.filter((c) => c.createdAt.slice(0, 10) <= dateTo);
    if (q) {
      list = list.filter(
        (c) =>
          c.ticketNo.toLowerCase().includes(q) ||
          c.subject.toLowerCase().includes(q) ||
          c.submittedByName.toLowerCase().includes(q) ||
          (c.assignedToName || '').toLowerCase().includes(q),
      );
    }

    const all = store.complaints;
    const resolvedAll = all.filter((c) => c.status === 'Resolved' || c.status === 'Closed');
    const responseDeltas = all
      .filter((c) => c.firstResponseAt)
      .map((c) => Math.max(0, (new Date(c.firstResponseAt!).getTime() - new Date(c.createdAt).getTime()) / 60000));
    const avgFirstResponseMinutes =
      responseDeltas.length > 0
        ? Math.round(responseDeltas.reduce((s, d) => s + d, 0) / responseDeltas.length)
        : 0;

    const supportManagers = store.users
      .filter((u) => u.role === 'support_manager' || u.role === 'super_admin')
      .map((u) => {
        const assigned = all.filter((c) => c.assignedToUserId === u.id);
        const solved = assigned.filter((c) => c.status === 'Resolved' || c.status === 'Closed');
        return {
          id: u.id,
          fullName: u.fullName,
          role: u.role,
          assignedCount: assigned.length,
          resolvedCount: solved.length,
          escalatedCount: assigned.filter((c) => Boolean(c.escalated)).length,
        };
      });

    res.json({
      metrics: {
        totalConversations: all.length,
        unresolvedCount: all.filter((c) => c.status !== 'Resolved' && c.status !== 'Closed').length,
        escalatedCount: all.filter((c) => Boolean(c.escalated)).length,
        pendingSuperAdminCount: all.filter(
          (c) =>
            canSuperAdminHandleComplaint(c) &&
            c.status !== 'Resolved' &&
            c.status !== 'Closed' &&
            c.escalationStatus !== 'resolved_by_super_admin',
        ).length,
        resolvedCount: resolvedAll.length,
        resolutionRatePct: all.length > 0 ? Math.round((resolvedAll.length / all.length) * 100) : 0,
        avgFirstResponseMinutes,
        workerCount: all.filter((c) => c.submittedByRole === 'worker').length,
        employerCount: all.filter((c) => c.submittedByRole === 'employer').length,
      },
      staffPerformance: supportManagers,
      conversations: list.map((c) => ({
        id: c.id,
        ticketNo: c.ticketNo,
        subject: c.subject,
        category: c.category || 'General',
        submittedByUserId: c.submittedByUserId,
        submittedByName: c.submittedByName,
        submittedByRole: c.submittedByRole,
        assignedToUserId: c.assignedToUserId,
        assignedToName: c.assignedToName || 'Unassigned',
        status: c.status,
        priority: c.priority,
        escalated: Boolean(c.escalated),
        escalationSeverity: c.escalationSeverity,
        escalationStatus: c.escalationStatus || 'none',
        escalationNote: c.escalationNote,
        escalatedByName: c.escalatedByName,
        escalatedAt: c.escalatedAt,
        handledByName: c.handledByName,
        handledByRole: c.handledByRole,
        canSuperAdminHandle: canSuperAdminHandleComplaint(c),
        messageCount: (c.messages || []).length,
        internalNoteCount: (c.messages || []).filter((m) => m.isInternal).length,
        firstResponseAt: c.firstResponseAt,
        resolvedAt: c.resolvedAt,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      })),
    });
  });

  // Viewing a private support conversation as Super Admin is ALWAYS audit logged.
  router.get('/admin/support-monitoring/:id', requireAuth, requireRole('super_admin'), (req: AuthedRequest, res) => {
    const store = getStore();
    const cmp = store.complaints.find((c) => c.id === req.params.id);
    if (!cmp) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    addAuditLog(
      req.user!,
      'SUPPORT_CONVERSATION_VIEWED',
      'complaint',
      `Super Admin inspected conversation ${cmp.ticketNo} (${cmp.submittedByName})`,
      cmp.id,
    );
    saveStore();

    const submitter = store.users.find((u) => u.id === cmp.submittedByUserId);
    res.json({
      conversation: cmp,
      canSuperAdminHandle: canSuperAdminHandleComplaint(cmp),
      submitterAccount: submitter
        ? {
            id: submitter.id,
            fullName: submitter.fullName,
            email: submitter.email,
            mobile: submitter.mobile,
            role: submitter.role,
            accountStatus: submitter.accountStatus,
          }
        : null,
    });
  });

  // Super Admin reply ONLY for high-severity or explicitly escalated complaints
  router.post('/admin/support-monitoring/:id/messages', requireAuth, requireRole('super_admin'), (req: AuthedRequest, res) => {
    const schema = z.object({
      body: z.string().trim().min(1).max(2500),
      isInternal: z.boolean().optional(),
      isInfoRequest: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a message before sending.' });
      return;
    }
    const store = getStore();
    const cmp = store.complaints.find((c) => c.id === req.params.id);
    if (!cmp) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    if (!canSuperAdminHandleComplaint(cmp)) {
      addAuditLog(
        req.user!,
        'SUPER_ADMIN_NON_ESCALATED_REPLY_DENIED',
        'complaint',
        `Blocked Super Admin reply on non-escalated normal ticket ${cmp.ticketNo} (${cmp.priority}).`,
        cmp.id,
        'denied',
      );
      saveStore();
      res.status(403).json({
        error: 'Super Admin can only reply to high-severity issues or complaints specifically escalated by the Support Manager.',
      });
      return;
    }

    const now = new Date().toISOString();
    const isInternal = Boolean(parsed.data.isInternal);
    const isInfoRequest = !isInternal && Boolean(parsed.data.isInfoRequest);
    const previousStatus = cmp.status;
    if (!Array.isArray(cmp.messages)) cmp.messages = [];
    if (!Array.isArray(cmp.escalationHistory)) cmp.escalationHistory = [];

    const msg: SupportMessage = {
      id: makeId('smsg'),
      complaintId: cmp.id,
      senderId: req.user!.id,
      senderName: req.user!.fullName,
      senderRole: 'super_admin',
      body: parsed.data.body,
      isInternal,
      isInfoRequest,
      attachments: [],
      createdAt: now,
    };
    cmp.messages.push(msg);

    cmp.handledByUserId = req.user!.id;
    cmp.handledByName = req.user!.fullName;
    cmp.handledByRole = 'super_admin';
    if (cmp.escalationStatus !== 'resolved_by_super_admin') {
      cmp.escalationStatus = 'under_investigation';
    }

    if (!isInternal) {
      if (!cmp.firstResponseAt) cmp.firstResponseAt = now;
      if (isInfoRequest) cmp.status = 'Awaiting User';
      else if (cmp.status === 'New' || cmp.status === 'Open' || cmp.status === 'Pending' || cmp.status === 'Assigned') {
        cmp.status = 'In Progress';
      }
      store.notifications.unshift({
        id: makeId('not'),
        userId: cmp.submittedByUserId,
        title: `Super Admin Update (${cmp.ticketNo})`,
        message: parsed.data.body.slice(0, 140),
        category: 'Support Escalation',
        channel: 'in_app',
        isRead: false,
        createdAt: now,
      });
    }

    // Notify originating Support Manager so they can track escalation progress
    const notifyStaffId = cmp.escalatedByUserId || cmp.assignedToUserId;
    if (notifyStaffId) {
      store.notifications.unshift({
        id: makeId('not'),
        userId: notifyStaffId,
        title: `Super Admin responded on ${cmp.ticketNo}`,
        message: `${req.user!.fullName} added a${isInternal ? 'n internal note' : ' reply'} on this escalated issue.`,
        category: 'Support Escalation',
        channel: 'in_app',
        isRead: false,
        createdAt: now,
      });
    }

    cmp.escalationHistory.unshift({
      id: makeId('esc'),
      action: 'reply',
      actorUserId: req.user!.id,
      actorName: req.user!.fullName,
      actorRole: 'super_admin',
      severity: cmp.escalationSeverity || (cmp.priority === 'High' ? 'High' : undefined),
      note: isInternal ? `[Internal Note] ${parsed.data.body.slice(0, 200)}` : parsed.data.body.slice(0, 200),
      previousStatus,
      nextStatus: cmp.status,
      createdAt: now,
    });
    cmp.updatedAt = now;

    addAuditLog(
      req.user!,
      isInternal ? 'SUPER_ADMIN_INTERNAL_NOTE_ADDED' : 'SUPER_ADMIN_ESCALATION_REPLY',
      'complaint',
      `Super Admin ${isInternal ? 'added internal note' : 'replied'} on ${cmp.ticketNo} (severity: ${cmp.escalationSeverity || cmp.priority}).`,
      cmp.id,
    );
    saveStore();
    res.status(201).json({ conversation: cmp, message: msg, canSuperAdminHandle: true });
  });

  // Super Admin investigate / manage / resolve / close ONLY for high-severity or escalated complaints
  router.patch('/admin/support-monitoring/:id', requireAuth, requireRole('super_admin'), (req: AuthedRequest, res) => {
    if (req.body && req.body.assignedToUserId !== undefined) {
      addAuditLog(
        req.user!,
        'SUPER_ADMIN_ASSIGNMENT_DENIED',
        'complaint',
        `Blocked attempt to reassign ticket ${req.params.id}.`,
        String(req.params.id),
        'denied',
      );
      saveStore();
      res.status(403).json({ error: 'Support tickets cannot be reassigned to other staff members.' });
      return;
    }

    const schema = z.object({
      status: z.enum(['In Progress', 'Awaiting User', 'Resolved', 'Closed']).optional(),
      resolutionNote: z.string().trim().max(1200).optional(),
      escalationSeverity: z.enum(['High', 'Critical']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid escalation status update.' });
      return;
    }
    const store = getStore();
    const cmp = store.complaints.find((c) => c.id === req.params.id);
    if (!cmp) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    if (!canSuperAdminHandleComplaint(cmp)) {
      addAuditLog(
        req.user!,
        'SUPER_ADMIN_NON_ESCALATED_UPDATE_DENIED',
        'complaint',
        `Blocked Super Admin modification on non-escalated normal ticket ${cmp.ticketNo} (${cmp.priority}).`,
        cmp.id,
        'denied',
      );
      saveStore();
      res.status(403).json({
        error: 'Super Admin can only manage, resolve, or close high-severity or specifically escalated support conversations.',
      });
      return;
    }

    const now = new Date().toISOString();
    const previousStatus = cmp.status;
    if (!Array.isArray(cmp.escalationHistory)) cmp.escalationHistory = [];

    cmp.handledByUserId = req.user!.id;
    cmp.handledByName = req.user!.fullName;
    cmp.handledByRole = 'super_admin';

    if (parsed.data.escalationSeverity) {
      cmp.escalationSeverity = parsed.data.escalationSeverity;
    }
    if (parsed.data.resolutionNote !== undefined) {
      cmp.resolutionNote = parsed.data.resolutionNote;
    }
    if (parsed.data.status) {
      cmp.status = parsed.data.status;
      if (parsed.data.status === 'Resolved') {
        if (!cmp.resolvedAt) cmp.resolvedAt = now;
        cmp.escalationStatus = 'resolved_by_super_admin';
      } else if (parsed.data.status === 'Closed') {
        if (!cmp.closedAt) cmp.closedAt = now;
        if (!cmp.resolvedAt) cmp.resolvedAt = now;
        cmp.escalationStatus = 'resolved_by_super_admin';
      } else {
        cmp.escalationStatus = 'under_investigation';
      }
      store.notifications.unshift({
        id: makeId('not'),
        userId: cmp.submittedByUserId,
        title: `Escalated Ticket ${cmp.ticketNo}: ${cmp.status}`,
        message: parsed.data.resolutionNote
          ? `Super Admin marked your complaint ${cmp.status}: ${parsed.data.resolutionNote.slice(0, 140)}`
          : `Super Admin updated your complaint status to ${cmp.status}.`,
        category: 'Support Escalation',
        channel: 'in_app',
        isRead: false,
        createdAt: now,
      });
      const notifyStaffId = cmp.escalatedByUserId || cmp.assignedToUserId;
      if (notifyStaffId) {
        store.notifications.unshift({
          id: makeId('not'),
          userId: notifyStaffId,
          title: `${cmp.ticketNo} ${cmp.status === 'Resolved' || cmp.status === 'Closed' ? 'Resolved' : 'Updated'} by Super Admin`,
          message: `Status changed from ${previousStatus} to ${cmp.status}.`,
          category: 'Support Escalation',
          channel: 'in_app',
          isRead: false,
          createdAt: now,
        });
      }
    } else if (cmp.escalationStatus === 'pending_super_admin' || cmp.escalationStatus === 'none') {
      cmp.escalationStatus = 'under_investigation';
    }

    cmp.escalationHistory.unshift({
      id: makeId('esc'),
      action:
        parsed.data.status === 'Resolved'
          ? 'resolved'
          : parsed.data.status === 'Closed'
            ? 'closed'
            : previousStatus !== cmp.status
              ? 'status_changed'
              : 'investigation_started',
      actorUserId: req.user!.id,
      actorName: req.user!.fullName,
      actorRole: 'super_admin',
      severity: cmp.escalationSeverity || (cmp.priority === 'High' ? 'High' : undefined),
      note: parsed.data.resolutionNote,
      previousStatus,
      nextStatus: cmp.status,
      createdAt: now,
    });
    cmp.updatedAt = now;

    const auditAction =
      parsed.data.status === 'Resolved'
        ? 'SUPER_ADMIN_ESCALATION_RESOLVED'
        : parsed.data.status === 'Closed'
          ? 'SUPER_ADMIN_ESCALATION_CLOSED'
          : 'SUPER_ADMIN_ESCALATION_UPDATED';
    addAuditLog(
      req.user!,
      auditAction,
      'complaint',
      `Super Admin updated ${cmp.ticketNo} (${previousStatus} → ${cmp.status}). ${parsed.data.resolutionNote || ''}`.trim(),
      cmp.id,
    );
    saveStore();
    res.json({ conversation: cmp, canSuperAdminHandle: true });
  });

  return router;
}
