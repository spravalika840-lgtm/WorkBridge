import crypto from 'node:crypto';
import express, { type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import {
  addAuditLog,
  ALL_ACTIONS,
  ALL_MODULES,
  bumpTokenVersion,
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
  ComplaintStatus,
  ModuleKey,
  RoleSlug,
} from '../shared/types.ts';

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
      portal: z.enum(['public', 'admin']).optional(),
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

    if (user.accountStatus !== 'active') {
      res.status(403).json({ error: 'Account is suspended, deactivated, or blocked. Contact administrator.' });
      return;
    }

    if (parsed.data.portal === 'admin' && !isAdminRole(user.role)) {
      res.status(403).json({ error: 'Use the standard Worker/Employer login for this account.' });
      return;
    }

    recordLoginActivity(
      user,
      parsed.data.portal === 'admin' ? 'admin' : 'public',
      parsed.data.portal === 'admin' ? 'Admin console sign in' : 'Portal sign in',
    );
    if (isAdminRole(user.role)) {
      addAuditLog(user, 'ADMIN_LOGIN', 'user', `${user.role} signed in.`, user.id);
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
      preferredLanguage: z.enum(['en', 'kn', 'hi', 'te']),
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
    const statusFilter = String(req.query.status || 'active');

    let jobs = store.jobs.filter((j) =>
      statusFilter === 'all' ? j.status !== 'removed' : j.status === statusFilter,
    );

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
    const job = store.jobs.find((j) => j.id === req.params.id && j.status !== 'removed');
    if (!job) {
      res.status(404).json({ error: 'Job posting not found.' });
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
      complaints: store.complaints.filter((c) => c.submittedByUserId === req.user!.id),
    });
  });

  router.post('/worker/complaints', requireAuth, requireRole('worker'), (req: AuthedRequest, res) => {
    const schema = z.object({
      subject: z.string().trim().min(4).max(160),
      description: z.string().trim().min(10).max(1500),
      relatedJobId: z.string().trim().optional(),
      priority: z.enum(['Low', 'Medium', 'High']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a clear subject and complaint description.' });
      return;
    }
    const store = getStore();
    const relJob = parsed.data.relatedJobId
      ? store.jobs.find((j) => j.id === parsed.data.relatedJobId)
      : undefined;
    const item = {
      id: makeId('cmp'),
      ticketNo: `WB-TKT-${Math.floor(200 + Math.random() * 799)}`,
      submittedByUserId: req.user!.id,
      submittedByName: req.user!.fullName,
      submittedByRole: 'worker' as const,
      relatedJobId: relJob?.id,
      relatedJobTitle: relJob?.title,
      subject: parsed.data.subject,
      description: parsed.data.description,
      status: 'Open' as ComplaintStatus,
      priority: parsed.data.priority || 'Medium',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    store.complaints.unshift(item);
    saveStore();
    res.status(201).json({ complaint: item });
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
      status: parsed.data.status || 'active',
      postedAt: new Date().toISOString(),
    };
    store.jobs.unshift(job);

    if (job.isUrgent && job.status === 'active') {
      const matchedWorkers = store.workerProfiles.filter(
        (w) => w.primaryCategoryId === job.categoryId || w.city.toLowerCase() === job.city.toLowerCase(),
      );
      store.urgentRequests.unshift({
        id: makeId('urg'),
        jobId,
        employerUserId: req.user!.id,
        jobTitle: job.title,
        employerName: emp.businessName,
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
          message: `${emp.businessName} needs ${job.vacancies} workers in ${job.city} at ₹${job.dailyWage}/day.`,
          category: 'Urgent Job Alert',
          channel: 'in_app',
          isRead: false,
          createdAt: new Date().toISOString(),
        });
      }
    }

    if (job.isBulk && job.status === 'active') {
      store.bulkRequests.unshift({
        id: makeId('blk'),
        jobId,
        employerUserId: req.user!.id,
        jobTitle: job.title,
        employerName: emp.businessName,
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

    addAuditLog(req.user!, 'JOB_CREATED', 'job', `Posted job: ${job.title}`, job.id);
    saveStore();
    res.status(201).json({ job: enrichJob(job) });
  });

  router.patch('/employer/jobs/:id/status', requireAuth, requireRole('employer'), (req: AuthedRequest, res) => {
    const schema = z.object({ status: z.enum(['active', 'paused', 'closed', 'draft']) });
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
    job.status = parsed.data.status;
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
      complaints: store.complaints.filter((c) => c.submittedByUserId === req.user!.id),
    });
  });

  router.post('/employer/complaints', requireAuth, requireRole('employer'), (req: AuthedRequest, res) => {
    const schema = z.object({
      subject: z.string().trim().min(4).max(160),
      description: z.string().trim().min(10).max(1500),
      priority: z.enum(['Low', 'Medium', 'High']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide subject and details.' });
      return;
    }
    const store = getStore();
    const item = {
      id: makeId('cmp'),
      ticketNo: `WB-TKT-${Math.floor(200 + Math.random() * 799)}`,
      submittedByUserId: req.user!.id,
      submittedByName: req.user!.fullName,
      submittedByRole: 'employer' as const,
      subject: parsed.data.subject,
      description: parsed.data.description,
      status: 'Open' as ComplaintStatus,
      priority: parsed.data.priority || 'Medium',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    store.complaints.unshift(item);
    saveStore();
    res.status(201).json({ complaint: item });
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
          store.workerProfiles.filter((w) => w.verificationStatus === 'pending').length +
          store.employerProfiles.filter((e) => e.verificationStatus === 'pending').length,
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

  router.patch('/admin/employers/:id', requireAuth, requirePermission('employers', 'edit'), (req: AuthedRequest, res) => {
    const schema = z.object({
      accountStatus: z.enum(['active', 'inactive', 'blocked']).optional(),
      verificationStatus: z.enum(['pending', 'approved', 'rejected']).optional(),
      reason: z.string().max(300).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid employer update.' });
      return;
    }
    const store = getStore();
    const user = store.users.find((u) => u.id === req.params.id && u.role === 'employer');
    const ep = store.employerProfiles.find((p) => p.userId === req.params.id);
    if (!user || !ep) {
      res.status(404).json({ error: 'Employer not found.' });
      return;
    }
    if (parsed.data.accountStatus) user.accountStatus = parsed.data.accountStatus;
    if (parsed.data.verificationStatus) {
      ep.verificationStatus = parsed.data.verificationStatus;
      for (const j of store.jobs) {
        if (j.employerUserId === user.id) {
          j.employerVerified = parsed.data.verificationStatus === 'approved';
        }
      }
      if (parsed.data.reason) ep.rejectionReason = parsed.data.reason;
    }
    addAuditLog(req.user!, 'EMPLOYER_UPDATED', 'employer', `Updated ${ep.businessName}`, user.id);
    saveStore();
    res.json({ user: toPublicUser(user), profile: ep });
  });

  router.get('/admin/verifications', requireAuth, requirePermission('verifications', 'view'), (_req, res) => {
    const store = getStore();
    const workers = store.workerProfiles.map((wp) => ({
      ...wp,
      user: toPublicUser(store.users.find((u) => u.id === wp.userId)!),
    }));
    const employers = store.employerProfiles.map((ep) => ({
      ...ep,
      user: toPublicUser(store.users.find((u) => u.id === ep.userId)!),
    }));
    res.json({
      workers,
      employers,
      history: store.verificationHistory,
    });
  });

  router.post(
    '/admin/verifications/:type/:id/decision',
    requireAuth,
    (req: AuthedRequest, res) => {
      const decision = req.body?.decision === 'approved' ? 'approved' : 'rejected';
      const requiredAction: ActionKey = decision === 'approved' ? 'approve' : 'reject';
      const effectiveRole = req.activeRole || req.user!.role;
      if (!isAdminRole(effectiveRole) || !hasPermission(req.user!.role, 'verifications', requiredAction)) {
        res.status(403).json({ error: `Permission denied for verification ${requiredAction}.` });
        return;
      }
      const subjectType = req.params.type === 'employer' ? 'employer' : 'worker';
      const checklist = Array.isArray(req.body?.checklist) ? req.body.checklist.map(String) : [];
      const reason = String(req.body?.reason || '').trim().slice(0, 400);
      if (decision === 'rejected' && !reason) {
        res.status(400).json({ error: 'Provide a rejection reason.' });
        return;
      }

      const store = getStore();
      let subjectName = '';
      if (subjectType === 'worker') {
        const wp = store.workerProfiles.find((p) => p.userId === req.params.id);
        const u = store.users.find((x) => x.id === req.params.id);
        if (!wp || !u) {
          res.status(404).json({ error: 'Worker record not found.' });
          return;
        }
        wp.verificationStatus = decision;
        wp.rejectionReason = decision === 'rejected' ? reason : '';
        wp.documents.forEach((d) => (d.verificationStatus = decision));
        subjectName = u.fullName;
      } else {
        const ep = store.employerProfiles.find((p) => p.userId === req.params.id);
        if (!ep) {
          res.status(404).json({ error: 'Employer record not found.' });
          return;
        }
        ep.verificationStatus = decision;
        ep.rejectionReason = decision === 'rejected' ? reason : '';
        ep.documents.forEach((d) => (d.verificationStatus = decision));
        for (const j of store.jobs) {
          if (j.employerUserId === ep.userId) j.employerVerified = decision === 'approved';
        }
        subjectName = ep.businessName;
      }

      store.verificationHistory.unshift({
        id: makeId('vh'),
        subjectType,
        subjectId: req.params.id,
        subjectName,
        reviewedByName: req.user!.fullName,
        decision,
        checklist,
        reason: reason || 'All verification checklist items approved.',
        decidedAt: new Date().toISOString(),
      });
      store.notifications.unshift({
        id: makeId('not'),
        userId: req.params.id,
        title: `Verification ${decision === 'approved' ? 'Approved' : 'Rejected'}`,
        message:
          decision === 'approved'
            ? 'Your WorkBridge profile verification has been approved.'
            : `Verification rejected: ${reason}`,
        category: 'Verification Update',
        channel: 'in_app',
        isRead: false,
        createdAt: new Date().toISOString(),
      });
      addAuditLog(
        req.user!,
        `VERIFICATION_${decision.toUpperCase()}`,
        subjectType,
        `${subjectName} verification ${decision}. ${reason}`,
        req.params.id,
      );
      saveStore();
      res.json({ ok: true, decision });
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

  router.get('/admin/complaints', requireAuth, requirePermission('complaints', 'view'), (_req, res) => {
    const store = getStore();
    res.json({
      complaints: store.complaints,
      supportStaff: store.users
        .filter((u) => isAdminRole(u.role))
        .map((u) => ({ id: u.id, fullName: u.fullName, role: u.role })),
    });
  });

  router.patch('/admin/complaints/:id', requireAuth, requirePermission('complaints', 'edit'), (req: AuthedRequest, res) => {
    const schema = z.object({
      status: z.enum(['Open', 'Assigned', 'In Progress', 'Resolved', 'Closed']).optional(),
      assignedToUserId: z.string().optional(),
      resolutionNote: z.string().max(1000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid complaint update.' });
      return;
    }
    const store = getStore();
    const cmp = store.complaints.find((c) => c.id === req.params.id);
    if (!cmp) {
      res.status(404).json({ error: 'Complaint not found.' });
      return;
    }
    if (parsed.data.status) cmp.status = parsed.data.status;
    if (parsed.data.assignedToUserId) {
      const staff = store.users.find((u) => u.id === parsed.data.assignedToUserId);
      cmp.assignedToUserId = parsed.data.assignedToUserId;
      cmp.assignedToName = staff?.fullName || '';
    }
    if (parsed.data.resolutionNote !== undefined) {
      cmp.resolutionNote = parsed.data.resolutionNote;
    }
    cmp.updatedAt = new Date().toISOString();
    addAuditLog(req.user!, 'COMPLAINT_UPDATED', 'complaint', `${cmp.ticketNo} updated to ${cmp.status}`, cmp.id);
    saveStore();
    res.json({ complaint: cmp });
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
      res.status(400).json({ error: 'Super Admin always retains full permissions.' });
      return;
    }
    const incoming = req.body?.permissions;
    if (!incoming || typeof incoming !== 'object') {
      res.status(400).json({ error: 'Invalid permission matrix.' });
      return;
    }
    role.permissions = incoming;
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
      accountStatus: 'active',
      emailVerified: true,
      mobileVerified: true,
      createdAt: new Date().toISOString(),
      passwordHash: hashPassword(parsed.data.password),
      tokenVersion: 1,
      preferredLanguage: 'en',
      allowedPortalRoles,
    };
    store.users.push(user);
    addAuditLog(req.user!, 'ADMIN_CREATED', 'user', `Created ${user.role}: ${user.email}`, user.id);
    saveStore();
    res.status(201).json({ admin: toPublicUser(user) });
  });

  router.patch('/admin/admins/:id', requireAuth, requireRole('super_admin'), (req: AuthedRequest, res) => {
    const schema = z.object({
      fullName: z.string().trim().min(2).max(120).optional(),
      mobile: z.string().trim().min(8).max(16).optional(),
      accountStatus: z.enum(['active', 'inactive', 'suspended', 'blocked']).optional(),
      role: z.enum(['admin', 'verification_manager', 'support_manager']).optional(),
      allowedPortalRoles: z.array(z.enum(['worker', 'employer'])).optional(),
      revokeSessions: z.boolean().optional(),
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
    addAuditLog(
      req.user!,
      parsed.data.accountStatus && parsed.data.accountStatus !== 'active'
        ? 'ADMIN_ACCESS_REVOKED'
        : 'ADMIN_UPDATED',
      'user',
      `Updated admin ${target.email} (${changes.join(', ') || 'no changes'})`,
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

  router.get('/admin/audit-logs', requireAuth, requireRole('super_admin'), (_req, res) => {
    res.json({ logs: getStore().auditLogs });
  });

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

  return router;
}
