# WorkBridge Architecture & Integration Plan

## 1. Current Preview Stack
- **Frontend**: React 19, TypeScript, Tailwind CSS v4, React Router v7, Recharts, Lucide Icons.
- **Backend**: Node.js + Express (`server.ts` + `server/routes.ts`) serving REST APIs under `/api/*` and Vite middleware on port 3000.
- **Persistence**: Server-side JSON store (`data/workbridge-store.json`) mirroring the 28-table relational schema in `database/schema.sql`. Cloud SQL was declined during setup, so no external hosted database is currently connected.
- **Authentication & RBAC**: Server-side `scrypt` password hashing with per-user salts, HMAC-SHA256 signed Bearer tokens held strictly in React memory (not stored in `localStorage`), and backend permission-matrix checks for all six roles (`super_admin`, `admin`, `verification_manager`, `support_manager`, `employer`, `worker`).

## 2. Database Migration Path (MySQL / PostgreSQL)
- Reference DDL with all 28 normalized tables, foreign keys, unique constraints, and indexes is saved in `database/schema.sql`.
- Replace `server/store.ts` repository helpers with parameterized `mysql2` (MySQL 8) or Drizzle + `pg` (PostgreSQL) queries while keeping `server/routes.ts` request/response contracts unchanged.

## 3. Initial Admin Setup
- Set `WORKBRIDGE_SUPER_ADMIN_PASSWORD` in server environment secrets before production deployment.
- When unset, `/admin-login` presents a one-time inline **Initial Super Admin Setup** form that hashes and persists the first Super Admin password and immediately locks itself.

## 4. Pending External Integrations (Not Active in Preview)
- **SMS / Mobile OTP Provider**: OTP verification runs in transparent preview mode (`POST /api/auth/verify-otp`).
- **Email Service**: Password recovery and email broadcasts queue messages without sending live emails.
- **Google Maps API**: Job detail location views display address text and coordinates without embedded map tiles until a Maps API key is configured.
- **WhatsApp Business API**: Listed as not configured in Settings.
- **Payment Gateway (e.g., Razorpay)**: Wage management currently supports manual settlement recording and printable receipts only; no electronic bank or UPI transfers are performed.
