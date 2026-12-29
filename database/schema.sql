-- WorkBridge Daily Wage Job Portal & Workforce Management System
-- Normalized Relational Database Schema (MySQL 8.0+ Reference Architecture)
-- Tables: 28 normalized tables covering RBAC, Workers, Employers, Jobs,
-- Recruitment (Urgent & Bulk), Attendance, Wages, Payments, Complaints,
-- Verifications, Notifications, Audit Logs, and System Settings.
--
-- Note: In this preview environment without hosted Cloud SQL enabled,
-- the Express server persists live application data to a local server-side
-- store mirroring these exact entities and constraints.

CREATE TABLE roles (
  id VARCHAR(36) PRIMARY KEY,
  slug VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  is_admin_role BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE permissions (
  id VARCHAR(36) PRIMARY KEY,
  module_key VARCHAR(64) NOT NULL,
  action_key ENUM('view','create','edit','delete','approve','reject','export') NOT NULL,
  UNIQUE KEY uq_module_action (module_key, action_key)
);

CREATE TABLE role_permissions (
  role_id VARCHAR(36) NOT NULL,
  permission_id VARCHAR(36) NOT NULL,
  PRIMARY KEY (role_id, permission_id),
  FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
  FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
);

CREATE TABLE users (
  id VARCHAR(36) PRIMARY KEY,
  full_name VARCHAR(150) NOT NULL,
  email VARCHAR(191) NOT NULL UNIQUE,
  mobile VARCHAR(20) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  account_status ENUM('active','inactive','blocked','pending_verification') NOT NULL DEFAULT 'active',
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  mobile_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE user_roles (
  user_id VARCHAR(36) NOT NULL,
  role_id VARCHAR(36) NOT NULL,
  PRIMARY KEY (user_id, role_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE
);

CREATE TABLE job_categories (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE,
  slug VARCHAR(120) NOT NULL UNIQUE,
  description VARCHAR(255),
  icon_name VARCHAR(64) NOT NULL DEFAULT 'Briefcase',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE worker_profiles (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL UNIQUE,
  worker_code VARCHAR(32) NOT NULL UNIQUE,
  photo_url VARCHAR(500),
  date_of_birth DATE,
  gender VARCHAR(32),
  address VARCHAR(255),
  city VARCHAR(100) NOT NULL,
  state VARCHAR(100) NOT NULL,
  pin_code VARCHAR(12),
  gps_lat DECIMAL(10,7),
  gps_lng DECIMAL(10,7),
  preferred_locations JSON,
  primary_category_id VARCHAR(36),
  experience_years DECIMAL(4,1) DEFAULT 0,
  expected_daily_wage INT NOT NULL DEFAULT 600,
  availability_status ENUM('available','busy','unavailable') NOT NULL DEFAULT 'available',
  verification_status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  rejection_reason VARCHAR(500),
  profile_completion INT NOT NULL DEFAULT 30,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (primary_category_id) REFERENCES job_categories(id)
);

CREATE TABLE worker_skills (
  id VARCHAR(36) PRIMARY KEY,
  worker_id VARCHAR(36) NOT NULL,
  skill_name VARCHAR(100) NOT NULL,
  INDEX idx_worker_skill (skill_name),
  FOREIGN KEY (worker_id) REFERENCES worker_profiles(id) ON DELETE CASCADE
);

CREATE TABLE worker_documents (
  id VARCHAR(36) PRIMARY KEY,
  worker_id VARCHAR(36) NOT NULL,
  doc_type VARCHAR(64) NOT NULL,
  doc_number_masked VARCHAR(64) NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  storage_path VARCHAR(500) NOT NULL,
  verification_status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (worker_id) REFERENCES worker_profiles(id) ON DELETE CASCADE
);

CREATE TABLE employer_profiles (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL UNIQUE,
  employer_code VARCHAR(32) NOT NULL UNIQUE,
  business_name VARCHAR(180) NOT NULL,
  logo_url VARCHAR(500),
  business_category VARCHAR(100) NOT NULL,
  description TEXT,
  address VARCHAR(255),
  city VARCHAR(100) NOT NULL,
  state VARCHAR(100) NOT NULL,
  pin_code VARCHAR(12),
  gps_lat DECIMAL(10,7),
  gps_lng DECIMAL(10,7),
  verification_status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  rejection_reason VARCHAR(500),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE employer_documents (
  id VARCHAR(36) PRIMARY KEY,
  employer_id VARCHAR(36) NOT NULL,
  doc_type VARCHAR(64) NOT NULL,
  doc_number_masked VARCHAR(64) NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  storage_path VARCHAR(500) NOT NULL,
  verification_status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (employer_id) REFERENCES employer_profiles(id) ON DELETE CASCADE
);

CREATE TABLE jobs (
  id VARCHAR(36) PRIMARY KEY,
  employer_id VARCHAR(36) NOT NULL,
  category_id VARCHAR(36) NOT NULL,
  title VARCHAR(180) NOT NULL,
  description TEXT NOT NULL,
  vacancies INT NOT NULL,
  daily_wage INT NOT NULL,
  payment_frequency ENUM('Daily','Weekly','Bi-weekly','Upon Completion') NOT NULL DEFAULT 'Daily',
  location_label VARCHAR(200) NOT NULL,
  city VARCHAR(100) NOT NULL,
  state VARCHAR(100) NOT NULL,
  gps_lat DECIMAL(10,7),
  gps_lng DECIMAL(10,7),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  working_hours VARCHAR(64) NOT NULL,
  experience_required VARCHAR(64) NOT NULL,
  food_provided BOOLEAN NOT NULL DEFAULT FALSE,
  accommodation_provided BOOLEAN NOT NULL DEFAULT FALSE,
  instructions TEXT,
  application_deadline DATE NOT NULL,
  job_type ENUM('Daily Wage','Contract','Shift-Based','Bulk Project') NOT NULL DEFAULT 'Daily Wage',
  is_urgent BOOLEAN NOT NULL DEFAULT FALSE,
  is_bulk BOOLEAN NOT NULL DEFAULT FALSE,
  status ENUM('draft','active','paused','closed','removed') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (employer_id) REFERENCES employer_profiles(id),
  FOREIGN KEY (category_id) REFERENCES job_categories(id),
  INDEX idx_jobs_search (city, category_id, status, is_urgent)
);

CREATE TABLE job_skills (
  id VARCHAR(36) PRIMARY KEY,
  job_id VARCHAR(36) NOT NULL,
  skill_name VARCHAR(100) NOT NULL,
  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
);

CREATE TABLE job_applications (
  id VARCHAR(36) PRIMARY KEY,
  job_id VARCHAR(36) NOT NULL,
  worker_id VARCHAR(36) NOT NULL,
  note TEXT,
  status ENUM('Applied','Under Review','Shortlisted','Selected','Rejected','Cancelled','Completed') NOT NULL DEFAULT 'Applied',
  applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_job_worker (job_id, worker_id),
  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
  FOREIGN KEY (worker_id) REFERENCES worker_profiles(id) ON DELETE CASCADE
);

CREATE TABLE saved_jobs (
  worker_id VARCHAR(36) NOT NULL,
  job_id VARCHAR(36) NOT NULL,
  saved_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (worker_id, job_id),
  FOREIGN KEY (worker_id) REFERENCES worker_profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
);

CREATE TABLE urgent_recruitment (
  id VARCHAR(36) PRIMARY KEY,
  job_id VARCHAR(36) NOT NULL,
  employer_id VARCHAR(36) NOT NULL,
  workers_required INT NOT NULL,
  workers_notified INT NOT NULL DEFAULT 0,
  joining_date DATE NOT NULL,
  urgency_level ENUM('High','Critical') NOT NULL DEFAULT 'High',
  status ENUM('open','filled','closed') NOT NULL DEFAULT 'open',
  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
  FOREIGN KEY (employer_id) REFERENCES employer_profiles(id)
);

CREATE TABLE bulk_recruitment (
  id VARCHAR(36) PRIMARY KEY,
  job_id VARCHAR(36) NOT NULL,
  employer_id VARCHAR(36) NOT NULL,
  workers_required INT NOT NULL,
  workers_notified INT NOT NULL DEFAULT 0,
  applications_received INT NOT NULL DEFAULT 0,
  workers_selected INT NOT NULL DEFAULT 0,
  workers_confirmed INT NOT NULL DEFAULT 0,
  status ENUM('open','filled','closed') NOT NULL DEFAULT 'open',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
  FOREIGN KEY (employer_id) REFERENCES employer_profiles(id)
);

CREATE TABLE recruitment_workers (
  id VARCHAR(36) PRIMARY KEY,
  recruitment_type ENUM('urgent','bulk') NOT NULL,
  recruitment_id VARCHAR(36) NOT NULL,
  worker_id VARCHAR(36) NOT NULL,
  status ENUM('notified','applied','selected','confirmed','declined') NOT NULL DEFAULT 'notified',
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (worker_id) REFERENCES worker_profiles(id)
);

CREATE TABLE attendance_records (
  id VARCHAR(36) PRIMARY KEY,
  job_id VARCHAR(36) NOT NULL,
  worker_id VARCHAR(36) NOT NULL,
  employer_id VARCHAR(36) NOT NULL,
  work_date DATE NOT NULL,
  check_in TIME,
  check_out TIME,
  hours_worked DECIMAL(5,2) NOT NULL DEFAULT 0,
  status ENUM('present','half_day','absent','approved') NOT NULL DEFAULT 'present',
  notes VARCHAR(255),
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_att_day (job_id, worker_id, work_date),
  FOREIGN KEY (job_id) REFERENCES jobs(id),
  FOREIGN KEY (worker_id) REFERENCES worker_profiles(id),
  FOREIGN KEY (employer_id) REFERENCES employer_profiles(id)
);

CREATE TABLE wage_records (
  id VARCHAR(36) PRIMARY KEY,
  job_id VARCHAR(36) NOT NULL,
  worker_id VARCHAR(36) NOT NULL,
  employer_id VARCHAR(36) NOT NULL,
  daily_wage INT NOT NULL,
  approved_days DECIMAL(5,2) NOT NULL DEFAULT 0,
  adjustment_amount INT NOT NULL DEFAULT 0,
  adjustment_reason VARCHAR(255),
  gross_payable INT NOT NULL DEFAULT 0,
  paid_amount INT NOT NULL DEFAULT 0,
  pending_amount INT NOT NULL DEFAULT 0,
  work_completed BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (job_id) REFERENCES jobs(id),
  FOREIGN KEY (worker_id) REFERENCES worker_profiles(id),
  FOREIGN KEY (employer_id) REFERENCES employer_profiles(id)
);

CREATE TABLE payment_records (
  id VARCHAR(36) PRIMARY KEY,
  wage_record_id VARCHAR(36) NOT NULL,
  worker_id VARCHAR(36) NOT NULL,
  employer_id VARCHAR(36) NOT NULL,
  receipt_no VARCHAR(48) NOT NULL UNIQUE,
  amount INT NOT NULL,
  payment_method ENUM('Cash','Bank Transfer (Recorded)','UPI (Recorded)') NOT NULL,
  reference_note VARCHAR(255),
  recorded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  recorded_by_user_id VARCHAR(36) NOT NULL,
  FOREIGN KEY (wage_record_id) REFERENCES wage_records(id),
  FOREIGN KEY (worker_id) REFERENCES worker_profiles(id),
  FOREIGN KEY (employer_id) REFERENCES employer_profiles(id),
  FOREIGN KEY (recorded_by_user_id) REFERENCES users(id)
);

CREATE TABLE notification_templates (
  id VARCHAR(36) PRIMARY KEY,
  code VARCHAR(64) NOT NULL UNIQUE,
  title VARCHAR(150) NOT NULL,
  channel ENUM('in_app','email','sms','push','whatsapp') NOT NULL DEFAULT 'in_app',
  body_template TEXT NOT NULL
);

CREATE TABLE notifications (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  title VARCHAR(150) NOT NULL,
  message TEXT NOT NULL,
  category VARCHAR(64) NOT NULL,
  channel ENUM('in_app','email','sms','push','whatsapp') NOT NULL DEFAULT 'in_app',
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE complaints (
  id VARCHAR(36) PRIMARY KEY,
  ticket_no VARCHAR(32) NOT NULL UNIQUE,
  submitted_by_user_id VARCHAR(36) NOT NULL,
  submitted_by_role ENUM('worker','employer') NOT NULL,
  related_job_id VARCHAR(36),
  subject VARCHAR(180) NOT NULL,
  description TEXT NOT NULL,
  status ENUM('Open','Assigned','In Progress','Resolved','Closed') NOT NULL DEFAULT 'Open',
  priority ENUM('Low','Medium','High') NOT NULL DEFAULT 'Medium',
  resolution_note TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (submitted_by_user_id) REFERENCES users(id)
);

CREATE TABLE complaint_assignments (
  id VARCHAR(36) PRIMARY KEY,
  complaint_id VARCHAR(36) NOT NULL,
  assigned_to_user_id VARCHAR(36) NOT NULL,
  assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (complaint_id) REFERENCES complaints(id) ON DELETE CASCADE,
  FOREIGN KEY (assigned_to_user_id) REFERENCES users(id)
);

CREATE TABLE verification_records (
  id VARCHAR(36) PRIMARY KEY,
  subject_type ENUM('worker','employer') NOT NULL,
  subject_id VARCHAR(36) NOT NULL,
  reviewed_by_user_id VARCHAR(36) NOT NULL,
  decision ENUM('approved','rejected') NOT NULL,
  checklist_json JSON,
  reason VARCHAR(500),
  decided_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (reviewed_by_user_id) REFERENCES users(id)
);

CREATE TABLE audit_logs (
  id VARCHAR(36) PRIMARY KEY,
  actor_user_id VARCHAR(36),
  actor_name VARCHAR(150),
  action VARCHAR(120) NOT NULL,
  entity_type VARCHAR(64) NOT NULL,
  entity_id VARCHAR(64),
  details TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE system_settings (
  setting_key VARCHAR(100) PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);
