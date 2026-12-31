import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ActionKey,
  AttendanceRecord,
  AuditLogItem,
  BulkRecruitmentRequest,
  ComplaintItem,
  ContactMessage,
  EmployerProfile,
  JobApplication,
  JobCategory,
  JobPosting,
  LanguageCode,
  ModuleKey,
  NotificationItem,
  NotificationTemplate,
  PaymentRecord,
  PermissionMap,
  PublicUser,
  RoleDefinition,
  RoleSlug,
  SystemSettings,
  TranslatedJobFields,
  UrgentRecruitmentRequest,
  UserRecord,
  VerificationHistoryItem,
  WageRecord,
  WorkerProfile,
} from '../shared/types.ts';
import { seedDemoData } from './seedDemo.ts';

export interface StoredUser extends UserRecord {
  passwordHash: string;
}

export interface DatabaseState {
  roles: RoleDefinition[];
  users: StoredUser[];
  workerProfiles: WorkerProfile[];
  employerProfiles: EmployerProfile[];
  categories: JobCategory[];
  jobs: JobPosting[];
  applications: JobApplication[];
  savedJobs: Array<{ workerUserId: string; jobId: string; savedAt: string }>;
  urgentRequests: UrgentRecruitmentRequest[];
  bulkRequests: BulkRecruitmentRequest[];
  attendance: AttendanceRecord[];
  wages: WageRecord[];
  payments: PaymentRecord[];
  notifications: NotificationItem[];
  notificationTemplates: NotificationTemplate[];
  complaints: ComplaintItem[];
  verificationHistory: VerificationHistoryItem[];
  auditLogs: AuditLogItem[];
  contactMessages: ContactMessage[];
  settings: SystemSettings;
  adminClaimed: boolean;
  jobTranslations?: Record<string, Partial<Record<LanguageCode, TranslatedJobFields & { hash: string }>>>;
  textTranslations?: Partial<Record<LanguageCode, Record<string, string>>>;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'workbridge-store.json');

// Signing secret stays strictly in server memory if SESSION_SECRET is unset.
const TOKEN_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const stored = Buffer.from(keyHex, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

export function signSessionToken(
  userId: string,
  role: RoleSlug,
  activeRole: RoleSlug = role,
  tokenVersion = 1,
): string {
  const payload = {
    sub: userId,
    role,
    activeRole,
    tv: tokenVersion,
    exp: Date.now() + 1000 * 60 * 60 * 24, // 24 hours
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(
  token: string,
): { sub: string; role: RoleSlug; activeRole: RoleSlug; tv: number } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expected = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(encoded)
    .digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const decoded = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as {
      sub?: string;
      role?: RoleSlug;
      activeRole?: RoleSlug;
      tv?: number;
      exp?: number;
    };
    if (!decoded.sub || !decoded.role || !decoded.exp || decoded.exp < Date.now()) {
      return null;
    }
    return {
      sub: decoded.sub,
      role: decoded.role,
      activeRole: decoded.activeRole || decoded.role,
      tv: typeof decoded.tv === 'number' ? decoded.tv : 1,
    };
  } catch {
    return null;
  }
}

export function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export const ALL_MODULES: Array<{ key: ModuleKey; label: string }> = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'workers', label: 'Workers Management' },
  { key: 'employers', label: 'Employers Management' },
  { key: 'verifications', label: 'Verification Workspace' },
  { key: 'categories', label: 'Job Categories' },
  { key: 'jobs', label: 'Job Postings' },
  { key: 'applications', label: 'Applications' },
  { key: 'recruitment', label: 'Urgent & Bulk Recruitment' },
  { key: 'attendance_wages', label: 'Attendance & Wages' },
  { key: 'complaints', label: 'Complaints & Support' },
  { key: 'notifications', label: 'Notifications' },
  { key: 'reports', label: 'Reports & Analytics' },
  { key: 'roles', label: 'Roles & Permissions' },
  { key: 'settings', label: 'System Settings' },
];

export const ALL_ACTIONS: ActionKey[] = [
  'view',
  'create',
  'edit',
  'delete',
  'approve',
  'reject',
  'export',
];

function fullPermissions(): PermissionMap {
  const map: PermissionMap = {};
  for (const mod of ALL_MODULES) {
    map[mod.key] = [...ALL_ACTIONS];
  }
  return map;
}

function buildInitialRoles(): RoleDefinition[] {
  return [
    {
      id: 'role_super_admin',
      slug: 'super_admin',
      name: 'Super Admin',
      description: 'Complete platform control including administrators, role permissions, audit logs, and system settings.',
      isAdminRole: true,
      permissions: fullPermissions(),
    },
    {
      id: 'role_admin',
      slug: 'admin',
      name: 'Admin',
      description: 'Day-to-day operational management of workers, job categories, applications, attendance, wages, reports, and read-only activity monitoring.',
      isAdminRole: true,
      permissions: {
        dashboard: ['view'],
        workers: ['view', 'edit', 'export'],
        employers: ['view', 'export'],
        categories: ['view', 'create', 'edit'],
        jobs: ['view', 'edit', 'delete'],
        applications: ['view', 'edit', 'export'],
        recruitment: ['view', 'edit', 'export'],
        attendance_wages: ['view', 'edit', 'export'],
        notifications: ['view', 'create'],
        reports: ['view', 'export'],
      },
    },
    {
      id: 'role_verification_manager',
      slug: 'verification_manager',
      name: 'Verification Manager',
      description: 'Exclusively approves, rejects, revokes, and restores Employer access and verifies Employer job postings.',
      isAdminRole: true,
      permissions: {
        dashboard: ['view'],
        workers: ['view'],
        employers: ['view', 'approve', 'reject'],
        jobs: ['view', 'approve', 'reject'],
        verifications: ['view', 'approve', 'reject'],
        notifications: ['view'],
      },
    },
    {
      id: 'role_support_manager',
      slug: 'support_manager',
      name: 'Support Manager',
      description: 'Handles worker and employer complaints, reported jobs, ticket assignments, and dispute resolutions.',
      isAdminRole: true,
      permissions: {
        dashboard: ['view'],
        workers: ['view'],
        employers: ['view'],
        jobs: ['view'],
        applications: ['view'],
        complaints: ['view', 'edit', 'approve', 'reject'],
        notifications: ['view', 'create'],
      },
    },
    {
      id: 'role_employer',
      slug: 'employer',
      name: 'Employer',
      description: 'Posts jobs, manages urgent and bulk hiring, tracks worker attendance, and records wage payments.',
      isAdminRole: false,
      permissions: {},
    },
    {
      id: 'role_worker',
      slug: 'worker',
      name: 'Worker',
      description: 'Discovers nearby and urgent jobs, manages profile, tracks applications, attendance, and wage records.',
      isAdminRole: false,
      permissions: {},
    },
  ];
}

function buildSeedState(): DatabaseState {
  // Unusable random hash placeholder for demo accounts; demo login uses a dedicated non-admin server flow.
  const lockedDemoHash = () => hashPassword(crypto.randomBytes(24).toString('hex'));

  const categories: JobCategory[] = [
    { id: 'cat_construction', name: 'Construction Workers', slug: 'construction-workers', description: 'Masons, bar benders, centering teams, and site crews.', iconName: 'HardHat', isActive: true },
    { id: 'cat_electrician', name: 'Electricians', slug: 'electricians', description: 'Wiring, panel inspection, lighting, and industrial maintenance.', iconName: 'Zap', isActive: true },
    { id: 'cat_plumber', name: 'Plumbers', slug: 'plumbers', description: 'Pipe fitting, drainage, water tanks, and sanitary maintenance.', iconName: 'Wrench', isActive: true },
    { id: 'cat_painter', name: 'Painters', slug: 'painters', description: 'Interior, exterior, texture coating, and waterproofing teams.', iconName: 'Paintbrush', isActive: true },
    { id: 'cat_carpenter', name: 'Carpenters', slug: 'carpenters', description: 'Furniture assembly, shuttering, doors, and interior woodwork.', iconName: 'Hammer', isActive: true },
    { id: 'cat_driver', name: 'Drivers', slug: 'drivers', description: 'Commercial van, light truck, and site material drivers.', iconName: 'Truck', isActive: true },
    { id: 'cat_housekeeping', name: 'Housekeeping', slug: 'housekeeping', description: 'Corporate office, residential, and hospital cleaning staff.', iconName: 'Sparkles', isActive: true },
    { id: 'cat_factory', name: 'Factory Workers', slug: 'factory-workers', description: 'Assembly line, packing, loading, and machine helpers.', iconName: 'Factory', isActive: true },
    { id: 'cat_helper', name: 'Helpers', slug: 'helpers', description: 'General site, warehouse, and shifting support helpers.', iconName: 'Users', isActive: true },
    { id: 'cat_security', name: 'Security Guards', slug: 'security-guards', description: 'Day and night gate control, site patrol, and access logs.', iconName: 'Shield', isActive: true },
    { id: 'cat_hotel', name: 'Hotel Staff', slug: 'hotel-staff', description: 'Banquet service, kitchen helpers, stewards, and front desk.', iconName: 'Utensils', isActive: true },
    { id: 'cat_delivery', name: 'Delivery Workers', slug: 'delivery-workers', description: 'Warehouse dispatch, parcel sorting, and last-mile couriers.', iconName: 'Package', isActive: true },
  ];

  const users: StoredUser[] = [
    {
      id: 'usr_worker_1',
      fullName: 'Ramesh Kumar (Demo Worker)',
      email: 'ramesh.worker@workbridge.demo',
      mobile: '9876543210',
      role: 'worker',
      accountStatus: 'active',
      emailVerified: true,
      mobileVerified: true,
      createdAt: '2026-11-05T09:00:00.000Z',
      passwordHash: lockedDemoHash(),
      isDemo: true,
    },
    {
      id: 'usr_worker_2',
      fullName: 'Lakshmi Devi (Demo)',
      email: 'lakshmi.worker@workbridge.demo',
      mobile: '9876501122',
      role: 'worker',
      accountStatus: 'active',
      emailVerified: true,
      mobileVerified: true,
      createdAt: '2026-11-10T09:00:00.000Z',
      passwordHash: lockedDemoHash(),
      isDemo: true,
    },
    {
      id: 'usr_worker_3',
      fullName: 'Arjun Naik (Demo)',
      email: 'arjun.worker@workbridge.demo',
      mobile: '9845098450',
      role: 'worker',
      accountStatus: 'active',
      emailVerified: false,
      mobileVerified: true,
      createdAt: '2026-11-18T11:30:00.000Z',
      passwordHash: lockedDemoHash(),
      isDemo: true,
    },
    {
      id: 'usr_worker_4',
      fullName: 'Suresh Reddy (Demo)',
      email: 'suresh.worker@workbridge.demo',
      mobile: '9900112233',
      role: 'worker',
      accountStatus: 'active',
      emailVerified: true,
      mobileVerified: true,
      createdAt: '2026-12-01T08:15:00.000Z',
      passwordHash: lockedDemoHash(),
      isDemo: true,
    },
    {
      id: 'usr_employer_1',
      fullName: 'Vikram Deshmukh (Demo Employer)',
      email: 'vikram@deccancivil.demo',
      mobile: '9820012345',
      role: 'employer',
      accountStatus: 'active',
      emailVerified: true,
      mobileVerified: true,
      createdAt: '2026-10-20T10:00:00.000Z',
      passwordHash: lockedDemoHash(),
      isDemo: true,
    },
    {
      id: 'usr_employer_2',
      fullName: 'Meera Nair (Demo Employer)',
      email: 'meera@kaverifacilities.demo',
      mobile: '9844056789',
      role: 'employer',
      accountStatus: 'active',
      emailVerified: true,
      mobileVerified: true,
      createdAt: '2026-11-02T14:20:00.000Z',
      passwordHash: lockedDemoHash(),
      isDemo: true,
    },
    {
      id: 'usr_employer_3',
      fullName: 'Karan Patel (Demo Employer)',
      email: 'karan@shreelogistics.demo',
      mobile: '9712098765',
      role: 'employer',
      accountStatus: 'active',
      emailVerified: true,
      mobileVerified: true,
      createdAt: '2026-12-04T09:45:00.000Z',
      passwordHash: lockedDemoHash(),
      isDemo: true,
    },
  ];

  const workerProfiles: WorkerProfile[] = [
    {
      userId: 'usr_worker_1',
      workerCode: 'WB-WRK-1001',
      dateOfBirth: '1993-04-12',
      gender: 'Male',
      address: '24, 3rd Cross, Peenya Industrial Area',
      city: 'Bengaluru',
      state: 'Karnataka',
      pinCode: '560058',
      gpsLabel: '13.0285° N, 77.5197° E',
      preferredLocations: ['Bengaluru', 'Hosur', 'Tumakuru'],
      primaryCategoryId: 'cat_construction',
      categoryIds: ['cat_construction', 'cat_helper'],
      skills: ['Masonry', 'Centering', 'Concrete Mixing', 'Safety Compliance'],
      experienceYears: 6,
      expectedDailyWage: 850,
      availabilityStatus: 'available',
      verificationStatus: 'approved',
      documents: [
        {
          id: 'doc_w1_1',
          docType: 'Government ID Proof',
          docNumberMasked: 'XXXX-XXXX-4821',
          fileName: 'id_proof_ramesh_sample.pdf',
          uploadedAt: '2026-11-05T10:15:00.000Z',
          verificationStatus: 'approved',
        },
      ],
      notificationPreferences: {
        jobAlerts: true,
        urgentAlerts: true,
        applicationUpdates: true,
        wageUpdates: true,
        smsEnabled: false,
      },
    },
    {
      userId: 'usr_worker_2',
      workerCode: 'WB-WRK-1002',
      dateOfBirth: '1995-08-21',
      gender: 'Female',
      address: '12, Kukatpally Housing Board',
      city: 'Hyderabad',
      state: 'Telangana',
      pinCode: '500072',
      gpsLabel: '17.4948° N, 78.3996° E',
      preferredLocations: ['Hyderabad', 'Secunderabad'],
      primaryCategoryId: 'cat_housekeeping',
      categoryIds: ['cat_housekeeping', 'cat_hotel'],
      skills: ['Deep Cleaning', 'Lobby Care', 'Inventory Check', 'Hospitality Etiquette'],
      experienceYears: 4,
      expectedDailyWage: 650,
      availabilityStatus: 'available',
      verificationStatus: 'approved',
      documents: [
        {
          id: 'doc_w2_1',
          docType: 'Government ID Proof',
          docNumberMasked: 'XXXX-XXXX-9104',
          fileName: 'id_proof_lakshmi_sample.pdf',
          uploadedAt: '2026-11-10T11:00:00.000Z',
          verificationStatus: 'approved',
        },
      ],
      notificationPreferences: {
        jobAlerts: true,
        urgentAlerts: true,
        applicationUpdates: true,
        wageUpdates: true,
        smsEnabled: false,
      },
    },
    {
      userId: 'usr_worker_3',
      workerCode: 'WB-WRK-1003',
      dateOfBirth: '1997-01-19',
      gender: 'Male',
      address: '44, Hadapsar Main Road',
      city: 'Pune',
      state: 'Maharashtra',
      pinCode: '411028',
      gpsLabel: '18.5089° N, 73.9259° E',
      preferredLocations: ['Pune', 'Pimpri-Chinchwad'],
      primaryCategoryId: 'cat_electrician',
      categoryIds: ['cat_electrician', 'cat_factory'],
      skills: ['Panel Wiring', 'Multimeter Testing', 'MCB Installation', 'LT Cabling'],
      experienceYears: 5,
      expectedDailyWage: 950,
      availabilityStatus: 'available',
      verificationStatus: 'pending',
      documents: [
        {
          id: 'doc_w3_1',
          docType: 'Government ID & Wireman License',
          docNumberMasked: 'XXXX-XXXX-3318',
          fileName: 'wireman_arjun_sample.pdf',
          uploadedAt: '2026-11-18T12:00:00.000Z',
          verificationStatus: 'pending',
        },
      ],
      notificationPreferences: {
        jobAlerts: true,
        urgentAlerts: true,
        applicationUpdates: true,
        wageUpdates: true,
        smsEnabled: false,
      },
    },
    {
      userId: 'usr_worker_4',
      workerCode: 'WB-WRK-1004',
      dateOfBirth: '1992-06-05',
      gender: 'Male',
      address: '18, Whitefield Industrial Belt',
      city: 'Bengaluru',
      state: 'Karnataka',
      pinCode: '560066',
      gpsLabel: '12.9698° N, 77.7500° E',
      preferredLocations: ['Bengaluru', 'Electronic City'],
      primaryCategoryId: 'cat_delivery',
      categoryIds: ['cat_delivery', 'cat_helper', 'cat_driver'],
      skills: ['Barcode Scanning', 'Dispatch Sorting', 'Heavy Lifting', 'Route Knowledge'],
      experienceYears: 3,
      expectedDailyWage: 700,
      availabilityStatus: 'available',
      verificationStatus: 'approved',
      documents: [
        {
          id: 'doc_w4_1',
          docType: 'Driving License & ID',
          docNumberMasked: 'KA03-XXXX-5520',
          fileName: 'dl_suresh_sample.pdf',
          uploadedAt: '2026-12-01T08:40:00.000Z',
          verificationStatus: 'approved',
        },
      ],
      notificationPreferences: {
        jobAlerts: true,
        urgentAlerts: true,
        applicationUpdates: true,
        wageUpdates: true,
        smsEnabled: false,
      },
    },
  ];

  const employerProfiles: EmployerProfile[] = [
    {
      userId: 'usr_employer_1',
      employerCode: 'WB-EMP-2001',
      businessName: 'Deccan Civil Works Pvt. Ltd. (Demo)',
      businessCategory: 'Construction & Infrastructure',
      description: 'Commercial and institutional civil construction contractor operating active building sites across Bengaluru and Pune.',
      address: '104, MG Road Business Arcade',
      city: 'Bengaluru',
      state: 'Karnataka',
      pinCode: '560001',
      gpsLabel: '12.9716° N, 77.5946° E',
      verificationStatus: 'approved',
      documents: [
        {
          id: 'doc_e1_1',
          docType: 'GST Registration Certificate',
          docNumberMasked: '29AABCDXXXX1Z5',
          fileName: 'gst_deccan_sample.pdf',
          uploadedAt: '2026-10-20T10:30:00.000Z',
          verificationStatus: 'approved',
        },
      ],
    },
    {
      userId: 'usr_employer_2',
      employerCode: 'WB-EMP-2002',
      businessName: 'Kaveri Facility Services (Demo)',
      businessCategory: 'Facility & Hospitality Management',
      description: 'Corporate housekeeping, electrical maintenance, and hotel staffing partner across South India.',
      address: 'Plot 78, Madhapur Tech Zone',
      city: 'Hyderabad',
      state: 'Telangana',
      pinCode: '500081',
      gpsLabel: '17.4483° N, 78.3915° E',
      verificationStatus: 'approved',
      documents: [
        {
          id: 'doc_e2_1',
          docType: 'Business Incorporation Certificate',
          docNumberMasked: 'U74999TGXXXX012',
          fileName: 'inc_kaveri_sample.pdf',
          uploadedAt: '2026-11-02T15:00:00.000Z',
          verificationStatus: 'approved',
        },
      ],
    },
    {
      userId: 'usr_employer_3',
      employerCode: 'WB-EMP-2003',
      businessName: 'Shree Logistics Hub (Demo)',
      businessCategory: 'Warehousing & Logistics',
      description: 'Regional fulfillment centers requiring reliable parcel sorting, loading, and dispatch shifts.',
      address: 'Gate 4, Bhiwandi Logistics Park',
      city: 'Mumbai',
      state: 'Maharashtra',
      pinCode: '421302',
      gpsLabel: '19.2967° N, 73.0631° E',
      verificationStatus: 'pending',
      documents: [
        {
          id: 'doc_e3_1',
          docType: 'Shop & Establishment License',
          docNumberMasked: 'MH-BWD-XXXX87',
          fileName: 'license_shree_sample.pdf',
          uploadedAt: '2026-12-04T10:10:00.000Z',
          verificationStatus: 'pending',
        },
      ],
    },
  ];

  const jobs: JobPosting[] = [
    {
      id: 'job_101',
      employerUserId: 'usr_employer_1',
      employerName: 'Deccan Civil Works Pvt. Ltd. (Demo)',
      employerVerified: true,
      categoryId: 'cat_construction',
      categoryName: 'Construction Workers',
      title: 'Commercial Tower Masonry & Slab Team',
      description: 'Skilled masons and site helpers needed for Phase-2 blockwork, plastering, and concrete curing at a commercial tower project.',
      vacancies: 25,
      dailyWage: 850,
      paymentFrequency: 'Weekly',
      locationLabel: 'Whitefield IT Corridor, Bengaluru',
      city: 'Bengaluru',
      state: 'Karnataka',
      distanceKm: 6,
      gpsCoords: '12.9698, 77.7500',
      startDate: '2026-12-30',
      endDate: '2027-01-30',
      workingHours: '8:00 AM – 5:00 PM (1 hr break)',
      requiredSkills: ['Masonry', 'Centering', 'Safety Compliance'],
      experienceRequired: '2+ Years',
      foodProvided: true,
      accommodationProvided: true,
      instructions: 'Bring safety boots if available. Helmets and reflective vests issued at site gate.',
      applicationDeadline: '2027-01-05',
      jobType: 'Bulk Project',
      isUrgent: false,
      isBulk: true,
      status: 'active',
      postedAt: '2026-12-20T09:00:00.000Z',
      isDemoData: true,
    },
    {
      id: 'job_102',
      employerUserId: 'usr_employer_2',
      employerName: 'Kaveri Facility Services (Demo)',
      employerVerified: true,
      categoryId: 'cat_electrician',
      categoryName: 'Electricians',
      title: 'Industrial LT Panel Maintenance Electricians',
      description: 'Immediate requirement for licensed electricians to inspect distribution boards, replace MCBs, and complete earthing checks.',
      vacancies: 6,
      dailyWage: 1050,
      paymentFrequency: 'Daily',
      locationLabel: 'Hadapsar Industrial Zone, Pune',
      city: 'Pune',
      state: 'Maharashtra',
      distanceKm: 4,
      gpsCoords: '18.5089, 73.9259',
      startDate: '2026-12-29',
      endDate: '2027-01-12',
      workingHours: '9:00 AM – 6:00 PM',
      requiredSkills: ['Panel Wiring', 'Multimeter Testing', 'MCB Installation'],
      experienceRequired: '3+ Years',
      foodProvided: true,
      accommodationProvided: false,
      instructions: 'Report to Supervisor Gate B by 8:45 AM with wireman proof.',
      applicationDeadline: '2026-12-30',
      jobType: 'Shift-Based',
      isUrgent: true,
      isBulk: false,
      urgencyLevel: 'Critical',
      status: 'active',
      postedAt: '2026-12-27T07:30:00.000Z',
      isDemoData: true,
    },
    {
      id: 'job_103',
      employerUserId: 'usr_employer_3',
      employerName: 'Shree Logistics Hub (Demo)',
      employerVerified: false,
      categoryId: 'cat_delivery',
      categoryName: 'Delivery Workers',
      title: 'Fulfillment Center Parcel Sorters & Loaders',
      description: 'High-volume seasonal sorting, barcode scanning, and dispatch loading across day and evening warehouse shifts.',
      vacancies: 50,
      dailyWage: 720,
      paymentFrequency: 'Weekly',
      locationLabel: 'Bhiwandi Logistics Park, Mumbai',
      city: 'Mumbai',
      state: 'Maharashtra',
      distanceKm: 9,
      gpsCoords: '19.2967, 73.0631',
      startDate: '2026-12-31',
      endDate: '2027-02-15',
      workingHours: '7:00 AM – 3:30 PM',
      requiredSkills: ['Barcode Scanning', 'Dispatch Sorting', 'Heavy Lifting'],
      experienceRequired: '0–1 Year',
      foodProvided: true,
      accommodationProvided: false,
      instructions: 'Comfortable handling cartons up to 18 kg. Tea and lunch provided on shift.',
      applicationDeadline: '2027-01-10',
      jobType: 'Bulk Project',
      isUrgent: true,
      isBulk: true,
      urgencyLevel: 'High',
      status: 'active',
      postedAt: '2026-12-25T11:00:00.000Z',
      isDemoData: true,
    },
    {
      id: 'job_104',
      employerUserId: 'usr_employer_2',
      employerName: 'Kaveri Facility Services (Demo)',
      employerVerified: true,
      categoryId: 'cat_hotel',
      categoryName: 'Hotel Staff',
      title: 'Corporate Hospitality & Lobby Housekeeping Team',
      description: 'Uniformed housekeeping staff and lobby stewards required for a 5-star business hotel and conference hall.',
      vacancies: 12,
      dailyWage: 680,
      paymentFrequency: 'Weekly',
      locationLabel: 'Madhapur Tech Zone, Hyderabad',
      city: 'Hyderabad',
      state: 'Telangana',
      distanceKm: 3,
      gpsCoords: '17.4483, 78.3915',
      startDate: '2026-12-30',
      endDate: '2027-01-25',
      workingHours: '8:00 AM – 4:30 PM',
      requiredSkills: ['Deep Cleaning', 'Lobby Care', 'Hospitality Etiquette'],
      experienceRequired: '1+ Year',
      foodProvided: true,
      accommodationProvided: true,
      instructions: 'Uniforms supplied at orientation. Grooming guidelines apply.',
      applicationDeadline: '2027-01-04',
      jobType: 'Contract',
      isUrgent: false,
      isBulk: false,
      status: 'active',
      postedAt: '2026-12-22T10:15:00.000Z',
      isDemoData: true,
    },
    {
      id: 'job_105',
      employerUserId: 'usr_employer_1',
      employerName: 'Deccan Civil Works Pvt. Ltd. (Demo)',
      employerVerified: true,
      categoryId: 'cat_plumber',
      categoryName: 'Plumbers',
      title: 'Hospital Wing Pipe Fitting & Sanitary Installation',
      description: 'CPVC and UPVC line routing, pressure testing, and bathroom fixture installation for a new clinic annex.',
      vacancies: 8,
      dailyWage: 920,
      paymentFrequency: 'Weekly',
      locationLabel: 'Peenya Industrial Belt, Bengaluru',
      city: 'Bengaluru',
      state: 'Karnataka',
      distanceKm: 5,
      gpsCoords: '13.0285, 77.5197',
      startDate: '2027-01-02',
      endDate: '2027-01-28',
      workingHours: '8:30 AM – 5:30 PM',
      requiredSkills: ['CPVC Fitting', 'Pressure Testing', 'Drainage'],
      experienceRequired: '2+ Years',
      foodProvided: false,
      accommodationProvided: false,
      instructions: 'Basic plumbing tool kit preferred; specialty wrenches provided onsite.',
      applicationDeadline: '2027-01-08',
      jobType: 'Daily Wage',
      isUrgent: true,
      isBulk: false,
      urgencyLevel: 'High',
      status: 'active',
      postedAt: '2026-12-26T15:40:00.000Z',
      isDemoData: true,
    },
    {
      id: 'job_106',
      employerUserId: 'usr_employer_2',
      employerName: 'Kaveri Facility Services (Demo)',
      employerVerified: true,
      categoryId: 'cat_security',
      categoryName: 'Security Guards',
      title: 'Gate Access Control & Night Patrol Guards',
      description: 'Dependable security personnel needed for visitor log maintenance, vehicle checks, and CCTV perimeter rounds.',
      vacancies: 10,
      dailyWage: 750,
      paymentFrequency: 'Bi-weekly',
      locationLabel: 'Gachibowli Campus, Hyderabad',
      city: 'Hyderabad',
      state: 'Telangana',
      distanceKm: 7,
      gpsCoords: '17.4401, 78.3489',
      startDate: '2027-01-01',
      endDate: '2027-03-01',
      workingHours: '8-Hour Rotating Shifts',
      requiredSkills: ['Access Logging', 'Gate Control', 'Patrol Discipline'],
      experienceRequired: '1+ Year',
      foodProvided: false,
      accommodationProvided: true,
      instructions: 'Clear identity verification mandatory before first shift.',
      applicationDeadline: '2027-01-06',
      jobType: 'Shift-Based',
      isUrgent: false,
      isBulk: false,
      status: 'active',
      postedAt: '2026-12-21T13:20:00.000Z',
      isDemoData: true,
    },
    {
      id: 'job_107',
      employerUserId: 'usr_employer_3',
      employerName: 'Shree Logistics Hub (Demo)',
      employerVerified: false,
      categoryId: 'cat_factory',
      categoryName: 'Factory Workers',
      title: 'Night Shift Packaging & Pallet Helpers',
      description: 'Looking for dependable night-shift helpers to label cartons, wrap pallets, and assist loading bays.',
      vacancies: 15,
      dailyWage: 780,
      paymentFrequency: 'Weekly',
      locationLabel: 'Electronic City Phase 2, Bengaluru',
      city: 'Bengaluru',
      state: 'Karnataka',
      distanceKm: 8,
      startDate: '2027-01-04',
      endDate: '2027-02-04',
      workingHours: '8:00 PM – 4:30 AM',
      requiredSkills: ['Packing', 'Labeling', 'Heavy Lifting'],
      experienceRequired: '0–1 Year',
      foodProvided: true,
      accommodationProvided: false,
      instructions: 'Bring government ID card for gate pass.',
      applicationDeadline: '2027-01-03',
      jobType: 'Shift-Based',
      isUrgent: false,
      isBulk: true,
      status: 'pending_verification',
      postedAt: '2026-12-28T08:00:00.000Z',
      submittedForVerificationAt: '2026-12-28T08:00:00.000Z',
      contactInfo: 'Karan Patel · +91 9712098765',
      isDemoData: true,
    },
  ];

  const applications: JobApplication[] = [
    {
      id: 'app_1',
      jobId: 'job_101',
      workerUserId: 'usr_worker_1',
      note: '6 years of commercial masonry and slab centering experience in Bengaluru.',
      status: 'Selected',
      appliedAt: '2026-12-21T10:00:00.000Z',
      updatedAt: '2026-12-22T14:00:00.000Z',
    },
    {
      id: 'app_2',
      jobId: 'job_105',
      workerUserId: 'usr_worker_1',
      note: 'Available immediately for Peenya site work.',
      status: 'Under Review',
      appliedAt: '2026-12-26T18:00:00.000Z',
      updatedAt: '2026-12-26T18:00:00.000Z',
    },
    {
      id: 'app_3',
      jobId: 'job_104',
      workerUserId: 'usr_worker_2',
      note: 'Prior 4 years hospitality housekeeping in Hyderabad IT corridor.',
      status: 'Selected',
      appliedAt: '2026-12-22T12:30:00.000Z',
      updatedAt: '2026-12-23T09:15:00.000Z',
    },
    {
      id: 'app_4',
      jobId: 'job_102',
      workerUserId: 'usr_worker_3',
      note: 'Licensed wireman with LT panel inspection experience.',
      status: 'Shortlisted',
      appliedAt: '2026-12-27T09:00:00.000Z',
      updatedAt: '2026-12-27T16:40:00.000Z',
    },
    {
      id: 'app_5',
      jobId: 'job_103',
      workerUserId: 'usr_worker_4',
      note: 'Experienced in warehouse scanning and shift loading.',
      status: 'Applied',
      appliedAt: '2026-12-27T11:20:00.000Z',
      updatedAt: '2026-12-27T11:20:00.000Z',
    },
  ];

  const urgentRequests: UrgentRecruitmentRequest[] = [
    {
      id: 'urg_1',
      jobId: 'job_102',
      employerUserId: 'usr_employer_2',
      jobTitle: 'Industrial LT Panel Maintenance Electricians',
      employerName: 'Kaveri Facility Services (Demo)',
      city: 'Pune',
      dailyWage: 1050,
      workersRequired: 6,
      workersNotified: 18,
      applicationsReceived: 4,
      workersConfirmed: 2,
      joiningDate: '2026-12-29',
      workingHours: '9:00 AM – 6:00 PM',
      urgencyLevel: 'Critical',
      requiredSkills: ['Panel Wiring', 'Multimeter Testing', 'MCB Installation'],
      status: 'open',
      createdAt: '2026-12-27T07:30:00.000Z',
      isDemoData: true,
    },
    {
      id: 'urg_2',
      jobId: 'job_105',
      employerUserId: 'usr_employer_1',
      jobTitle: 'Hospital Wing Pipe Fitting & Sanitary Installation',
      employerName: 'Deccan Civil Works Pvt. Ltd. (Demo)',
      city: 'Bengaluru',
      dailyWage: 920,
      workersRequired: 8,
      workersNotified: 22,
      applicationsReceived: 5,
      workersConfirmed: 3,
      joiningDate: '2027-01-02',
      workingHours: '8:30 AM – 5:30 PM',
      urgencyLevel: 'High',
      requiredSkills: ['CPVC Fitting', 'Pressure Testing', 'Drainage'],
      status: 'open',
      createdAt: '2026-12-26T15:40:00.000Z',
      isDemoData: true,
    },
  ];

  const bulkRequests: BulkRecruitmentRequest[] = [
    {
      id: 'blk_1',
      jobId: 'job_103',
      employerUserId: 'usr_employer_3',
      jobTitle: 'Fulfillment Center Parcel Sorters & Loaders',
      employerName: 'Shree Logistics Hub (Demo)',
      city: 'Mumbai',
      dailyWage: 720,
      workersRequired: 50,
      workersNotified: 40,
      applicationsReceived: 30,
      workersSelected: 22,
      workersConfirmed: 20,
      remainingVacancies: 30,
      status: 'open',
      createdAt: '2026-12-25T11:00:00.000Z',
      isDemoData: true,
    },
    {
      id: 'blk_2',
      jobId: 'job_101',
      employerUserId: 'usr_employer_1',
      jobTitle: 'Commercial Tower Masonry & Slab Team',
      employerName: 'Deccan Civil Works Pvt. Ltd. (Demo)',
      city: 'Bengaluru',
      dailyWage: 850,
      workersRequired: 25,
      workersNotified: 36,
      applicationsReceived: 21,
      workersSelected: 14,
      workersConfirmed: 11,
      remainingVacancies: 14,
      status: 'open',
      createdAt: '2026-12-20T09:00:00.000Z',
      isDemoData: true,
    },
  ];

  const attendance: AttendanceRecord[] = [
    {
      id: 'att_1',
      jobId: 'job_101',
      jobTitle: 'Commercial Tower Masonry & Slab Team',
      workerUserId: 'usr_worker_1',
      workerName: 'Ramesh Kumar (Demo Worker)',
      employerUserId: 'usr_employer_1',
      employerName: 'Deccan Civil Works Pvt. Ltd. (Demo)',
      workDate: '2026-12-26',
      checkIn: '08:02',
      checkOut: '17:00',
      hoursWorked: 8,
      status: 'approved',
      notes: 'Completed Block-B wall plastering section.',
      updatedAt: '2026-12-26T17:15:00.000Z',
    },
    {
      id: 'att_2',
      jobId: 'job_101',
      jobTitle: 'Commercial Tower Masonry & Slab Team',
      workerUserId: 'usr_worker_1',
      workerName: 'Ramesh Kumar (Demo Worker)',
      employerUserId: 'usr_employer_1',
      employerName: 'Deccan Civil Works Pvt. Ltd. (Demo)',
      workDate: '2026-12-27',
      checkIn: '08:05',
      checkOut: '17:05',
      hoursWorked: 8,
      status: 'approved',
      notes: 'On time, full shift completed.',
      updatedAt: '2026-12-27T17:20:00.000Z',
    },
    {
      id: 'att_3',
      jobId: 'job_104',
      jobTitle: 'Corporate Hospitality & Lobby Housekeeping Team',
      workerUserId: 'usr_worker_2',
      workerName: 'Lakshmi Devi (Demo)',
      employerUserId: 'usr_employer_2',
      employerName: 'Kaveri Facility Services (Demo)',
      workDate: '2026-12-27',
      checkIn: '08:00',
      checkOut: '16:30',
      hoursWorked: 8,
      status: 'approved',
      notes: 'Main lobby and conference wing completed.',
      updatedAt: '2026-12-27T16:40:00.000Z',
    },
  ];

  const wages: WageRecord[] = [
    {
      id: 'wag_1',
      jobId: 'job_101',
      jobTitle: 'Commercial Tower Masonry & Slab Team',
      workerUserId: 'usr_worker_1',
      workerName: 'Ramesh Kumar (Demo Worker)',
      employerUserId: 'usr_employer_1',
      employerName: 'Deccan Civil Works Pvt. Ltd. (Demo)',
      dailyWage: 850,
      approvedDays: 2,
      adjustmentAmount: 150,
      adjustmentReason: 'Approved evening concrete curing bonus (Demo)',
      grossPayable: 1850,
      paidAmount: 1000,
      pendingAmount: 850,
      workCompleted: false,
      updatedAt: '2026-12-27T18:00:00.000Z',
    },
    {
      id: 'wag_2',
      jobId: 'job_104',
      jobTitle: 'Corporate Hospitality & Lobby Housekeeping Team',
      workerUserId: 'usr_worker_2',
      workerName: 'Lakshmi Devi (Demo)',
      employerUserId: 'usr_employer_2',
      employerName: 'Kaveri Facility Services (Demo)',
      dailyWage: 680,
      approvedDays: 1,
      adjustmentAmount: 0,
      adjustmentReason: '',
      grossPayable: 680,
      paidAmount: 680,
      pendingAmount: 0,
      workCompleted: false,
      updatedAt: '2026-12-27T17:00:00.000Z',
    },
  ];

  const payments: PaymentRecord[] = [
    {
      id: 'pay_1',
      wageRecordId: 'wag_1',
      jobTitle: 'Commercial Tower Masonry & Slab Team',
      workerUserId: 'usr_worker_1',
      workerName: 'Ramesh Kumar (Demo Worker)',
      employerUserId: 'usr_employer_1',
      employerName: 'Deccan Civil Works Pvt. Ltd. (Demo)',
      receiptNo: 'WB-RCPT-2026-001',
      amount: 1000,
      paymentMethod: 'UPI (Recorded)',
      referenceNote: 'Recorded partial payout for 26 Dec shift & bonus (Demo)',
      recordedAt: '2026-12-26T18:45:00.000Z',
      recordedByName: 'Vikram Deshmukh (Demo Employer)',
    },
    {
      id: 'pay_2',
      wageRecordId: 'wag_2',
      jobTitle: 'Corporate Hospitality & Lobby Housekeeping Team',
      workerUserId: 'usr_worker_2',
      workerName: 'Lakshmi Devi (Demo)',
      employerUserId: 'usr_employer_2',
      employerName: 'Kaveri Facility Services (Demo)',
      receiptNo: 'WB-RCPT-2026-002',
      amount: 680,
      paymentMethod: 'Cash',
      referenceNote: 'Recorded daily shift wage hand-off (Demo)',
      recordedAt: '2026-12-27T17:10:00.000Z',
      recordedByName: 'Meera Nair (Demo Employer)',
    },
  ];

  const notifications: NotificationItem[] = [
    {
      id: 'not_1',
      userId: 'usr_worker_1',
      title: 'Selection Confirmed',
      message: 'You were selected for Commercial Tower Masonry & Slab Team at Deccan Civil Works Pvt. Ltd. (Demo).',
      category: 'Selection Confirmation',
      channel: 'in_app',
      isRead: false,
      createdAt: '2026-12-22T14:05:00.000Z',
    },
    {
      id: 'not_2',
      userId: 'usr_worker_1',
      title: 'Urgent Job Nearby',
      message: 'New urgent opening in Peenya Industrial Belt: Hospital Wing Pipe Fitting (₹920/day).',
      category: 'Urgent Job Alert',
      channel: 'in_app',
      isRead: false,
      createdAt: '2026-12-26T15:45:00.000Z',
    },
    {
      id: 'not_3',
      userId: 'usr_employer_1',
      title: 'Attendance Approved',
      message: 'Daily shift attendance recorded for Ramesh Kumar (Demo Worker) on 27 Dec 2026.',
      category: 'Attendance Update',
      channel: 'in_app',
      isRead: false,
      createdAt: '2026-12-27T17:25:00.000Z',
    },
  ];

  const notificationTemplates: NotificationTemplate[] = [
    {
      id: 'tpl_1',
      code: 'URGENT_JOB_ALERT',
      title: 'Urgent Job Alert',
      channel: 'in_app',
      bodyTemplate: 'Urgent hiring for {{jobTitle}} in {{city}} at ₹{{dailyWage}}/day. Joining {{joiningDate}}.',
    },
    {
      id: 'tpl_2',
      code: 'SELECTION_CONFIRMATION',
      title: 'Selection Confirmation',
      channel: 'in_app',
      bodyTemplate: 'Congratulations! You have been selected for {{jobTitle}} with {{employerName}}.',
    },
    {
      id: 'tpl_3',
      code: 'WAGE_RECORDED',
      title: 'Wage Payment Recorded',
      channel: 'in_app',
      bodyTemplate: 'A wage payment of ₹{{amount}} has been recorded under receipt {{receiptNo}}.',
    },
  ];

  const complaints: ComplaintItem[] = [
    {
      id: 'cmp_1',
      ticketNo: 'WB-TKT-101',
      submittedByUserId: 'usr_worker_1',
      submittedByName: 'Ramesh Kumar (Demo Worker)',
      submittedByRole: 'worker',
      relatedJobId: 'job_101',
      relatedJobTitle: 'Commercial Tower Masonry & Slab Team',
      subject: 'Clarification on overtime calculation for 26 Dec',
      description: 'Worked 1 hour beyond standard 5 PM schedule during curing. Requesting confirmation of recorded bonus.',
      status: 'Open',
      priority: 'Medium',
      createdAt: '2026-12-27T09:10:00.000Z',
      updatedAt: '2026-12-27T09:10:00.000Z',
    },
    {
      id: 'cmp_2',
      ticketNo: 'WB-TKT-102',
      submittedByUserId: 'usr_employer_3',
      submittedByName: 'Shree Logistics Hub (Demo)',
      submittedByRole: 'employer',
      relatedJobId: 'job_103',
      relatedJobTitle: 'Fulfillment Center Parcel Sorters & Loaders',
      subject: 'Verification review status inquiry',
      description: 'Uploaded Shop & Establishment License on 04 Dec. Requesting update on verification badge.',
      status: 'In Progress',
      priority: 'High',
      resolutionNote: 'Verification checklist review scheduled.',
      createdAt: '2026-12-26T11:30:00.000Z',
      updatedAt: '2026-12-27T10:00:00.000Z',
    },
  ];

  const verificationHistory: VerificationHistoryItem[] = [
    {
      id: 'vh_1',
      subjectType: 'worker',
      subjectId: 'usr_worker_1',
      subjectName: 'Ramesh Kumar (Demo Worker)',
      reviewedByName: 'System Seed (Demo)',
      decision: 'approved',
      checklist: ['Identity proof legible', 'Mobile OTP matched', 'Category skills aligned'],
      reason: 'All sample verification checks passed.',
      decidedAt: '2026-11-06T12:00:00.000Z',
    },
    {
      id: 'vh_2',
      subjectType: 'employer',
      subjectId: 'usr_employer_1',
      subjectName: 'Deccan Civil Works Pvt. Ltd. (Demo)',
      reviewedByName: 'System Seed (Demo)',
      decision: 'approved',
      checklist: ['GST document uploaded', 'Address consistent', 'Contact verified'],
      reason: 'Sample business verification completed.',
      decidedAt: '2026-10-21T14:30:00.000Z',
    },
  ];

  const auditLogs: AuditLogItem[] = [
    {
      id: 'aud_1',
      actorUserId: 'usr_employer_1',
      actorName: 'Vikram Deshmukh (Demo Employer)',
      action: 'PAYMENT_RECORDED',
      entityType: 'payment',
      entityId: 'pay_1',
      details: 'Recorded ₹1,000 payment (WB-RCPT-2026-001) for Ramesh Kumar (Demo Worker).',
      createdAt: '2026-12-26T18:45:00.000Z',
    },
    {
      id: 'aud_2',
      actorUserId: 'usr_employer_1',
      actorName: 'Vikram Deshmukh (Demo Employer)',
      action: 'WAGE_ADJUSTMENT',
      entityType: 'wage',
      entityId: 'wag_1',
      details: 'Added ₹150 curing bonus adjustment to Ramesh Kumar (Demo Worker).',
      createdAt: '2026-12-27T18:00:00.000Z',
    },
  ];

  const settings: SystemSettings = {
    platformName: 'WorkBridge',
    tagline: 'Find • Hire • Work Together',
    supportEmail: 'support@workbridge.in',
    supportPhone: '+91 80 4560 7890',
    officeAddress: 'MG Road Business Centre, Bengaluru, Karnataka 560001',
    requireJobApproval: true,
    otpDemoMode: true,
    emailAlertsEnabled: false,
    smsAlertsEnabled: false,
    whatsappIntegrationStatus: 'Not configured — requires approved API credentials',
    paymentGatewayStatus: 'Manual payment recording only — bank/UPI transfer gateway not connected',
    termsSummary: 'All workers and employers must provide accurate contact and work information. Wage payment records reflect employer-logged settlements.',
    privacySummary: 'Identity documents are restricted strictly to authorized verification personnel and account owners.',
  };

  return {
    roles: buildInitialRoles(),
    users,
    workerProfiles,
    employerProfiles,
    categories,
    jobs,
    applications,
    savedJobs: [{ workerUserId: 'usr_worker_1', jobId: 'job_103', savedAt: '2026-12-25T14:00:00.000Z' }],
    urgentRequests,
    bulkRequests,
    attendance,
    wages,
    payments,
    notifications,
    notificationTemplates,
    complaints,
    verificationHistory,
    auditLogs,
    contactMessages: [],
    settings,
    adminClaimed: false,
  };
}

let cachedState: DatabaseState | null = null;

function normalizeStore(state: DatabaseState): void {
  if (!Array.isArray(state.complaints)) state.complaints = [];
  for (const cmp of state.complaints) {
    if (!cmp.category) {
      cmp.category = cmp.subject.toLowerCase().includes('verif')
        ? 'Verification'
        : cmp.subject.toLowerCase().includes('wage') || cmp.subject.toLowerCase().includes('overtime')
          ? 'Wage / Payment'
          : 'General';
    }
    if (!Array.isArray(cmp.messages) || cmp.messages.length === 0) {
      cmp.messages = [
        {
          id: `msg_init_${cmp.id}`,
          complaintId: cmp.id,
          senderId: cmp.submittedByUserId,
          senderName: cmp.submittedByName,
          senderRole: cmp.submittedByRole,
          body: cmp.description,
          isInternal: false,
          attachments: cmp.attachments || [],
          createdAt: cmp.createdAt,
        },
      ];
      if (cmp.resolutionNote) {
        cmp.messages.push({
          id: `msg_res_${cmp.id}`,
          complaintId: cmp.id,
          senderId: cmp.assignedToUserId || 'system',
          senderName: cmp.assignedToName || 'WorkBridge Support',
          senderRole: 'support_manager',
          body: cmp.resolutionNote,
          isInternal: false,
          createdAt: cmp.updatedAt,
        });
        if (!cmp.firstResponseAt) cmp.firstResponseAt = cmp.updatedAt;
      }
    }
    if (!Array.isArray(cmp.escalationHistory)) cmp.escalationHistory = [];
    if (cmp.escalated) {
      if (!cmp.escalationSeverity) cmp.escalationSeverity = 'High';
      if (!cmp.escalationStatus || cmp.escalationStatus === 'none') {
        cmp.escalationStatus =
          cmp.status === 'Resolved' || cmp.status === 'Closed'
            ? 'resolved_by_super_admin'
            : 'pending_super_admin';
      }
      if (!cmp.escalatedAt) cmp.escalatedAt = cmp.updatedAt;
      if (!cmp.escalatedByName) cmp.escalatedByName = cmp.assignedToName || 'Support Manager';
      if (cmp.escalationHistory.length === 0) {
        cmp.escalationHistory.push({
          id: `esc_init_${cmp.id}`,
          action: 'escalated',
          actorUserId: cmp.escalatedByUserId || cmp.assignedToUserId || 'usr_demo_support_mgr',
          actorName: cmp.escalatedByName,
          actorRole: 'support_manager',
          severity: cmp.escalationSeverity,
          reason: cmp.escalationNote || 'Escalated to Super Admin for exception handling.',
          previousStatus: cmp.status,
          nextStatus: cmp.status,
          createdAt: cmp.escalatedAt,
        });
      }
    } else if (!cmp.escalationStatus) {
      cmp.escalationStatus = 'none';
    }
  }

  // Enforce strict Role Authority Matrix on loaded stores
  const adminRole = state.roles?.find((r) => r.slug === 'admin');
  if (adminRole) {
    delete adminRole.permissions.verifications;
    delete adminRole.permissions.complaints;
    if (adminRole.permissions.employers) {
      adminRole.permissions.employers = adminRole.permissions.employers.filter(
        (a) => a === 'view' || a === 'export',
      );
    }
    if (adminRole.permissions.jobs) {
      adminRole.permissions.jobs = adminRole.permissions.jobs.filter(
        (a) => a !== 'approve' && a !== 'reject',
      );
    }
    if (adminRole.permissions.workers) {
      adminRole.permissions.workers = adminRole.permissions.workers.filter(
        (a) => a !== 'approve' && a !== 'reject',
      );
    }
  }

  const vmRole = state.roles?.find((r) => r.slug === 'verification_manager');
  if (vmRole) {
    vmRole.permissions.jobs = ['view', 'approve', 'reject'];
    vmRole.permissions.employers = ['view', 'approve', 'reject'];
    vmRole.permissions.verifications = ['view', 'approve', 'reject'];
    delete vmRole.permissions.complaints;
  }

  const saRole = state.roles?.find((r) => r.slug === 'super_admin');
  if (saRole) {
    // Super Admin monitors support read-only via /admin/support-monitoring; never mutates support or verifies employers/jobs.
    saRole.permissions.complaints = ['view'];
    saRole.permissions.verifications = [];
    if (saRole.permissions.employers) {
      saRole.permissions.employers = saRole.permissions.employers.filter(
        (a) => a === 'view' || a === 'export',
      );
    }
    if (saRole.permissions.jobs) {
      saRole.permissions.jobs = saRole.permissions.jobs.filter(
        (a) => a !== 'approve' && a !== 'reject',
      );
    }
  }

  // Ensure requireJobApproval defaults to true so new employer jobs enter verification queue
  if (state.settings && typeof state.settings.requireJobApproval !== 'boolean') {
    state.settings.requireJobApproval = true;
  }
}

export function sanitizeComplaintForUser(cmp: ComplaintItem): ComplaintItem {
  return {
    ...cmp,
    messages: (cmp.messages || []).filter((m) => !m.isInternal),
  };
}

/**
 * Super Admin can actively reply, investigate, resolve, and close ONLY
 * high-severity issues or complaints specifically escalated to Super Admin.
 */
export function canSuperAdminHandleComplaint(cmp: ComplaintItem): boolean {
  return Boolean(
    cmp.escalated ||
      cmp.priority === 'High' ||
      cmp.escalationSeverity === 'High' ||
      cmp.escalationSeverity === 'Critical',
  );
}

export function getStore(): DatabaseState {
  if (cachedState) return cachedState;
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      cachedState = JSON.parse(raw) as DatabaseState;
      normalizeStore(cachedState);
      if (seedDemoData(cachedState)) {
        saveStore();
      }
      return cachedState;
    }
  } catch (err) {
    console.error('Failed to read store file, initializing clean seed state:', err);
  }
  cachedState = buildSeedState();
  normalizeStore(cachedState);
  seedDemoData(cachedState);
  saveStore();
  return cachedState;
}

export function saveStore(): void {
  if (!cachedState) return;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpFile = `${DATA_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(cachedState, null, 2), 'utf8');
    fs.renameSync(tmpFile, DATA_FILE);
  } catch (err) {
    console.error('Failed to persist store file:', err);
  }
}

function sanitizeAuditDetails(text: string): string {
  return String(text || '')
    .replace(/(password|passwd|pwd|token|secret|apikey|api_key)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]')
    .slice(0, 600);
}

const ENTITY_TO_MODULE: Record<string, string> = {
  user: 'Accounts & Auth',
  worker: 'Workers',
  employer: 'Employers',
  job: 'Jobs & Verification',
  application: 'Applications',
  complaint: 'Support & Complaints',
  attendance: 'Attendance',
  wage: 'Wages',
  payment: 'Payments',
  category: 'Categories',
  notification: 'Notifications',
  role: 'Roles & Permissions',
  settings: 'System Settings',
};

export function addAuditLog(
  actor: { id?: string; fullName: string; role?: RoleSlug },
  action: string,
  entityType: string,
  details: string,
  entityId?: string,
  status: 'success' | 'denied' | 'failed' = 'success',
): void {
  const store = getStore();
  let actorRole: RoleSlug | undefined = actor.role;
  if (!actorRole && actor.id) {
    actorRole = store.users.find((u) => u.id === actor.id)?.role;
  }
  store.auditLogs.unshift({
    id: makeId('aud'),
    actorUserId: actor.id,
    actorName: actor.fullName,
    actorRole,
    action,
    entityType,
    module: ENTITY_TO_MODULE[entityType] || entityType,
    entityId,
    details: sanitizeAuditDetails(details),
    status,
    createdAt: new Date().toISOString(),
  });
  if (store.auditLogs.length > 500) {
    store.auditLogs = store.auditLogs.slice(0, 500);
  }
}

export function getRolePermissions(roleSlug: RoleSlug): PermissionMap {
  const store = getStore();
  const role = store.roles.find((r) => r.slug === roleSlug);
  return role ? role.permissions : {};
}

export function hasPermission(
  roleSlug: RoleSlug,
  moduleKey: ModuleKey,
  action: ActionKey,
): boolean {
  // Hard Role Authority Matrix guards (cannot be bypassed by role matrix toggles)
  if (moduleKey === 'complaints') {
    if (roleSlug === 'support_manager') {
      return action !== 'delete';
    }
    if (roleSlug === 'super_admin') {
      // Read-only monitoring is served exclusively via /api/admin/support-monitoring
      return false;
    }
    return false;
  }
  if (moduleKey === 'verifications') {
    return roleSlug === 'verification_manager' && ['view', 'approve', 'reject'].includes(action);
  }
  if (moduleKey === 'employers' && (action === 'approve' || action === 'reject' || action === 'edit')) {
    return roleSlug === 'verification_manager' && (action === 'approve' || action === 'reject');
  }
  if (moduleKey === 'jobs' && (action === 'approve' || action === 'reject')) {
    return roleSlug === 'verification_manager';
  }
  if (roleSlug === 'super_admin') return true;
  const perms = getRolePermissions(roleSlug);
  const actions = perms[moduleKey] || [];
  return actions.includes(action);
}

export function getAvailableRoles(user: StoredUser): RoleSlug[] {
  const roles: RoleSlug[] = [user.role];
  if (user.role === 'super_admin') {
    roles.push('worker', 'employer');
  } else if (user.role === 'admin' && Array.isArray(user.allowedPortalRoles)) {
    for (const r of user.allowedPortalRoles) {
      if (!roles.includes(r)) roles.push(r);
    }
  }
  return roles;
}

export function ensureWorkerProfile(user: StoredUser): WorkerProfile {
  const store = getStore();
  let wp = store.workerProfiles.find((p) => p.userId === user.id);
  if (!wp) {
    const defaultCat = store.categories[0]?.id || 'cat_construction';
    wp = {
      userId: user.id,
      workerCode: `WB-WRK-${Math.floor(1100 + Math.random() * 8800)}`,
      dateOfBirth: '',
      gender: '',
      address: '',
      city: 'Bengaluru',
      state: 'Karnataka',
      pinCode: '',
      preferredLocations: ['Bengaluru'],
      primaryCategoryId: defaultCat,
      categoryIds: [defaultCat],
      skills: [],
      experienceYears: 0,
      expectedDailyWage: 700,
      availabilityStatus: 'available',
      verificationStatus: 'approved',
      documents: [],
      notificationPreferences: {
        jobAlerts: true,
        urgentAlerts: true,
        applicationUpdates: true,
        wageUpdates: true,
        smsEnabled: false,
      },
    };
    store.workerProfiles.push(wp);
  }
  return wp;
}

export function ensureEmployerProfile(user: StoredUser): EmployerProfile {
  const store = getStore();
  let ep = store.employerProfiles.find((p) => p.userId === user.id);
  if (!ep) {
    ep = {
      userId: user.id,
      employerCode: `WB-EMP-${Math.floor(2100 + Math.random() * 7800)}`,
      businessName: `${user.fullName} (Workspace)`,
      businessCategory: 'Workforce Management',
      description: 'Employer profile linked to authorized WorkBridge administrator account.',
      address: '',
      city: 'Bengaluru',
      state: 'Karnataka',
      pinCode: '',
      verificationStatus: 'approved',
      documents: [],
    };
    store.employerProfiles.push(ep);
  }
  return ep;
}

export function recordLoginActivity(user: StoredUser, portal: string, note: string): void {
  const now = new Date().toISOString();
  user.lastLoginAt = now;
  const history = Array.isArray(user.loginHistory) ? user.loginHistory : [];
  history.unshift({ at: now, portal, note });
  user.loginHistory = history.slice(0, 15);
}

export function bumpTokenVersion(user: StoredUser): number {
  const next = (typeof user.tokenVersion === 'number' ? user.tokenVersion : 1) + 1;
  user.tokenVersion = next;
  return next;
}

export function toPublicUser(user: StoredUser, activeRole?: RoleSlug): PublicUser {
  const store = getStore();
  const availableRoles = getAvailableRoles(user);
  const resolvedActive =
    activeRole && availableRoles.includes(activeRole) ? activeRole : user.role;
  const base: PublicUser = {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    mobile: user.mobile,
    role: user.role,
    activeRole: resolvedActive,
    availableRoles,
    accountStatus: user.accountStatus,
    emailVerified: user.emailVerified,
    mobileVerified: user.mobileVerified,
    createdAt: user.createdAt,
    isDemo: user.isDemo,
    preferredLanguage: user.preferredLanguage || 'en',
    lastLoginAt: user.lastLoginAt,
    loginHistory: user.loginHistory || [],
    allowedPortalRoles:
      user.role === 'super_admin' ? ['worker', 'employer'] : user.allowedPortalRoles || [],
    permissions:
      resolvedActive === 'worker' || resolvedActive === 'employer'
        ? {}
        : getRolePermissions(user.role),
  };
  if (resolvedActive === 'worker' || user.role === 'worker') {
    const wp = store.workerProfiles.find((p) => p.userId === user.id);
    if (wp) {
      base.workerCode = wp.workerCode;
      base.verificationStatus = wp.verificationStatus;
    }
  }
  if (resolvedActive === 'employer' || user.role === 'employer') {
    const ep = store.employerProfiles.find((p) => p.userId === user.id);
    if (ep) {
      base.employerCode = ep.employerCode;
      base.businessName = ep.businessName;
      base.verificationStatus = ep.verificationStatus;
    }
  }
  return base;
}

export function recalculateWorkerWage(
  jobId: string,
  workerUserId: string,
): WageRecord | null {
  const store = getStore();
  const job = store.jobs.find((j) => j.id === jobId);
  const worker = store.users.find((u) => u.id === workerUserId);
  if (!job || !worker) return null;

  const approvedRecords = store.attendance.filter(
    (a) =>
      a.jobId === jobId &&
      a.workerUserId === workerUserId &&
      (a.status === 'approved' || a.status === 'present' || a.status === 'half_day'),
  );
  const approvedDays = approvedRecords.reduce((sum, rec) => {
    if (rec.status === 'half_day') return sum + 0.5;
    return sum + 1;
  }, 0);

  let wage = store.wages.find(
    (w) => w.jobId === jobId && w.workerUserId === workerUserId,
  );
  if (!wage) {
    wage = {
      id: makeId('wag'),
      jobId,
      jobTitle: job.title,
      workerUserId,
      workerName: worker.fullName,
      employerUserId: job.employerUserId,
      employerName: job.employerName,
      dailyWage: job.dailyWage,
      approvedDays,
      adjustmentAmount: 0,
      adjustmentReason: '',
      grossPayable: 0,
      paidAmount: 0,
      pendingAmount: 0,
      workCompleted: false,
      updatedAt: new Date().toISOString(),
    };
    store.wages.push(wage);
  }
  wage.dailyWage = job.dailyWage;
  wage.approvedDays = approvedDays;
  wage.grossPayable = Math.max(
    0,
    Math.round(wage.dailyWage * wage.approvedDays + wage.adjustmentAmount),
  );
  wage.pendingAmount = Math.max(0, wage.grossPayable - wage.paidAmount);
  wage.updatedAt = new Date().toISOString();
  return wage;
}

export function computeWorkerProfileCompletion(wp: WorkerProfile): number {
  let score = 0;
  if (wp.dateOfBirth) score += 10;
  if (wp.gender) score += 5;
  if (wp.address && wp.city && wp.state && wp.pinCode) score += 15;
  if (wp.preferredLocations.length > 0) score += 10;
  if (wp.primaryCategoryId) score += 15;
  if (wp.skills.length > 0) score += 15;
  if (wp.experienceYears >= 0) score += 10;
  if (wp.expectedDailyWage > 0) score += 10;
  if (wp.documents.length > 0) score += 10;
  return Math.min(100, score);
}

export function enrichJob(job: JobPosting): JobPosting {
  const store = getStore();
  const applicantsCount = store.applications.filter((a) => a.jobId === job.id).length;
  const confirmedCount = store.applications.filter(
    (a) => a.jobId === job.id && (a.status === 'Selected' || a.status === 'Completed'),
  ).length;
  return {
    ...job,
    applicantsCount,
    confirmedCount,
  };
}

export function syncBulkCounts(jobId: string): void {
  const store = getStore();
  const bulk = store.bulkRequests.find((b) => b.jobId === jobId);
  if (!bulk) return;
  const jobApps = store.applications.filter((a) => a.jobId === jobId);
  const selected = jobApps.filter(
    (a) => a.status === 'Selected' || a.status === 'Completed',
  ).length;
  bulk.applicationsReceived = Math.max(bulk.applicationsReceived, jobApps.length);
  bulk.workersSelected = Math.max(bulk.workersSelected, selected);
  bulk.workersConfirmed = Math.max(bulk.workersConfirmed, selected);
  bulk.remainingVacancies = Math.max(0, bulk.workersRequired - bulk.workersConfirmed);
  if (bulk.remainingVacancies === 0 && bulk.status === 'open') {
    bulk.status = 'filled';
  }
}

export function isSuperAdminReady(): {
  hasEnvPassword: boolean;
  adminClaimed: boolean;
  superAdminExists: boolean;
} {
  const store = getStore();
  const hasEnvPassword = Boolean(
    process.env.WORKBRIDGE_SUPER_ADMIN_PASSWORD &&
      process.env.WORKBRIDGE_SUPER_ADMIN_PASSWORD.trim().length > 0,
  );
  const superAdminExists = store.users.some((u) => u.role === 'super_admin');
  return {
    hasEnvPassword,
    adminClaimed: store.adminClaimed,
    superAdminExists,
  };
}

export function isAdminRole(role: RoleSlug): boolean {
  return (
    role === 'super_admin' ||
    role === 'admin' ||
    role === 'verification_manager' ||
    role === 'support_manager'
  );
}
