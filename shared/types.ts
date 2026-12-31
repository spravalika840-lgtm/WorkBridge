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

export type LanguageCode = 'en' | 'kn' | 'hi' | 'te' | 'ta' | 'ml';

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
  | 'pending_verification'
  | 'rejected';
export type VerificationStatus = 'pending' | 'approved' | 'rejected' | 'revoked';
export type AvailabilityStatus = 'available' | 'busy' | 'unavailable';
export type PaymentFrequency = 'Daily' | 'Weekly' | 'Bi-weekly' | 'Upon Completion';
export type JobType = 'Daily Wage' | 'Contract' | 'Shift-Based' | 'Bulk Project';
export type JobStatus =
  | 'draft'
  | 'pending_verification'
  | 'under_review'
  | 'changes_required'
  | 'rejected'
  | 'active'
  | 'paused'
  | 'closed'
  | 'removed';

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
  | 'New'
  | 'Pending'
  | 'Assigned'
  | 'In Progress'
  | 'Awaiting User'
  | 'Resolved'
  | 'Closed';

export type ComplaintCategory =
  | 'Job Issue'
  | 'Wage / Payment'
  | 'Attendance'
  | 'Verification'
  | 'Account Access'
  | 'Safety / Conduct'
  | 'Technical'
  | 'General';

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
  contactInfo?: string;
  documents?: DocumentItem[];
  verificationNotes?: string;
  rejectionReason?: string;
  verifiedByUserId?: string;
  verifiedByName?: string;
  verifiedAt?: string;
  submittedForVerificationAt?: string;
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

export interface SupportAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl?: string;
  uploadedAt: string;
}

export interface SupportMessage {
  id: string;
  complaintId: string;
  senderId: string;
  senderName: string;
  senderRole: RoleSlug;
  body: string;
  isInternal: boolean;
  isInfoRequest?: boolean;
  attachments?: SupportAttachment[];
  createdAt: string;
}

export type EscalationSeverity = 'High' | 'Critical';
export type EscalationState =
  | 'none'
  | 'pending_super_admin'
  | 'under_investigation'
  | 'resolved_by_super_admin';

export interface EscalationAuditEntry {
  id: string;
  action: 'escalated' | 'reply' | 'status_changed' | 'resolved' | 'closed' | 'investigation_started';
  actorUserId: string;
  actorName: string;
  actorRole: RoleSlug;
  severity?: EscalationSeverity;
  reason?: string;
  note?: string;
  previousStatus?: string;
  nextStatus?: string;
  createdAt: string;
}

export interface ComplaintItem {
  id: string;
  ticketNo: string;
  submittedByUserId: string;
  submittedByName: string;
  submittedByRole: 'worker' | 'employer';
  category?: ComplaintCategory;
  relatedJobId?: string;
  relatedJobTitle?: string;
  subject: string;
  description: string;
  status: ComplaintStatus;
  priority: 'Low' | 'Medium' | 'High';
  assignedToUserId?: string;
  assignedToName?: string;
  resolutionNote?: string;
  escalated?: boolean;
  escalationNote?: string;
  escalationSeverity?: EscalationSeverity;
  escalationStatus?: EscalationState;
  escalatedByUserId?: string;
  escalatedByName?: string;
  escalatedAt?: string;
  handledByUserId?: string;
  handledByName?: string;
  handledByRole?: RoleSlug;
  escalationHistory?: EscalationAuditEntry[];
  attachments?: SupportAttachment[];
  messages?: SupportMessage[];
  firstResponseAt?: string;
  resolvedAt?: string;
  closedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VerificationHistoryItem {
  id: string;
  subjectType: 'worker' | 'employer' | 'job';
  subjectId: string;
  subjectName: string;
  reviewedByName: string;
  decision: 'approved' | 'rejected' | 'changes_required' | 'under_review' | 'revoked' | 'restored';
  checklist: string[];
  reason: string;
  decidedAt: string;
}

export interface AuditLogItem {
  id: string;
  actorUserId?: string;
  actorName: string;
  actorRole?: RoleSlug;
  action: string;
  entityType: string;
  module?: string;
  entityId?: string;
  details: string;
  status?: 'success' | 'denied' | 'failed';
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

export interface TranslatedJobFields {
  title: string;
  description: string;
  categoryName: string;
  employerName: string;
  locationLabel: string;
  city: string;
  state?: string;
  requiredSkills: string[];
  jobType: string;
  paymentFrequency: string;
  experienceRequired?: string;
  workingHours?: string;
  instructions?: string;
}

export interface DemoAccountInfo {
  id: string;
  fullName: string;
  email: string;
  role: RoleSlug;
  roleLabel: string;
  loginPath: string;
  dashboardPath: string;
  demoPassword?: string;
  summary: string;
}

