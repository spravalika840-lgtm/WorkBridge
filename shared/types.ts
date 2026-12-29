export type RoleSlug =
  | 'super_admin'
  | 'admin'
  | 'verification_manager'
  | 'support_manager'
  | 'employer'
  | 'worker';

export type AdminRoleSlug =
  | 'super_admin'
  | 'admin'
  | 'verification_manager'
  | 'support_manager';

export type LanguageCode = 'en' | 'kn' | 'hi' | 'te';

export type ModuleKey =
  | 'dashboard'
  | 'workers'
  | 'employers'
  | 'verifications'
  | 'categories'
  | 'jobs'
  | 'applications'
  | 'recruitment'
  | 'attendance_wages'
  | 'complaints'
  | 'notifications'
  | 'reports'
  | 'roles'
  | 'settings';

export type ActionKey =
  | 'view'
  | 'create'
  | 'edit'
  | 'delete'
  | 'approve'
  | 'reject'
  | 'export';

export type PermissionMap = Partial<Record<ModuleKey, ActionKey[]>>;

export type AccountStatus =
  | 'active'
  | 'inactive'
  | 'suspended'
  | 'blocked'
  | 'pending_verification';
export type VerificationStatus = 'pending' | 'approved' | 'rejected';
export type AvailabilityStatus = 'available' | 'busy' | 'unavailable';
export type PaymentFrequency = 'Daily' | 'Weekly' | 'Bi-weekly' | 'Upon Completion';
export type JobType = 'Daily Wage' | 'Contract' | 'Shift-Based' | 'Bulk Project';
export type JobStatus = 'draft' | 'active' | 'paused' | 'closed' | 'removed';

export type ApplicationStatus =
  | 'Applied'
  | 'Under Review'
  | 'Shortlisted'
  | 'Selected'
  | 'Rejected'
  | 'Cancelled'
  | 'Completed';

export type ComplaintStatus =
  | 'Open'
  | 'Assigned'
  | 'In Progress'
  | 'Resolved'
  | 'Closed';

export interface RoleDefinition {
  id: string;
  slug: RoleSlug;
  name: string;
  description: string;
  isAdminRole: boolean;
  permissions: PermissionMap;
}

export interface LoginActivityEntry {
  at: string;
  portal: string;
  note: string;
}

export interface UserRecord {
  id: string;
  fullName: string;
  email: string;
  mobile: string;
  role: RoleSlug;
  accountStatus: AccountStatus;
  emailVerified: boolean;
  mobileVerified: boolean;
  createdAt: string;
  isDemo?: boolean;
  tokenVersion?: number;
  preferredLanguage?: LanguageCode;
  lastLoginAt?: string;
  loginHistory?: LoginActivityEntry[];
  allowedPortalRoles?: Array<'worker' | 'employer'>;
}

export interface PublicUser extends UserRecord {
  permissions: PermissionMap;
  activeRole: RoleSlug;
  availableRoles: RoleSlug[];
  workerCode?: string;
  employerCode?: string;
  businessName?: string;
  verificationStatus?: VerificationStatus;
}

export interface DocumentItem {
  id: string;
  docType: string;
  docNumberMasked: string;
  fileName: string;
  uploadedAt: string;
  verificationStatus: VerificationStatus;
}

export interface WorkerProfile {
  userId: string;
  workerCode: string;
  photoUrl?: string;
  dateOfBirth: string;
  gender: string;
  address: string;
  city: string;
  state: string;
  pinCode: string;
  gpsLabel?: string;
  preferredLocations: string[];
  primaryCategoryId: string;
  categoryIds: string[];
  skills: string[];
  experienceYears: number;
  expectedDailyWage: number;
  availabilityStatus: AvailabilityStatus;
  verificationStatus: VerificationStatus;
  rejectionReason?: string;
  documents: DocumentItem[];
  notificationPreferences: {
    jobAlerts: boolean;
    urgentAlerts: boolean;
    applicationUpdates: boolean;
    wageUpdates: boolean;
    smsEnabled: boolean;
  };
}

export interface EmployerProfile {
  userId: string;
  employerCode: string;
  businessName: string;
  logoUrl?: string;
  businessCategory: string;
  description: string;
  address: string;
  city: string;
  state: string;
  pinCode: string;
  gpsLabel?: string;
  verificationStatus: VerificationStatus;
  rejectionReason?: string;
  documents: DocumentItem[];
}

export interface JobCategory {
  id: string;
  name: string;
  slug: string;
  description: string;
  iconName: string;
  isActive: boolean;
  jobCount?: number;
}

export interface JobPosting {
  id: string;
  employerUserId: string;
  employerName: string;
  employerVerified: boolean;
  categoryId: string;
  categoryName: string;
  title: string;
  description: string;
  vacancies: number;
  dailyWage: number;
  paymentFrequency: PaymentFrequency;
  locationLabel: string;
  city: string;
  state: string;
  distanceKm: number;
  gpsCoords?: string;
  startDate: string;
  endDate: string;
  workingHours: string;
  requiredSkills: string[];
  experienceRequired: string;
  foodProvided: boolean;
  accommodationProvided: boolean;
  instructions: string;
  applicationDeadline: string;
  jobType: JobType;
  isUrgent: boolean;
  isBulk: boolean;
  urgencyLevel?: 'High' | 'Critical';
  status: JobStatus;
  postedAt: string;
  applicantsCount?: number;
  confirmedCount?: number;
  isDemoData?: boolean;
}

export interface JobApplication {
  id: string;
  jobId: string;
  workerUserId: string;
  note: string;
  status: ApplicationStatus;
  appliedAt: string;
  updatedAt: string;
  job?: JobPosting;
  worker?: {
    userId: string;
    fullName: string;
    workerCode: string;
    mobile: string;
    city: string;
    state: string;
    skills: string[];
    experienceYears: number;
    expectedDailyWage: number;
    availabilityStatus: AvailabilityStatus;
    verificationStatus: VerificationStatus;
  };
}

export interface UrgentRecruitmentRequest {
  id: string;
  jobId: string;
  employerUserId: string;
  jobTitle: string;
  employerName: string;
  city: string;
  dailyWage: number;
  workersRequired: number;
  workersNotified: number;
  applicationsReceived: number;
  workersConfirmed: number;
  joiningDate: string;
  workingHours: string;
  urgencyLevel: 'High' | 'Critical';
  requiredSkills: string[];
  status: 'open' | 'filled' | 'closed';
  createdAt: string;
  isDemoData?: boolean;
}

export interface BulkRecruitmentRequest {
  id: string;
  jobId: string;
  employerUserId: string;
  jobTitle: string;
  employerName: string;
  city: string;
  dailyWage: number;
  workersRequired: number;
  workersNotified: number;
  applicationsReceived: number;
  workersSelected: number;
  workersConfirmed: number;
  remainingVacancies: number;
  status: 'open' | 'filled' | 'closed';
  createdAt: string;
  isDemoData?: boolean;
}

export interface AttendanceRecord {
  id: string;
  jobId: string;
  jobTitle: string;
  workerUserId: string;
  workerName: string;
  employerUserId: string;
  employerName: string;
  workDate: string;
  checkIn: string;
  checkOut: string;
  hoursWorked: number;
  status: 'present' | 'half_day' | 'absent' | 'approved';
  notes: string;
  updatedAt: string;
}

export interface WageRecord {
  id: string;
  jobId: string;
  jobTitle: string;
  workerUserId: string;
  workerName: string;
  employerUserId: string;
  employerName: string;
  dailyWage: number;
  approvedDays: number;
  adjustmentAmount: number;
  adjustmentReason: string;
  grossPayable: number;
  paidAmount: number;
  pendingAmount: number;
  workCompleted: boolean;
  updatedAt: string;
}

export interface PaymentRecord {
  id: string;
  wageRecordId: string;
  jobTitle: string;
  workerUserId: string;
  workerName: string;
  employerUserId: string;
  employerName: string;
  receiptNo: string;
  amount: number;
  paymentMethod: 'Cash' | 'Bank Transfer (Recorded)' | 'UPI (Recorded)';
  referenceNote: string;
  recordedAt: string;
  recordedByName: string;
}

export interface NotificationItem {
  id: string;
  userId: string;
  title: string;
  message: string;
  category: string;
  channel: 'in_app' | 'email' | 'sms' | 'push' | 'whatsapp';
  isRead: boolean;
  createdAt: string;
}

export interface NotificationTemplate {
  id: string;
  code: string;
  title: string;
  channel: 'in_app' | 'email' | 'sms' | 'push' | 'whatsapp';
  bodyTemplate: string;
}

export interface ComplaintItem {
  id: string;
  ticketNo: string;
  submittedByUserId: string;
  submittedByName: string;
  submittedByRole: 'worker' | 'employer';
  relatedJobId?: string;
  relatedJobTitle?: string;
  subject: string;
  description: string;
  status: ComplaintStatus;
  priority: 'Low' | 'Medium' | 'High';
  assignedToUserId?: string;
  assignedToName?: string;
  resolutionNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VerificationHistoryItem {
  id: string;
  subjectType: 'worker' | 'employer';
  subjectId: string;
  subjectName: string;
  reviewedByName: string;
  decision: 'approved' | 'rejected';
  checklist: string[];
  reason: string;
  decidedAt: string;
}

export interface AuditLogItem {
  id: string;
  actorUserId?: string;
  actorName: string;
  action: string;
  entityType: string;
  entityId?: string;
  details: string;
  createdAt: string;
}

export interface SystemSettings {
  platformName: string;
  tagline: string;
  supportEmail: string;
  supportPhone: string;
  officeAddress: string;
  requireJobApproval: boolean;
  otpDemoMode: boolean;
  emailAlertsEnabled: boolean;
  smsAlertsEnabled: boolean;
  whatsappIntegrationStatus: string;
  paymentGatewayStatus: string;
  termsSummary: string;
  privacySummary: string;
}

export interface ContactMessage {
  id: string;
  fullName: string;
  email: string;
  mobile: string;
  roleType: string;
  message: string;
  createdAt: string;
}
