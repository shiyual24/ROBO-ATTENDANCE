# ROBO-ATTENDANCE — Development & Working Report

- **Project:** Robotics Club Attendance Management System (`ROBO-ATTENDANCE`)
- **Club / Location:** Robotics Club, SAC Building, Room 204, RTU Kota
- **Repository:** https://github.com/shiyual24/ROBO-ATTENDANCE (`main` at commit `518039f`)
- **Application Version:** `2.0.0` (Development Phase)
- **Report Date:** 01 January 2027 (IST)
- **Environment Covered:** Development (`robo-attendance`, Supabase ref `hldtogujsdxpilnrenmi`, PostgreSQL `17.12`, region `ap-south-1`). **Production is not yet deployed.**

> **Transparency Note:** Every architectural claim, file path, table, RPC, and test result in this report reflects the actual repository source code and verified tool outputs. Features awaiting physical on-site testing, Android SDK tooling, or production rollout are explicitly labeled as **Partially Tested** or **Pending**.

---

## Executive Summary (For Club Seniors)

**ROBO-ATTENDANCE** is a custom-built, full-stack attendance web application (with Android packaging scaffolded via Capacitor) engineered specifically for our college Robotics Club. It replaces manual registers and scattered spreadsheets with a reliable, tamper-resistant system built on **React + Vite**, **Supabase (Auth, PostgreSQL, Row Level Security, Edge Functions)**, and a **single permanent Google Mother Spreadsheet**.

### Where We Stand Today
| Milestone | Status |
|---|---|
| Shared Web + Android Frontend (Admin & Member portals, Light/Dark/System themes) | **Implemented & Built** |
| PostgreSQL Database Foundation (10 tables, 24 functions, 18 triggers, 15 RLS policies) | **Implemented & Live on DEV** |
| Server-Side Security & Edge Functions (5 endpoints + strict RBAC) | **Implemented & Deployed on DEV** |
| Credential Admin Bootstrap (one-time, auditable, locked to max 1 account) | **Completed & Verified on DEV** |
| Google Sheets CAS Synchronization (`Code.gs` + durable outbox + GitHub Actions cron) | **Implemented & Verified on DEV** *(7/7 outbox jobs synced; 0 unsynced)* |
| DEV Manual & Lifecycle Testing (registration, approval, privacy, deactivation/reactivation, export, settings) | **Completed** *(user-reported + DB verified)* |
| Two-Session PostgreSQL Concurrency Verification | **Completed on isolated temp project** *(all checks passed; temp project deleted)* |
| Physical On-Site Geofence Testing (Room 204, 30 m provisional radius) | **Pending** *(attendance currently disabled)* |
| Production Deployment (separate Prod Supabase, Prod Sheet, hosting, SMTP) | **Pending** |

**Key takeaway for seniors:** The core engineering, security model, Google Sheets sync, and DEV end-to-end workflows are built and working. What remains before official club launch in February 2027 is primarily **operational rollout**: physically testing the 30 m geofence in SAC Room 204, setting the confirmed reopening `tracking_start_date`, provisioning the separate Production Supabase + Mother Spreadsheet, and deploying the static frontend.

---

## 1. Project Overview & Objectives

ROBO-ATTENDANCE manages attendance exclusively for registered Robotics Club Members and Admins (visitor attendance remains a separate system).

### Core Objectives
1. **Accurate Daily Attendance:** Strictly one final record per member per calendar date in **India Standard Time (`Asia/Kolkata`)**.
2. **Dual Attendance Methods:** Support one-tap **Geofence** check-ins (members inside club hours and radius) and **Manual** entry/corrections (Admins for any current or past date).
3. **Immutable History & Auditability:** Never erase original attendance methods or statuses, never permanently delete historical records, and log every Admin correction separately.
4. **Google Sheets as a Clean Reporting Ledger:** Feed a single permanent **Mother Spreadsheet** (`Attendance` + `Correction Log` tabs) automatically from PostgreSQL without exposing Google credentials to browsers.
5. **Privacy & Least-Privilege Access:** Members cannot see other members' emails/roll numbers, cannot see attendance method (`geofence` vs `manual`), and cannot promote themselves or alter records.
6. **Single Codebase for Web & Android:** React + Vite powers both the responsive web app and the Capacitor Android wrapper.

---

## 2. Problem Statement & Proposed Solution

### Problem Statement
- Paper registers and ad-hoc spreadsheets make attendance tracking slow, error-prone, and difficult to audit.
- Duplicate entries, accidental overwrites of historical records, and retroactive silent edits reduce trust in attendance percentages.
- Sharing raw spreadsheet edit access with multiple coordinators risks schema corruption, race conditions, and accidental deletion of graduated members' records.
- Club members need a quick, fair way to view their own attendance standing without exposing private student data or admin internals.

### Proposed Solution
- **PostgreSQL as the Single Source of Truth:** All users, roles, membership periods, configuration, attendance records, corrections, and audit logs live in Supabase PostgreSQL protected by Row Level Security (RLS), triggers, and constraints.
- **Server-Side Geofence & RBAC Verification:** Sensitive operations execute strictly inside Supabase Edge Functions that verify JWTs and active account status server-side.
- **Durable Outbox + CAS Google Sheets Writer:** Database triggers enqueue every insert/correction into `sheet_sync_outbox`. A fenced Edge Function worker pushes updates through **one single bound Google Apps Script Web App** guarded by `LockService.getScriptLock()` and hidden revision checks so delayed retries can never regress newer attendance states.

---

## 3. Complete Admin & Member Features

### Admin Navigation (7 Pages — Role-Protected)
| Page | Route | Capabilities | Status |
|---|---|---|---|
| **Overview** | `/overview` | 5 KPIs (`Total Active Members`, `Present Today`, `Absent Today`, `Leave Today`, `Daily Attendance %`), interactive 30-day trend chart (Recharts), Top 5 Most Active Members + expandable remainder, searchable/filterable/sortable Member Attendance table. | **Implemented & DEV Tested** |
| **Attendance Export** | `/export` | Month/Year selector, preview matrix (`P`/`A`/`L`), `.xlsx` download (preserves archived/deactivated members), **View Mother Spreadsheet** modal (`Attendance` A–H + `Correction Log`), and Admin-only **Sync Now** button. | **Implemented & DEV Tested** |
| **Club People** | `/people` | Segmented tabs (`Active Accounts`, `Pending Requests`, `Deactivated & Archived`), search/branch/year/role/status filters, approve as Member/Admin, decline pending, promote eligible 3rd/4th-year members, deactivate, archive graduated members, reactivate. | **Implemented & DEV Tested** |
| **Manual Attendance** | `/manual` | Date picker (today or past dates; future blocked), member search/filters, per-member `P`/`A`/`L` entry (no bulk "Mark All Present"), confirmation modal for corrections, per-record **Audit** modal, dedicated **Correction Log** tab. | **Implemented & DEV Tested** |
| **Attendance Configuration** | `/configuration` | View/edit club location name, latitude, longitude, geofence radius (`10`–`5000 m`), IST open/close times, tracking start date, and availability toggle (stored in PostgreSQL only). | **Implemented** *(DEV values saved via CLI; physical on-site test pending)* |
| **Account** | `/account` | Read-only profile card (name, email, roll number, branch, year, role, status, joined date). Users cannot modify their own role. | **Implemented & DEV Tested** |
| **Settings** | `/settings` | Light / Dark / System theme selector, Supabase-persisted notification preferences, password change (re-verifies current password), privacy notice, club contact info, app version (`2.0.0`), and logout. | **Implemented & DEV Tested** |

### Member Navigation (5 Pages — Role-Protected)
| Page | Route | Capabilities | Status |
|---|---|---|---|
| **Overview** | `/overview` | Personal stats (`Attendance %`, `Present`, `Absent`, `Leave`), 30-day personal trend graph, interactive monthly attendance calendar (Present, Absent, Leave, No record, Future), quick button to Mark Attendance. **No attendance method shown.** | **Implemented & DEV Tested** |
| **Mark Attendance** | `/mark` | Single-shot Web/Capacitor GPS permission request on tap only (no continuous tracking), clear states (idle, requesting, checking, success, denied, permission denied, unavailable, network error, hours closed, already recorded). | **Implemented** *(physical on-site test pending; disabled on DEV)* |
| **Club People** | `/people` | Read-only active member directory backed by `get_club_directory()` RPC (shows strictly name, branch, academic year, role — hides emails, roll numbers, pending/deactivated/archived accounts, and Admin flags). | **Implemented & DEV Tested** |
| **Account** | `/account` | Read-only personal profile details. | **Implemented & DEV Tested** |
| **Settings** | `/settings` | Theme, notification preferences, password update, privacy/club info, logout. | **Implemented & DEV Tested** |

### Authentication Screens
- **Sign In** (email & password via Supabase Auth)
- **Create Account** (Full Name, Email, Password min 8 chars, Roll Number validation supporting flexible formats like `25EUC00123` or `25/896`, Branch selector covering 12 branches, Academic Year 1–4; Admin access request checkbox shown only for 3rd/4th-year students)
- **Forgot Password** (`supabase.auth.resetPasswordForEmail`)
- **Pending Approval** screen (blocks portal access until Admin approves)

---

## 4. Frontend Architecture & Technology Stack

### Technology Stack (`package.json`)
| Layer | Technology / Version |
|---|---|
| Framework | React `19.0.0`, Vite `6.2.0` (`6.4.6` resolved), TypeScript `5.7.3` |
| Routing | `react-router-dom` `7.18.8` (`BrowserRouter`, `<RequireAdmin>`, `<RequireMember>`) |
| Charts & Icons | `recharts` `3.11.3`, `lucide-react` `0.475.0` |
| Excel Export | `xlsx` (SheetJS) `0.18.5` |
| Backend SDK | `@supabase/supabase-js` `2.121.0` |
| Mobile Packaging | `@capacitor/core`, `@capacitor/cli`, `@capacitor/android` `9.2.1`, `@capacitor/geolocation` `9.0.1` (`appId: edu.robotics.attendance`, `webDir: dist`) |
| Tooling / Tests | `supabase` CLI `3.8.0` (devDependency), `pg` `8.23.1` (devDependency for concurrency test runner), Node built-in test runner (`node --experimental-strip-types --test`) |

### Directory Structure (Key Layers)
- **UI & Pages:** `src/pages/` (10 pages), `src/components/layout/AppShell.tsx`, `src/components/ui/` (`AttendanceChart`, `Modal`, `StatusBadge`, `ThemeToggle`).
- **Centralized Design System (`src/styles/`):** `design-tokens.css`, `themes.css`, `typography.css`, `layout.css`, `components.css`, `pages.css` — supporting **Light** (warm beige + crimson/burgundy + ivory cards), **Dark** (matte charcoal + light teal + soft white text), and **System** themes with persisted preference (`rc_theme_preference`).
- **State & Dual-Mode Service Layer:**
  - `src/context/AppContext.tsx` — connects automatically to **live Supabase** when `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` are present; keeps local preview mode only when unconfigured. Uses `hydratedUserIdRef` deduplication and defers `onAuthStateChange` hydration to avoid `supabase-js` v2 lock contention.
  - `src/services/supabaseClient.ts`, `supabaseDataService.ts`, `contracts.ts`, `locationService.ts`, `exportService.ts`, `googleSheetsService.ts`.
  - **Note on local preview defaults:** `DEFAULT_ATTENDANCE_CONFIG` in `src/config/clubConfig.ts` applies strictly to offline preview mode; live mode reads strictly from PostgreSQL (returning `'Not set'` / `''` when DB columns are `NULL`).
- **Single-Shot Geolocation:** `src/services/locationService.ts` shares foreground-only `getCurrentPosition()` across Web and Capacitor Android (zero `watchPosition` calls).

---

## 5. Backend Architecture & Database Structure

```mermaid
flowchart LR
    U["Web / Android App (React + Vite + Capacitor)"]
    A["Supabase Auth (JWT)"]
    EF["5 Edge Functions (Deno)"]
    DB["PostgreSQL 17.12 + RLS (Single Source of Truth)"]
    OB["sheet_sync_outbox (Durable Queue)"]
    CRON["GitHub Actions Cron (*/5 min) or Admin Sync Now"]
    GAS["Google Apps Script Web App (LockService CAS)"]
    GS["Mother Spreadsheet (Attendance A-J + Correction Log)"]

    U --> A
    U -->|"Anon Key + JWT (RLS)"| DB
    U -->|"Bearer JWT"| EF
    EF --> DB
    DB -->|"AFTER Trigger"| OB
    CRON -->|"X-Sync-Secret or Admin JWT"| EF
    EF -->|"claim/complete + fence_token"| OB
    EF -->|"Single Write Path + Shared Secret"| GAS
    GAS --> GS
```

### Ordered SQL Migrations (`supabase/migrations/`)
| Migration | Purpose | Status on DEV |
|---|---|---|
| `0001_initial_schema.sql` | 10 core tables, constraints, 32 indexes, `sheet_sync_fence_seq`, unconfigured disabled `attendance_config` row. | **Applied & Tracked** *(repaired after full schema diff)* |
| `0002_functions_and_triggers.sql` | 19 functions (`search_path = ''`), triggers, `last_synced_revision` invariants, `clock_timestamp()` check, single-row `FOR UPDATE SKIP LOCKED` `claim_sheet_sync_jobs()`, 6-arg `complete_sheet_sync_job()`. | **Applied** |
| `0003_rls_and_views.sql` | RLS enabled on all 10 tables, zero `anon` grants, 15 policies, 5 client-safe RPCs. | **Applied** |
| `0004_service_role_table_grants.sql` | Least-privilege `SELECT`/`INSERT`/`UPDATE` grants for `service_role` on PG 17 (zero `DELETE`, zero `anon`). | **Applied** |

### Core Database Tables (10 Tables — All RLS Enabled)
| Table | Purpose & Key Guarantees |
|---|---|
| `profiles` | 1:1 with `auth.users` (`ON DELETE RESTRICT`). Enforces unique email/roll number, 3rd/4th-year Admin eligibility (`profiles_admin_year_eligibility_chk`), max 1 Credential Admin (`profiles_single_credential_admin_uidx`), and Credential Admin immutability. |
| `membership_periods` | Tracks every status/role transition span (`pending`, `active_member`, `active_admin`, `deactivated`, `archived`) for accurate historical daily eligibility. |
| `academic_rollover_actions` | Tracks batch academic-session promotions (schema ready for future rollover operations). |
| `academic_year_history` | Year-by-year academic progression and branch history per member. |
| `attendance_config` | Single-row (`id = 1`) club configuration (`Asia/Kolkata`). CHECK constraint blocks `enabled = true` until coordinates, radius, hours, `tracking_start_date`, and `coordinates_verified = true` are all set. |
| `attendance_records` | Strictly one row per `(member_id, attendance_date)`. Stores immutable `original_method`, `original_status`, `created_by`, plus `override_*`, `final_status`, `revision` (`>= 1`), and `last_synced_revision` (`0 <= last_synced_revision <= revision`). |
| `attendance_corrections` | Strictly append-only correction history (`previous_final_status`, `override_status`, `record_revision`, `modified_by`, `modified_at`, `note`; no-op CHECK enforced). |
| `audit_log` | Strictly append-only security & administrative audit log (`profile_created`, `credential_admin_bootstrapped`, `attendance_recorded`, `attendance_corrected`, `attendance_config_updated`, etc.). |
| `sheet_sync_outbox` | Durable sync queue (`pending`, `processing`, `synced`, `failed`, `dead_letter`) with unique `idempotency_key`, `attempt_count`, `max_attempts`, `next_attempt_at`, `fence_token`, `locked_by`, `locked_at`, `lock_expires_at`. |
| `notification_preferences` | Per-user notification toggles (`attendance_reminders`, `admin_approval_alerts`, `account_updates`). |

### Deployed DEV Edge Functions (`supabase/functions/`)
| Function | Auth | `verify_jwt` | Purpose |
|---|---|---|---|
| `mark-attendance` | Active User JWT | `true` | Validates IST hours, `enabled`/`coordinates_verified`, Haversine distance, inserts `geofence`/`P`, returns `409` on duplicate; never leaks coordinates/radius/distance/method. |
| `manual-attendance` | Active Admin JWT | `true` | Rejects future IST dates; inserts manual record or applies correction with verified JWT `override_by`. |
| `manage-member` | Active Admin JWT | `true` | Handles `approve_member`, `approve_admin`, `decline_pending`, `promote_admin`, `deactivate`, `archive`, `reactivate`. |
| `attendance-config` | Active Admin JWT | `true` | Validates and updates PostgreSQL `attendance_config` (requires `trackingStartDate` and `coordinatesVerified` to enable). |
| `sync-sheets` | `X-Sync-Secret` **or** Active Admin JWT | `false` *(self-validated)* | Claims up to 20 outbox jobs with `fence_token`, forwards exclusively to Apps Script CAS endpoint, handles `skipped_stale` & stale-lease rejection accurately. |

*(Shared helpers in `supabase/functions/_shared/`: `http.ts`, `supabase.ts`, `geo.ts`.)*

---

## 6. Authentication, Roles, Permissions & RLS

### Signup & Role Rules
- Every signup triggers `handle_new_auth_user()`, forcing **`role = 'member'`, `status = 'pending'`, `is_credential_admin = false`** regardless of client metadata. Malformed `requested_admin` strings safely evaluate to `false`.
- `sync_profile_email_from_auth()` prevents email drift between `auth.users` and `public.profiles`; direct `profiles.email` edits are blocked.
- Only **3rd and 4th year** students can request or be promoted to Admin (DB CHECK enforced; Credential Admin exception preserved).
- **Credential Admin Bootstrap:** One-time operator script `supabase/scripts/bootstrap-credential-admin.mjs` (never exposed over HTTP/frontend). Requires matching email in `auth.users` and `profiles`, `email_confirmed_at IS NOT NULL`, `status = 'pending'`, `0` existing Credential Admins, transaction-local `app.allow_credential_admin_bootstrap = 'true'`, and writes `credential_admin_bootstrapped` to `audit_log`.

### Access Matrix (Verified Live on DEV)
| Role | Table Grants | Key RPCs Permitted | Denied |
|---|---|---|---|
| `anon` | **None** on all 10 tables | **None** (`401`/`404`) | Everything |
| `authenticated` (Member) | `SELECT` own `profiles` row, own `membership_periods`/`academic_year_history`; `SELECT`/`INSERT`/`UPDATE` own `notification_preferences` (active users only) | `get_club_directory()` (5 fields only), `get_my_attendance()` (no method), `get_attendance_availability()` (no coords/radius) | Raw `attendance_records`, `attendance_config`, `audit_log`, `sheet_sync_outbox`, `attendance_corrections`, all Admin/worker RPCs, direct `profiles` updates |
| `authenticated` (Admin) | `SELECT` all 10 tables via `is_active_admin()` | Same + `apply_attendance_correction()`, `get_admin_daily_summary()` | Direct table `INSERT`/`UPDATE`/`DELETE`, `claim_sheet_sync_jobs()`, `complete_sheet_sync_job()`, `is_attendance_window_closed_ist()` |
| `service_role` (Edge Functions) | Least-privilege `SELECT`/`INSERT`/`UPDATE` per `0004` (**zero `DELETE`**) | `claim_sheet_sync_jobs()`, `complete_sheet_sync_job()` | Cannot bypass immutability, append-only, or Credential Admin triggers |

---

## 7. Attendance Workflow: Manual & Geofence

### Geofence Attendance (Member — Server-Validated)
```mermaid
sequenceDiagram
    participant M as Member (Web / Android)
    participant L as Device GPS (Single-Shot)
    participant EF as mark-attendance Edge Function
    participant DB as PostgreSQL (attendance_records)

    M->>L: Tap "Mark Attendance" (request permission once)
    L-->>M: latitude, longitude
    M->>EF: POST { latitude, longitude } + Bearer JWT
    EF->>DB: Check active user + load attendance_config
    EF->>EF: Verify enabled, verified, IST hours, Haversine <= radius
    EF->>DB: INSERT (original_method='geofence', original_status='P')
    DB-->>EF: OK or 23505 duplicate (409)
    EF-->>M: Member-safe confirmation (no method/distance/coords)
```

- **Current DEV `attendance_config` (verified read-only):**
  - `location_name`: `Robotics Club, SAC Building, Room 204, RTU Kota`
  - `latitude`: `25.1413181`, `longitude`: `75.8080522`
  - `radius_meters`: `30` *(provisional)*
  - `open_time`: `10:00:00` IST, `close_time`: `19:00:00` IST
  - `tracking_start_date`: `null` *(awaiting exact February 2027 reopening date)*
  - `enabled`: `false`, `coordinates_verified`: `false` *(pending physical on-site test)*

### Manual Attendance (Admin)
- Selects today or any past IST date (future dates rejected by UI, Edge Function, and DB trigger `protect_attendance_insert()`).
- New entries insert immediately with `original_method = 'manual'` and `last_synced_revision = 0`.
- Editing an existing entry opens a confirmation modal requiring awareness of the preserved original method/status, then routes through `manual-attendance` / `apply_attendance_correction()`.

---

## 8. Attendance Correction & Audit Logging

1. **Immutability (`protect_attendance_immutability`):** Blocks changes to `id`, `member_id`, `attendance_date`, `recorded_time_ist`, `original_method`, `original_status`, `created_by`, and `created_at`.
2. **Strict Correction Rules:**
   - Actor is derived from verified JWT (`auth.uid()` / Edge Function `auth.userId`).
   - Rejects non-Admin actors, no-op corrections (`new_status === final_status`), erasing overrides, and **metadata-only updates** (`override_note`/`override_by`/`override_at` without changing `override_status`).
   - Uses `clock_timestamp() + INTERVAL '1 minute'` consistently with `apply_attendance_correction()` so long-running transactions are safe.
3. **Append-Only Trail (`handle_attendance_after_write`):**
   - Inserts a permanent row into `public.attendance_corrections` (trigger `prevent_append_only_mutation` blocks `UPDATE` and `DELETE`).
   - Enqueues **two** outbox jobs keyed on the unique `attendance_corrections.id` UUID (never `now()` or `override_at`, so two corrections in the same transaction cannot collide):
     - `att:<record_id>:cor:<correction_id>` (`upsert_attendance`)
     - `cor:<correction_id>` (`append_correction`)
   - Writes an immutable entry to `public.audit_log`.

---

## 9. Google Sheets Integration & Automatic Synchronization

### Mother Spreadsheet Structure (Single Permanent Workbook)
- **`Attendance` tab (Columns `A`–`J`):**
  - Visible `A`–`H`: `name | roll | branch | year | date | time | method | status` (`P`, `A`, `L`; method `geofence` or `manually`).
  - Hidden internal `I`–`J`: `member_id` (UUID stable row identity) | `record_revision` (integer CAS revision).
  - Plain-text (`'@'`), zero auto-coercion on `E:E`/`F:F`, read via `getDisplayValues()`.
- **`Correction Log` tab (Columns `A`–`O`):**
  - Deduplicated strictly by column `A` (`correction_id` UUID).
  - Free-text fields sanitized via `safeText()` against spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`).

### Single-Write-Path CAS Contract (`google-apps-script/Code.gs`)
Because the Google Sheets REST API has **no native conditional write / ETag / CAS**, **all** Mother Spreadsheet writes go exclusively through one bound **Google Apps Script Web App**:
- Reads `ROBO_SPREADSHEET_ID` and `ROBO_SHARED_SECRET` from **Script Properties** (no hardcoded credentials).
- Verifies `sharedSecret` via constant-time comparison (`constantTimeEquals`).
- Acquires `LockService.getScriptLock().waitLock(25000)` around the full read → compare → write section (`releaseLock()` in `finally`).
- Skips stale revisions (`incoming < existing` → `skipped_stale: true`) and exact retries (`incoming === existing` → `duplicate_skipped: true`).

### Automatic Drain (`sync-sheets` + GitHub Actions)
- **Manual trigger (working on DEV):** Admin **Sync Now** button on **Attendance Export** (`AttendanceExportPage.tsx`), authenticating via live Admin Bearer JWT.
- **Scheduled trigger (committed to `main` at `518039f`):** `.github/workflows/sync-sheets-dev.yml`
  - Runs every 5 minutes (`*/5 * * * *`) + manual `workflow_dispatch`.
  - Least-privilege `permissions: {}`, `concurrency: { group: sync-sheets-dev, cancel-in-progress: false }`, `timeout-minutes: 3`.
  - Authenticates via `X-Sync-Secret` passed over stdin (`--header @-`) using encrypted GitHub repository secrets (`DEV_SYNC_SHEETS_URL`, `SYNC_WORKER_SECRET`).
  - Validates HTTP `200`, valid JSON, `ok === true`, and `failed === 0`.

---

## 10. Attendance Calculations & Excel Exports

### Calculation Rules (`src/utils/attendanceLogic.ts` & `get_admin_daily_summary`)
- **Member Attendance Percentage:** `(Present Days / Elapsed Calendar Days) × 100`
  - Future dates (`> today_ist`) excluded; Leave (`L`) remains in the elapsed calendar-day denominator; Sundays/holidays included under the calendar-day rule.
  - Always uses `final_status` after Admin corrections.
- **Admin Daily Summary:**
  - Uses historical `membership_periods` active on the requested date + `joined_date <= target_date` + `tracking_start_date`.
  - Daily percentage excludes members on Leave (`L`) from the absent penalty: `Present / (Active - Leave) × 100`.
  - Unrecorded eligible members count as absent **only after `close_time` IST** (or for past dates).

### Excel Export (`src/services/exportService.ts`)
- Generates a standalone downloadable file: `robotics-club-attendance-YYYY-MM.xlsx`.
- Sheet 1 (named after month, e.g., `December 2026`): one row per date (`DD/MM/YY`), one column per member (`[Archived]` / `[Deactivated]` suffixes preserved), cell codes `P` / `A` / `L` (no monthly percentages, no attendance method leaked).
- Sheet 2 (`Legend`): defines `P`, `A`, `L`.
- Never modifies or replaces the permanent Mother Spreadsheet.

---

## 11. Security Measures & Concurrency Handling

### Security Controls
- **Zero secrets in frontend or repo:** `.env` is gitignored; production bundle scan confirmed `service_role`, `service_account`, `APPS_SCRIPT_SHARED_SECRET`, and `SYNC_WORKER_SECRET` are **absent**.
- **Secret rotation verified:** After initial setup, `APPS_SCRIPT_SHARED_SECRET`/`ROBO_SHARED_SECRET` and `SYNC_WORKER_SECRET` were rotated via zero-exposure helper `supabase/scripts/rotate-sheets-secrets.mjs`; old secrets verified rejected (`401` and `Unauthorized.`).
- **Database hardening:** Fixed `search_path = ''` on all 24 `public` functions; explicit `EXECUTE` revokes on triggers, internal helpers, and `service_role`-only worker RPCs; zero `anon` access; zero `DELETE` grants on historical/audit tables.
- **Auth & privacy:** Server-side JWT verification on every Edge Function; passwords never stored in `localStorage`; `get_club_directory()` and `get_my_attendance()` enforce strict column projection.
- **CORS:** `ALLOWED_ORIGIN` supported in `supabase/functions/_shared/http.ts` (must be set explicitly in Production; currently unset in DEV).

### Multi-Layer Concurrency Protection
1. **Uniqueness at DB layer:** `UNIQUE (member_id, attendance_date)` prevents duplicate daily records under simultaneous inserts (`23505` → HTTP `409`).
2. **Correction serialization:** `apply_attendance_correction()` uses `SELECT ... FOR UPDATE`.
3. **Outbox serialization without prefetch blocking:** `claim_sheet_sync_jobs()` scans candidate IDs without cursor prefetch locks, acquires per-record `pg_try_advisory_xact_lock('upsert_attendance:' || entity_id)`, re-checks unexpired `processing` rows, and locks strictly one row at a time via `FOR UPDATE SKIP LOCKED` (unrelated records stay parallel).
4. **Monotonic fencing tokens:** Every claim assigns `fence_token = nextval('public.sheet_sync_fence_seq')`; `complete_sheet_sync_job()` rejects wrong `locked_by`, expired leases, and stale `fence_token` (even if the same worker ID restarts).
5. **Monotonic `last_synced_revision`:** `0 <= last_synced_revision <= revision`, forced to `0` on insert, blocked from regressing or riding along with corrections, updated without bumping `revision`.
6. **Destination-side CAS:** `Code.gs` `LockService.getScriptLock()` + hidden column `J` revision comparison prevents delayed in-flight HTTP requests from overwriting newer rows.
7. **Dead-letter recovery:** Exhausted expired leases (`attempt_count >= max_attempts`) move automatically to `dead_letter` with cleared lock fields and preserved `last_error`.

---

## 12. Testing Completed with Actual Verified Results

### A. Automated Local Test Suite (`npm test` — last verified run: **15/15 PASS**)
| Test File | What It Verifies | Result |
|---|---|---|
| `src/utils/attendanceLogic.test.ts` (6 tests) | Roll number validation, 3rd/4th-year Admin eligibility, IST geofence/hours/config validation, elapsed calendar-day %, Admin override preserving method, monthly `P`/`A`/`L` matrix export. | **6/6 PASS** |
| `src/utils/sqlMigrationAudit.test.ts` (5 tests) | All 10 tables + RLS, constraints/timezone/no invented config, `H1`–`H4` & fixed `search_path`, no secrets in SQL/`.env.example`, monotonic `fence_token`/`last_synced_revision`/CAS docs/single-row `SKIP LOCKED`. | **5/5 PASS** |
| `src/utils/backendAudit.test.ts` (3 tests) | All 5 Edge Functions auth/no-secret checks, member endpoint privacy, live frontend adapter checks, server-side-only Credential Admin bootstrap. | **3/3 PASS** |
| `src/utils/appsScriptCas.test.ts` (1 comprehensive VM test) | Executes real `google-apps-script/Code.gs` in sandboxed Node `vm`: secret rejection, invalid revision rejection, `ROBO_SPREADSHEET_ID`, `A`–`J` + hidden `I`/`J` + `'@'` text format, formula injection guard, rev `1` → `3` upgrade, stale rev `2` skip, duplicate rev `3` skip, `correction_id` dedup, balanced lock acquire/release. | **1/1 PASS** |

### B. Build, Typecheck & Preview Checks
- `npm run typecheck` (`tsc -b --noEmit`): **PASS** (0 errors)
- `npm run build` (`tsc -b && vite build`): **PASS** (exit `0`, `6.90s`; non-blocking chunk warning on `dist/assets/index-*.js` ~`1.4 MB` minified / `410 kB` gzip)
- Bundle secret scan: `Bundle contains DEV URL: true`, `Bundle contains service_role: false`
- `vite preview` route probe: `/`, `/overview`, and JS bundle returned HTTP **`200`** with exact `id="root"` (`exit 0`)
- Frontend QA baseline (`FRONTEND_QA_REPORT.md`, 2026-12-25): 64 tracked items (**44 PASS**, **1 non-blocking FAIL** chunk size warning, **19 NOT TESTED** in pre-backend pass — superseded for backend/workflow items below)

### C. Live DEV Database & Edge Function Verification (`hldtogujsdxpilnrenmi`, PG `17.12.0.012`)
- **Transactional verification suite (`supabase/tests/001_phase1_verification.sql`):** **PASS** (exit `0`, `1m11s`) — verified signup defaults, malformed boolean safety, Credential Admin bootstrap, email sync, future-date trigger, `last_synced_revision = 0` on insert, duplicate rejection, `created_by` immutability, no-op & metadata-only rejection, same-tx multi-correction UUID keying, append-only locks, fencing tokens, dead-letter reaper, `SET LOCAL ROLE authenticated` impersonation (Member, Pending, Deactivated, Archived, Admin), and 66s long-transaction `clock_timestamp()` regression check. Clean rollback confirmed.
- **Role & HTTP smoke tests:** `anon` denied (`401`/`404`) on all tables/RPCs; all 5 Edge Functions returned `OPTIONS 204`, unauth `401`, invalid JWT `401`; `service_role` effective table privileges verified (`sr_del = false`, `anon_any = false` on all 10 tables).
- **DEV Live Admin RLS simulation:** `profiles_visible: 1`, `config_visible: 1`, `directory_rows: 1`, `can_update_profiles: false`, `can_claim_outbox: false`.
- **Two-Session Concurrency Verification:** All checks passed on isolated temporary Supabase project `krsbwelrsmsbxqonjhup` (subsequently deleted; confirmed absent from `supabase projects list`). *(Note: `002_two_session_concurrency_procedure.md` + `run_two_session_concurrency.mjs` cover duplicate `INSERT` `23505` race, same-record contention, unrelated parallelism, lease persistence, completion handoff, expiry reclaim, stale `fence_token`, and regression guard; reported as passed by project owner after running against the temp project.)*
- **Current Live DEV Snapshot (read-only, 01 Jan 2027):**
  - `profiles`: **`2`** (`active_admins: 1`, `active_members: 1`)
  - `attendance_records`: **`3`**, `attendance_corrections`: **`2`**
  - `sheet_sync_outbox`: **`7` `synced`**, **`0` unsynced** (all inserts and corrections cleanly drained)
  - `attendance_config`: `Robotics Club, SAC Building, Room 204, RTU Kota` (`25.1413181`, `75.8080522`, `30 m`, `10:00`–`19:00` IST, `tracking_start_date = null`, `enabled = false`, `coordinates_verified = false`)
- **Manual DEV Functional Testing (completed & reported by owner):**
  - Registration & email confirmation, duplicate roll number protection, Admin approval, manual attendance, Google Sheets synchronization, Member permissions & privacy (all 4 checks), account deactivation blocking login, account reactivation restoring login, Admin audit, calculations, monthly export, and settings.

---

## 13. Current Limitations & Untested Functionality

| Item | Status | Notes |
|---|---|---|
| **Physical on-site geofence testing** | **Pending / NOT TESTED** | Room 204 coordinates (`25.1413181`, `75.8080522`) and `30 m` radius are provisional; `enabled = false` and `coordinates_verified = false`. Must test inside, outside, closed-hours, and duplicate check-ins physically in SAC Building. |
| **GitHub Actions scheduled sync live run** | **Pending / NOT TESTED** | `.github/workflows/sync-sheets-dev.yml` is pushed to `main` (`518039f`). Confirm `DEV_SYNC_SHEETS_URL` + matching `SYNC_WORKER_SECRET` secrets are set in GitHub and verify the first `workflow_dispatch` + 5-min cron run in the Actions tab. |
| **Android APK/AAB build & device GPS** | **Pending / NOT TESTED** | `android/` and `@capacitor/geolocation` are scaffolded; no JDK/Android SDK build or physical phone test has been executed yet. |
| **Production deployment** | **Pending / NOT DONE** | Only the DEV Supabase project (`hldtogujsdxpilnrenmi`) exists today. |
| **`ALLOWED_ORIGIN` CORS restriction** | **Pending** | Supported in `http.ts`, not yet set in DEV secrets (required in Production). |
| **Custom SMTP for Auth emails** | **Pending** | Supabase's default DEV mail sender has tight rate limits; Production needs custom SMTP for club-wide signups & password resets. |
| **Frontend hosting + SPA rewrite** | **Pending** | No `vercel.json` / `netlify.toml` / `_redirects` added yet for SPA route refresh fallback. |
| **Direct Google Sheets UI check via API** | **Manual only** | No Google account API connected to the coding agent; visual sheet confirmation is performed by Admins. |
| **Vite bundle chunk size (> 500 kB)** | **Non-blocking warning** | Single JS bundle (`~1.4 MB` minified / `410 kB` gzip) because `recharts` and `xlsx` load eagerly. |
| **Node `DEP0190` warning in helper scripts** | **Minor / Non-blocking** | `shell: true` in `rotate-sheets-secrets.mjs` & `bootstrap-credential-admin.mjs` triggers a Node v26 deprecation warning (no user input passed). |

---

## 14. Remaining Development Work

1. **On-site verification (SAC Building, Room 204):** Measure actual GPS accuracy indoors/near doorway, adjust `radius_meters` if needed (e.g., `30 m` → `40–50 m` if indoor drift occurs), then set `coordinates_verified = true` and `tracking_start_date` once February 2027 reopening date is confirmed.
2. **Verify GitHub Actions scheduled sync:** Set `DEV_SYNC_SHEETS_URL` and matching `SYNC_WORKER_SECRET` in GitHub Secrets, run **Actions → Sync Google Sheets (DEV) → Run workflow**, and confirm green completion.
3. **Commit pending local Phase 1–3 code to GitHub:** Workspace currently has uncommitted backend/frontend integration files (while `.env` remains gitignored). Review and commit cleanly before Production deployment.
4. **Optional polish:**
   - Add SPA rewrite config (`vercel.json` or host equivalent).
   - Code-split `recharts` and `xlsx` with dynamic `import()` to eliminate the Vite chunk warning.
   - Replace `shell: true` in the two local operator scripts.
   - Build & test the Android APK on physical devices via Android Studio / Gradle.

---

## 15. Production Deployment Plan

1. **Create separate Production Supabase project** (keep `hldtogujsdxpilnrenmi` strictly as DEV; never reuse DEV data or secrets).
2. **Apply migrations `0001`–`0004`** via `supabase db push --remote=<prod-ref>` and verify table/function/trigger/policy/grant parity.
3. **Deploy all 5 Edge Functions** (`mark-attendance`, `manual-attendance`, `manage-member`, `attendance-config`, `sync-sheets` with `--no-verify-jwt`).
4. **Create separate Production Mother Spreadsheet** (`Attendance` + `Correction Log`), attach `google-apps-script/Code.gs`, configure Script Properties (`ROBO_SPREADSHEET_ID`, fresh `ROBO_SHARED_SECRET`), deploy Web App (`Execute as: Me`, `Access: Anyone`).
5. **Set fresh Production Edge Function secrets** (never reuse DEV values):
   - `APPS_SCRIPT_WEBAPP_URL`
   - `APPS_SCRIPT_SHARED_SECRET`
   - `SYNC_WORKER_SECRET`
   - `ALLOWED_ORIGIN` (exact Production frontend URL)
6. **Configure Supabase Auth:** Site URL, Redirect URLs, and **custom SMTP** provider for reliable confirmation/reset emails.
7. **Bootstrap the single Production Credential Admin** via `bootstrap-credential-admin.mjs` (dry-run → verify email confirmed → `--execute`).
8. **Configure verified club attendance settings** (`location_name`, verified coordinates, final radius, `10:00`–`19:00` IST, confirmed February 2027 `tracking_start_date`, `coordinates_verified = true`, `enabled = true`).
9. **Deploy frontend (`dist/`)** (e.g., Vercel or Cloudflare Pages) with SPA fallback rewrite and Production env vars (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_MOTHER_SHEET_URL`).
10. **Enable Production scheduled sync workflow** (`*/5 * * * *`) pointing to Production `sync-sheets` URL + Production `SYNC_WORKER_SECRET`.
11. **Final Production Smoke Check:** 1 real signup → email confirmation → Admin approval → 1 on-site geofence check-in → automatic drain to Production Mother Sheet → 1 `.xlsx` export check.
12. *(Optional)* **Build & distribute Capacitor Android APK/AAB** pointing to the Production build (`npm run cap:sync`).

---

*Prepared without modifying source code, database schema, migrations, Supabase configuration, or GitHub settings. No passwords, API keys, tokens, or secrets are included.*
