import type { DatabaseState, StoredUser } from './store.ts';
import { hashPassword } from './store.ts';
import type { DemoAccountInfo, RoleSlug } from '../shared/types.ts';

export function isDemoModeEnabled(): boolean {
  return (
    process.env.ENABLE_DEMO_ACCOUNTS === 'true' ||
    process.env.NODE_ENV !== 'production'
  );
}

interface DemoSeedSpec {
  id: string;
  fullName: string;
  email: string;
  mobile: string;
  role: RoleSlug;
  roleLabel: string;
  loginPath: string;
  dashboardPath: string;
  envPassKey: string;
  defaultDevPassword: string;
  summary: string;
}

export const DEMO_ACCOUNT_SPECS: DemoSeedSpec[] = [
  {
    id: 'usr_demo_super_admin',
    fullName: 'Harishankar Kulkarni',
    email: 'superadmin@workbridge.demo',
    mobile: '+91 98450 11001',
    role: 'super_admin',
    roleLabel: 'SUPER ADMIN',
    loginPath: '/admin-login',
    dashboardPath: '/admin',
    envPassKey: 'DEMO_SUPER_ADMIN_PASSWORD',
    defaultDevPassword: process.env.DEMO_SUPER_ADMIN_PASSWORD || 'WbSuper@2026',
    summary: 'Full platform control, staff RBAC, audit logs, and support conversation monitoring.',
  },
  {
    id: 'usr_demo_admin',
    fullName: 'Nandini Deshmukh',
    email: 'admin@workbridge.demo',
    mobile: '+91 98450 11002',
    role: 'admin',
    roleLabel: 'ADMIN',
    loginPath: '/admin-login',
    dashboardPath: '/admin',
    envPassKey: 'DEMO_ADMIN_PASSWORD',
    defaultDevPassword: process.env.DEMO_ADMIN_PASSWORD || 'WbAdmin@2026',
    summary: 'Operations dashboard across workers, employers, jobs, applications, and reports.',
  },
  {
    id: 'usr_demo_verification_mgr',
    fullName: 'Prakash Shetty',
    email: 'verify@workbridge.demo',
    mobile: '+91 98450 11003',
    role: 'verification_manager',
    roleLabel: 'VERIFICATION MANAGER',
    loginPath: '/verification-manager/login',
    dashboardPath: '/verification-manager/dashboard',
    envPassKey: 'DEMO_VERIFICATION_PASSWORD',
    defaultDevPassword: process.env.DEMO_VERIFICATION_PASSWORD || 'WbVerify@2026',
    summary: 'Separate portal for reviewing, approving, rejecting, and requesting changes on job postings.',
  },
  {
    id: 'usr_demo_support_mgr',
    fullName: 'Anjali Menon',
    email: 'support@workbridge.demo',
    mobile: '+91 98450 11004',
    role: 'support_manager',
    roleLabel: 'SUPPORT MANAGER',
    loginPath: '/support-manager/login',
    dashboardPath: '/support-manager/dashboard',
    envPassKey: 'DEMO_SUPPORT_PASSWORD',
    defaultDevPassword: process.env.DEMO_SUPPORT_PASSWORD || 'WbSupport@2026',
    summary: 'Separate portal for managing Worker & Employer conversations, internal notes, and escalations.',
  },
  {
    id: 'usr_employer_1',
    fullName: 'Vikramaditya Rao',
    email: 'vikram@deccancivil.demo',
    mobile: '+91 98450 22001',
    role: 'employer',
    roleLabel: 'EMPLOYER',
    loginPath: '/login?portal=employer',
    dashboardPath: '/employer',
    envPassKey: 'DEMO_EMPLOYER_PASSWORD',
    defaultDevPassword: process.env.DEMO_EMPLOYER_PASSWORD || 'WbEmployer@2026',
    summary: 'Post jobs, manage applicants, track attendance, and record wage payments.',
  },
  {
    id: 'usr_worker_1',
    fullName: 'Ramesh Naik',
    email: 'ramesh.worker@workbridge.demo',
    mobile: '+91 98450 33001',
    role: 'worker',
    roleLabel: 'WORKER',
    loginPath: '/login?portal=worker',
    dashboardPath: '/worker',
    envPassKey: 'DEMO_WORKER_PASSWORD',
    defaultDevPassword: process.env.DEMO_WORKER_PASSWORD || 'WbWorker@2026',
    summary: 'Browse verified jobs, apply, check attendance, track wages, and message support.',
  },
];

export function getDemoAccountInfos(state: DatabaseState): DemoAccountInfo[] {
  if (!isDemoModeEnabled()) return [];
  const allowPasswords = process.env.NODE_ENV !== 'production' || process.env.SHOW_DEMO_PASSWORDS === 'true';
  return DEMO_ACCOUNT_SPECS.map((spec) => {
    const dbUser = state.users.find((u) => u.id === spec.id || u.email.toLowerCase() === spec.email.toLowerCase());
    if (!dbUser) return null;
    return {
      id: dbUser.id,
      fullName: dbUser.fullName,
      email: dbUser.email,
      role: dbUser.role,
      roleLabel: spec.roleLabel,
      loginPath: spec.loginPath,
      dashboardPath: spec.dashboardPath,
      demoPassword: allowPasswords ? spec.defaultDevPassword : undefined,
      summary: spec.summary,
    };
  }).filter(Boolean) as DemoAccountInfo[];
}

export function seedDemoData(state: DatabaseState): boolean {
  if (!isDemoModeEnabled()) return false;
  let changed = false;
  const now = new Date().toISOString();

  // 1. Idempotently ensure all 6 WorkBridge demo accounts exist with hashed passwords
  for (const spec of DEMO_ACCOUNT_SPECS) {
    let existing = state.users.find(
      (u) => u.id === spec.id || u.email.toLowerCase() === spec.email.toLowerCase(),
    );
    if (!existing) {
      const user: StoredUser = {
        id: spec.id,
        fullName: spec.fullName,
        email: spec.email,
        mobile: spec.mobile,
        role: spec.role,
        accountStatus: 'active',
        emailVerified: true,
        mobileVerified: true,
        createdAt: now,
        isDemo: true,
        tokenVersion: 1,
        preferredLanguage: 'en',
        passwordHash: hashPassword(spec.defaultDevPassword),
      };
      state.users.push(user);
      changed = true;
    } else if (existing.isDemo && spec.role !== 'worker' && spec.role !== 'employer') {
      // Ensure demo staff stay active with valid role
      if (existing.role !== spec.role || existing.accountStatus !== 'active') {
        existing.role = spec.role;
        existing.accountStatus = 'active';
        changed = true;
      }
    } else if (existing.isDemo && (spec.id === 'usr_worker_1' || spec.id === 'usr_employer_1')) {
      // Allow real password-based login with dev demo password for seeded Worker/Employer too
      if (!existing.fullName) {
        existing.fullName = spec.fullName;
        changed = true;
      }
    }
  }

  // Ensure demo worker & employer have working scrypt passwords matching DEMO_ACCOUNT_SPECS
  // (stored once when seeding flag is absent so user password resets aren't overwritten)
  const demoFlagKey = '__demoPasswordsSeeded_v2';
  const meta = state as unknown as Record<string, unknown>;
  if (!meta[demoFlagKey]) {
    for (const spec of DEMO_ACCOUNT_SPECS) {
      const u = state.users.find((x) => x.id === spec.id || x.email.toLowerCase() === spec.email.toLowerCase());
      if (u && u.isDemo) {
        u.passwordHash = hashPassword(spec.defaultDevPassword);
        changed = true;
      }
    }
    meta[demoFlagKey] = true;
    changed = true;
  }

  // Mark adminClaimed when demo super admin is seeded so /admin-login opens Sign In cleanly
  if (state.users.some((u) => u.role === 'super_admin') && !state.adminClaimed) {
    state.adminClaimed = true;
    changed = true;
  }

  // 2. Ensure Verification Manager has all 5 job states represented (pending, under_review, approved, rejected, changes_required)
  const demoJobsToEnsure = [
    {
      id: 'job_demo_ver_pending',
      status: 'pending_verification' as const,
      title: 'Solar Panel Mounting Crew',
      categoryId: 'cat_electrician',
      categoryName: 'Electricians',
      description: 'Install rooftop solar mounting frames and DC cable trays across a commercial warehouse.',
      dailyWage: 950,
      vacancies: 6,
      locationLabel: 'Whitefield Industrial Area, Bengaluru',
      city: 'Bengaluru',
      state: 'Karnataka',
      requiredSkills: ['Solar Mounting', 'Safety Harness', 'Basic Wiring'],
      jobType: 'Contract' as const,
      isUrgent: false,
      isBulk: false,
      rejectionReason: '',
    },
    {
      id: 'job_demo_ver_review',
      status: 'under_review' as const,
      title: 'Warehouse Inventory Packing Team',
      categoryId: 'cat_helper',
      categoryName: 'Helpers & Loaders',
      description: 'Sorting, barcode scanning, and pallet wrapping for evening dispatch operations.',
      dailyWage: 620,
      vacancies: 15,
      locationLabel: 'Bommasandra Industrial Hub, Bengaluru',
      city: 'Bengaluru',
      state: 'Karnataka',
      requiredSkills: ['Packing', 'Barcode Scanning', 'Loading'],
      jobType: 'Bulk Project' as const,
      isUrgent: true,
      isBulk: true,
      rejectionReason: '',
    },
    {
      id: 'job_demo_ver_changes',
      status: 'changes_required' as const,
      title: 'Night Shift Security Supervisors',
      categoryId: 'cat_security',
      categoryName: 'Security Guards',
      description: 'Supervise gate entry logs and perimeter patrols at a residential township.',
      dailyWage: 800,
      vacancies: 4,
      locationLabel: 'Sarjapur Road, Bengaluru',
      city: 'Bengaluru',
      state: 'Karnataka',
      requiredSkills: ['Gate Control', 'Logbook Reporting', 'CCTV Basics'],
      jobType: 'Shift-Based' as const,
      isUrgent: false,
      isBulk: false,
      rejectionReason: 'Please clarify exact shift timings, weekly off policy, and supervisor reporting contact.',
    },
    {
      id: 'job_demo_ver_rejected',
      status: 'rejected' as const,
      title: 'Urgent Unspecified Site Labour',
      categoryId: 'cat_construction',
      categoryName: 'Construction Workers',
      description: 'General work required immediately. Call for details.',
      dailyWage: 5500,
      vacancies: 20,
      locationLabel: 'Electronic City, Bengaluru',
      city: 'Bengaluru',
      state: 'Karnataka',
      requiredSkills: ['General Labour'],
      jobType: 'Daily Wage' as const,
      isUrgent: true,
      isBulk: false,
      rejectionReason: 'Incomplete job description and unusually high unverified daily wage figure. Please resubmit accurate details.',
    },
  ];

  const employer = state.users.find((u) => u.id === 'usr_employer_1');
  if (employer) {
    for (const dj of demoJobsToEnsure) {
      if (!state.jobs.some((j) => j.id === dj.id)) {
        state.jobs.push({
          id: dj.id,
          employerUserId: employer.id,
          employerName: 'Deccan Civil Works Pvt. Ltd. (Demo)',
          employerVerified: true,
          categoryId: dj.categoryId,
          categoryName: dj.categoryName,
          title: dj.title,
          description: dj.description,
          vacancies: dj.vacancies,
          dailyWage: dj.dailyWage,
          paymentFrequency: 'Weekly',
          locationLabel: dj.locationLabel,
          city: dj.city,
          state: dj.state,
          distanceKm: 8,
          startDate: '2027-01-05',
          endDate: '2027-02-05',
          workingHours: '8:00 AM – 5:00 PM',
          requiredSkills: dj.requiredSkills,
          experienceRequired: '1+ year preferred',
          foodProvided: true,
          accommodationProvided: false,
          instructions: 'Carry original ID proof and safety footwear.',
          applicationDeadline: '2027-01-10',
          jobType: dj.jobType,
          isUrgent: dj.isUrgent,
          isBulk: dj.isBulk,
          status: dj.status,
          postedAt: now,
          submittedForVerificationAt: now,
          rejectionReason: dj.rejectionReason || undefined,
          verifiedByName: dj.status === 'rejected' || dj.status === 'changes_required' ? 'Prakash Shetty' : undefined,
          verifiedAt: dj.status === 'rejected' || dj.status === 'changes_required' ? now : undefined,
          contactInfo: 'Site Desk · +91 98450 22001',
          isDemoData: true,
        });
        changed = true;
      }
    }
  }

  // 3. Ensure Support Manager has rich Worker & Employer conversations (Pending, In Progress, Resolved, Escalated + internal note)
  const supportUser = state.users.find((u) => u.id === 'usr_demo_support_mgr');
  const workerUser = state.users.find((u) => u.id === 'usr_worker_1');
  if (supportUser && workerUser && employer) {
    const demoTickets = [
      {
        id: 'cmp_demo_worker_wage',
        ticketNo: 'WB-SUP-2041',
        submittedByUserId: workerUser.id,
        submittedByName: workerUser.fullName,
        submittedByRole: 'worker' as const,
        category: 'Wage / Payment' as const,
        subject: 'Overtime hours missing from weekly wage summary',
        description: 'I worked 2 extra hours on Tuesday and Wednesday at the Peenya plumbing site, but my wage slip only shows standard shift hours.',
        status: 'In Progress' as const,
        priority: 'High' as const,
        escalated: false,
        messages: [
          {
            id: 'msg_dw_1',
            complaintId: 'cmp_demo_worker_wage',
            senderId: workerUser.id,
            senderName: workerUser.fullName,
            senderRole: 'worker' as const,
            body: 'I worked 2 extra hours on Tuesday and Wednesday at the Peenya plumbing site, but my wage slip only shows standard shift hours.',
            isInternal: false,
            createdAt: '2026-12-28T09:15:00.000Z',
          },
          {
            id: 'msg_dw_2',
            complaintId: 'cmp_demo_worker_wage',
            senderId: supportUser.id,
            senderName: supportUser.fullName,
            senderRole: 'support_manager' as const,
            body: 'Internal check: verified attendance sheet with site supervisor. Pending employer confirmation of 4 overtime hours.',
            isInternal: true,
            createdAt: '2026-12-28T10:05:00.000Z',
          },
          {
            id: 'msg_dw_3',
            complaintId: 'cmp_demo_worker_wage',
            senderId: supportUser.id,
            senderName: supportUser.fullName,
            senderRole: 'support_manager' as const,
            body: 'Thank you Ramesh. We are reviewing your attendance logs with Deccan Civil Works and will update you today.',
            isInternal: false,
            createdAt: '2026-12-28T10:20:00.000Z',
          },
        ],
      },
      {
        id: 'cmp_demo_emp_verif',
        ticketNo: 'WB-SUP-2042',
        submittedByUserId: employer.id,
        submittedByName: employer.fullName,
        submittedByRole: 'employer' as const,
        category: 'Verification' as const,
        subject: 'Question about changes requested on Night Shift Security job',
        description: 'We received a Changes Required notice. Can we add split shift timings and keep the same job ID?',
        status: 'Awaiting User' as const,
        priority: 'Medium' as const,
        escalated: false,
        messages: [
          {
            id: 'msg_de_1',
            complaintId: 'cmp_demo_emp_verif',
            senderId: employer.id,
            senderName: employer.fullName,
            senderRole: 'employer' as const,
            body: 'We received a Changes Required notice. Can we add split shift timings and keep the same job ID?',
            isInternal: false,
            createdAt: '2026-12-28T11:30:00.000Z',
          },
          {
            id: 'msg_de_2',
            complaintId: 'cmp_demo_emp_verif',
            senderId: supportUser.id,
            senderName: supportUser.fullName,
            senderRole: 'support_manager' as const,
            body: 'Yes! Open Manage Jobs and click Edit & Resubmit. Please include exact start/end times and your weekly off schedule.',
            isInternal: false,
            isInfoRequest: true,
            createdAt: '2026-12-28T11:55:00.000Z',
          },
        ],
      },
      {
        id: 'cmp_demo_escalated',
        ticketNo: 'WB-SUP-2043',
        submittedByUserId: workerUser.id,
        submittedByName: workerUser.fullName,
        submittedByRole: 'worker' as const,
        category: 'Safety / Conduct' as const,
        subject: 'Safety harness shortage reported at site gate',
        description: 'Two workers were asked to inspect an elevated scaffold without certified harnesses.',
        status: 'Pending' as const,
        priority: 'High' as const,
        escalated: true,
        escalationNote: 'Escalated to Super Admin for urgent safety compliance review.',
        messages: [
          {
            id: 'msg_esc_1',
            complaintId: 'cmp_demo_escalated',
            senderId: workerUser.id,
            senderName: workerUser.fullName,
            senderRole: 'worker' as const,
            body: 'Two workers were asked to inspect an elevated scaffold without certified harnesses.',
            isInternal: false,
            createdAt: '2026-12-29T07:40:00.000Z',
          },
          {
            id: 'msg_esc_2',
            complaintId: 'cmp_demo_escalated',
            senderId: supportUser.id,
            senderName: supportUser.fullName,
            senderRole: 'support_manager' as const,
            body: 'Flagged high severity and escalated to Super Admin immediately.',
            isInternal: true,
            createdAt: '2026-12-29T07:50:00.000Z',
          },
        ],
      },
    ];

    for (const dt of demoTickets) {
      if (!state.complaints.some((c) => c.id === dt.id)) {
        state.complaints.push({
          id: dt.id,
          ticketNo: dt.ticketNo,
          submittedByUserId: dt.submittedByUserId,
          submittedByName: dt.submittedByName,
          submittedByRole: dt.submittedByRole,
          category: dt.category,
          subject: dt.subject,
          description: dt.description,
          status: dt.status,
          priority: dt.priority,
          assignedToUserId: supportUser.id,
          assignedToName: supportUser.fullName,
          escalated: dt.escalated,
          escalationNote: dt.escalationNote,
          messages: dt.messages,
          firstResponseAt: dt.messages[1]?.createdAt,
          createdAt: dt.messages[0].createdAt,
          updatedAt: dt.messages[dt.messages.length - 1].createdAt,
        });
        changed = true;
      }
    }
  }

  return changed;
}
