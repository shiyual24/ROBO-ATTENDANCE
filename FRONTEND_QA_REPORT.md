# FRONTEND QA REPORT — ROBO-ATTENDANCE

- **Project:** Robotics Club Attendance Management System (`ROBO-ATTENDANCE`)
- **Repository:** https://github.com/shiyual24/ROBO-ATTENDANCE
- **Date:** 2026-12-25 (IST)
- **Scope:** Frontend finalization, centralized design-token refactor, debugging, backend-readiness interfaces, Capacitor Android inspection, and executable verification.
- **Note on Honesty:** Every test marked `PASS` is backed by command output, unit test results, or direct source inspection performed in this session. Every item that requires a live Chrome DevTools connection, Android JDK/SDK, or an unbuilt backend is explicitly marked `NOT TESTED`.

---

## Executive Summary

| Metric | Count |
|---|---:|
| **Total Tests Performed / Tracked** | **64** |
| **PASS** | **44** |
| **FAIL** | **1** (non-blocking bundle chunk warning) |
| **NOT TESTED** | **19** (live browser, device/APK, ESLint, unbuilt backend) |
| **Critical Issues Remaining** | **0** blocking frontend errors (live browser visual QA still required before production release) |

**Build & Verification Snapshot:**
- `npm run typecheck` (`tsc -b --noEmit`): **0 errors**
- `npm test` (`node --experimental-strip-types --test src/**/*.test.ts`): **6 / 6 passed** (`185ms`)
- `npm run build` (`tsc -b && vite build`): **exit code 0** (`11.26s`, non-blocking > 500 kB chunk warning)
- `vite preview` route & asset probe (`http://127.0.0.1:4173`): **11 / 11 HTTP 200**
- `npx cap copy android` & `npx cap ls`: **assets copied**, `@capacitor/geolocation@9.0.1` detected

---

## Detailed Test Results by Category

### 1. Project Structure and Dependencies

| ID | Test Name | Expected Result | Actual Result | Status | Issue Found | Fix Applied |
|---|---|---|---|---|---|---|
| T01 | React + Vite + TypeScript setup | Vite + React 19 + TS config intact (no Next.js) | `vite.config.ts`, `tsconfig*.json`, `package.json` verified intact | PASS | None | None |
| T02 | Direct dependencies check (`npm ls --depth=0`) | All 14 direct packages resolved cleanly | All 14 packages installed (`react@19.3.1`, `vite@6.4.6`, `react-router-dom@7.18.8`, `recharts@3.11.3`, `lucide-react@0.475.0`, `xlsx@0.18.5`, `@capacitor/*@9.x`) | PASS | None | None |
| T03 | Strict TypeScript typecheck (`npm run typecheck`) | 0 compilation errors | `tsc -b --noEmit` exited 0 with no errors | PASS | None | None |
| T04 | ESLint lint run | Lint passes with 0 errors | No ESLint dependency, config, or npm script in `package.json` | NOT TESTED | ESLint is not configured | None (avoided adding unnecessary dependencies) |

### 2. Admin Functionality

| ID | Test Name | Expected Result | Actual Result | Status | Issue Found | Fix Applied |
|---|---|---|---|---|---|---|
| T05 | Club overview stats & leave-adjusted daily % | Active-only denominator; members on leave excluded from absent penalty | Unit test passed: `1 present / (3 active - 1 leave) = 50%` | PASS | None | None |
| T06 | Admin eligibility rules | Only active 3rd & 4th year students eligible for Admin request/promotion | Unit test passed for years 1–4 and archived/existing admin checks | PASS | None | None |
| T07 | Admin override & Correction Log integrity | Original method/status preserved; override emits `CorrectionLogEntry` without duplicating daily record | Unit test passed: 1 record maintained, `originalMethod: 'geofence'`, `originalStatus: 'P'`, `adminOverride: 'A'` | PASS | None | None |
| T08 | Monthly matrix export logic | `P / A / L`, `DD/MM/YY` dates, archived member history preserved | Unit test passed (`24/12/26`, 4 member columns including archived member) | PASS | None | None |
| T09 | Admin UI interactive click-through (all 7 pages) | All tables, tabs, filters, sorts, modals, and forms work in live browser | Not executed in browser (`DevToolsActivePort` missing; Chrome remote debugging disabled) | NOT TESTED | Automated browser connection unavailable | None |
| T10 | Attendance Configuration validation | Rejects invalid latitude, radius, and `openTime >= closeTime` | Unit test passed for valid and invalid configs | PASS | None | None |
| T11 | Downloaded `.xlsx` file opened in Excel | Valid workbook with Matrix + Legend sheets opens cleanly | Generation code verified via TS/build; physical download & Excel open not run | NOT TESTED | Requires live browser download + Excel | None |

### 3. Member Functionality

| ID | Test Name | Expected Result | Actual Result | Status | Issue Found | Fix Applied |
|---|---|---|---|---|---|---|
| T12 | Member attendance % (elapsed calendar days) | `(Present / Elapsed Calendar Days) × 100`; future excluded; Leave in denominator | Unit test passed: `2 / 5 = 40%` | PASS | None | None |
| T13 | Attendance method hidden from Members | Zero `originalMethod` / `formatMethod` / `manually` text shown on Member pages | Static scan of `MemberOverviewPage.tsx` and `MarkAttendancePage.tsx` confirmed zero exposure | PASS | None | Removed earlier method display in prior pass |
| T14 | Member UI interactive click-through (all 5 pages) | Calendar nav, Recharts tooltip, Mark Attendance, People, Account, Settings work interactively | Chrome remote debugging unavailable | NOT TESTED | Automated browser connection unavailable | None |
| T15 | Member blocked from Admin routes (guard logic) | `/export`, `/manual`, `/configuration` redirect Members to `/overview` | Code audit confirmed `<RequireAdmin>` wraps all 3 Admin routes in `src/App.tsx` | PASS | Live browser redirect not executed (covered in T33) | None |
| T16 | Member session persistence across hard refresh | Session survives page refresh via HttpOnly cookie / backend | Local preview stores `sessionUserId` strictly in React memory (never `localStorage`) | NOT TESTED | Requires backend session implementation | None (intentional security measure) |

### 4. Authentication UI

| ID | Test Name | Expected Result | Actual Result | Status | Issue Found | Fix Applied |
|---|---|---|---|---|---|---|
| T17 | Roll number validation | Accepts `25EUC00123`, `24MEB042`, `25/896`; rejects `abc`, `12` | Unit test passed | PASS | None | None |
| T18 | Prevent self-assigned Admin role | Registration always creates `role: 'member'`; Admin access only requested by 3rd/4th year and approved by Admin | Code audit confirmed in `AppContext.register()` | PASS | None | None |
| T19 | Login/Register submit timer cleanup | Pending `setTimeout` cleared on unmount/resubmit | `submitTimerRef` with `useEffect` cleanup verified | PASS | Uncleaned `window.setTimeout` on submit | Added `submitTimerRef` cleanup in `src/pages/AuthPages.tsx` |
| T20 | No passwords persisted in `localStorage` | `localStorage` never contains passwords or auth secrets | Static scan confirmed only `rc_local_preview_store_v2` (no password fields) and `rc_theme_preference`; passwords stay in-memory in `localAuthStore.ts` | PASS | None | None |
| T21 | Auth screens interactive browser test | Login, Register, Forgot Password, Pending Approval operate cleanly in browser | Chrome remote debugging unavailable | NOT TESTED | Automated browser connection unavailable | None |
| T22 | Real auth & password reset email delivery | Supabase Auth + email reset links | Backend not implemented yet (out of scope) | NOT TESTED | Awaiting backend integration | None |

### 5. Attendance Interfaces

| ID | Test Name | Expected Result | Actual Result | Status | Issue Found | Fix Applied |
|---|---|---|---|---|---|---|
| T23 | Geofence radius + IST hours + enabled check | Checks `Asia/Kolkata` window, `enabled` flag, and Haversine radius | Unit test passed (`12:56 PM IST` open, `20:30 IST` closed, disabled blocks check-in) | PASS | None | None |
| T24 | Duplicate daily attendance prevention | Member cannot create two records on the same date | Unit test passed (`wasDuplicate: true`, length stays 1) | PASS | None | None |
| T25 | No continuous GPS tracking | Zero `watchPosition` calls in codebase | Static scan confirmed zero calls (comment only) | PASS | None | None |
| T26 | No bulk `Mark All Present` control | Zero occurrences of `Mark All Present` | Static scan confirmed 0 matches | PASS | None | None |
| T27 | Transparent preview notice on Mark Attendance | Clearly states server-side geofence & Google Sheets await backend | Notice updated and verified in `src/pages/MarkAttendancePage.tsx` | PASS | Generic preview wording didn't call out server-side geofence | Clarified notice in `src/pages/MarkAttendancePage.tsx` |
| T28 | Real on-site GPS permission & geofence verification | Browser & Android GPS resolve accurate coordinates verified server-side | Requires physical device/browser + future backend | NOT TESTED | Backend geofence endpoint not built | None |

### 6. All Buttons and Navigation

| ID | Test Name | Expected Result | Actual Result | Status | Issue Found | Fix Applied |
|---|---|---|---|---|---|---|
| T29 | Served route HTTP 200 check | All 9 routes return HTTP 200 with SPA `index.html` | Node `fetch` probe against `vite preview` returned HTTP 200 (`1443` bytes) for `/`, `/overview`, `/export`, `/people`, `/manual`, `/configuration`, `/mark`, `/account`, `/settings` | PASS | None | None |
| T30 | Exact role sidebars & zero duplicate controls | Admin = 7 items, Member = 5 items; no repeated `ThemeToggle`, `AccountMenu`, or Logout | Static scan confirmed `AccountMenu` removed, `ThemeToggle` only on `AuthPages` (signed out), theme/logout solely in `Settings` | PASS | None | None |
| T31 | Mobile drawer background scroll lock | Opening drawer locks `document.body.style.overflow` and restores on close | Code audit confirmed `useEffect` lock/restore in `src/components/layout/AppShell.tsx` | PASS | Prior pass lacked body scroll lock | Added in previous QA fix pass |
| T32 | Interactive click-test of every visible button/modal/filter | Every control executes a meaningful action | Chrome remote debugging unavailable | NOT TESTED | Automated browser connection unavailable | None |
| T33 | Browser Back/Forward + Admin guard redirect test | History navigation works cleanly and unauthorized Admin URLs redirect | Chrome remote debugging unavailable | NOT TESTED | Automated browser connection unavailable | None |

### 7. Light, Dark and System Themes

| ID | Test Name | Expected Result | Actual Result | Status | Issue Found | Fix Applied |
|---|---|---|---|---|---|---|
| T34 | Dark-theme solid status button contrast | Dark text on light green/salmon/amber fills in Dark mode | `--status-on-solid` (`#ffffff` light / `#0f1414` dark) verified in `themes.css`, `components.css`, `pages.css` | PASS | Previously hardcoded `#fff` had poor dark-theme contrast | Added `--status-on-solid` token in prior QA fix pass |
| T35 | Theme persistence & System listener | Persists `rc_theme_preference` in `localStorage` and listens to `prefers-color-scheme` | Code audit confirmed in `ThemeContext.tsx` and `index.html` pre-paint script | PASS | None | None |
| T36 | Live visual inspection of Light & Dark themes | Every page renders beige/crimson/ivory (Light) and charcoal/teal (Dark) cleanly | Chrome remote debugging unavailable | NOT TESTED | Automated browser connection unavailable | None |
| T37 | Live Recharts tooltip & theme transition check | Charts/tooltips animate and remain legible across theme toggles | Chrome remote debugging unavailable | NOT TESTED | Automated browser connection unavailable | None |

### 8. Responsive Desktop and Mobile Testing

| ID | Test Name | Expected Result | Actual Result | Status | Issue Found | Fix Applied |
|---|---|---|---|---|---|---|
| T38 | Root horizontal overflow guards | `overflow-x: hidden` prevents page-level horizontal scroll | Verified on `body`, `.app-shell`, and `.auth-shell` | PASS | None | Added in prior QA fix pass |
| T39 | Breakpoint cascade ordering | Narrower media queries placed after wider ones | Verified `1240px` → `1120px` → `1100px` → `900px` → `820px` → `600px` → `520px` → `440px` | PASS | Previously `440px` appeared before `600px` | Reordered in `src/styles/layout.css` |
| T40 | Recharts narrow-mobile Y-axis sizing | Explicit `width={40}` and `left: 0` prevent `100%` clipping | Verified in `src/components/ui/AttendanceChart.tsx` | PASS | Previously `left: -12` risked clipping on 360px phones | Fixed in prior QA fix pass |
| T41 | Live desktop viewport inspection (`1920`, `1440`, `1366`, `1024px`) | Balanced spacing, zero overlap or clipped controls | Chrome remote debugging unavailable | NOT TESTED | Automated browser connection unavailable | None |
| T42 | Live mobile viewport inspection (`430`, `390`, `375`, `360px`) | Zero horizontal overflow, readable tables/cards, touch targets | Chrome remote debugging unavailable | NOT TESTED | Automated browser connection unavailable | None |
| T43 | Live mobile hamburger drawer animation & touch | Smooth slide, backdrop closes drawer, nav click closes drawer | Chrome remote debugging unavailable | NOT TESTED | Automated browser connection unavailable | None |

### 9. Centralized CSS Customization

| ID | Test Name | Expected Result | Actual Result | Status | Issue Found | Fix Applied |
|---|---|---|---|---|---|---|
| T44 | Dedicated commented token files | `design-tokens.css`, `themes.css`, `typography.css` exist with explanatory comments | Created and verified; imported in strict cascade order in `src/main.tsx` | PASS | Previously combined in `tokens.css` & `base.css` | Refactored into `design-tokens.css`, `themes.css`, `typography.css` |
| T45 | No duplicate/superseded stylesheets | `tokens.css` & `base.css` removed; zero stale imports | Deleted both files; static scan found only a comment referencing `design-tokens.css` | PASS | None | Removed old files |
| T46 | No hardcoded hex colours outside `themes.css` | All colour values centralized in `themes.css` | Static regex scan across all CSS returned zero hex colours outside `themes.css` | PASS | None | None |
| T47 | Component & layout tokens wired | Buttons, inputs, cards, avatars, modals, z-index use variables | Updated `components.css` and `layout.css`; build succeeded | PASS | Hardcoded px heights/radii/z-index values | Replaced with variables from `design-tokens.css` |

### 10. Mock Data and API Readiness

| ID | Test Name | Expected Result | Actual Result | Status | Issue Found | Fix Applied |
|---|---|---|---|---|---|---|
| T48 | Clean backend service contracts | Typed interfaces for Auth, Attendance, Members, Dashboard, Export, Config + `AsyncState<T>` | Created `src/services/contracts.ts` and barrel `src/services/index.ts` | PASS | Formal interface contracts were absent | Created `contracts.ts` and `index.ts` |
| T49 | Zero exposed secrets or API keys | No `AIza`, private keys, client secrets, or service-account JSON in `src/` | Static scan returned 0 matches | PASS | None | None |
| T50 | Mother Spreadsheet A–H schema | `name | roll | branch | year | date | time | method | status` with `P/A/L` | Unit test passed against exact projection | PASS | None | None |
| T51 | Live Supabase Auth + PostgreSQL connection | Backend persists users, roles, config, and logs | Not implemented yet (out of scope for frontend QA) | NOT TESTED | Backend not started | None |
| T52 | Live Google Sheets Mother Spreadsheet sync | Backend reads/writes permanent Mother Sheet safely | Not implemented yet (out of scope for frontend QA) | NOT TESTED | Backend not started | None |

### 11. Console and Runtime Errors

| ID | Test Name | Expected Result | Actual Result | Status | Issue Found | Fix Applied |
|---|---|---|---|---|---|---|
| T53 | Toast timer cleanup | Dismiss/unmount cancels active timeouts | `timersRef` (`Map<string, number>`) with cleanup on dismiss and unmount | PASS | Uncancelled `window.setTimeout` handles | Updated `src/context/ToastContext.tsx` |
| T54 | Clean production code (no debug logs/TODOs) | Zero `console.log`, `TODO`, `FIXME` in `src/` | Static scan confirmed 0 matches | PASS | None | None |
| T55 | Live browser console error/warning capture | 0 runtime errors or React warnings across all pages | Chrome remote debugging unavailable | NOT TESTED | Automated browser connection unavailable | None |

### 12. Production Build

| ID | Test Name | Expected Result | Actual Result | Status | Issue Found | Fix Applied |
|---|---|---|---|---|---|---|
| T56 | `npm run build` (`tsc -b && vite build`) | Exit code 0 with zero errors | Built `2252` modules cleanly in `11.26s` | PASS | None | None |
| T57 | Emitted `dist/` assets & HTTP serving | All files exist and serve HTTP 200 with exact sizes | `index.html` (`1445 B`), `index-LH7Rb0bk.css` (`42854 B`), `index-VCPhNJ_4.js` (`1148125 B`), `location-button-CBrKKkI5.js` (`242755 B`), `web-BXn23655.js` (`2425 B`); served HTTP 200 | PASS | None | None |
| T58 | Vite chunk size warning (<= 500 kB) | No chunk exceeds 500 kB after minification | **Warning:** `index-VCPhNJ_4.js` is `1,148.13 kB` minified (`344.50 kB` gzipped) | FAIL | Static imports of `recharts` and `xlsx` create one large main chunk (non-blocking) | Documented — defer dynamic `import('xlsx')` / route lazy-loading to optimization step |
| T59 | Preview server SPA fallback routing | Deep links return `index.html` (HTTP 200) | Verified all 9 routes return HTTP 200 (`1443 B`) | PASS | None | None |

### 13. Capacitor and Android Readiness

| ID | Test Name | Expected Result | Actual Result | Status | Issue Found | Fix Applied |
|---|---|---|---|---|---|---|
| T60 | `capacitor.config.ts` configuration | Valid `appId`, `appName`, `webDir: 'dist'`, `androidScheme: 'https'` | Verified `edu.robotics.attendance`, `Robotics Club Attendance`, `dist`, `https` | PASS | None | None |
| T61 | `npx cap copy android` | Latest `dist/` copied to `android/app/src/main/assets/public` | Succeeded in `65.81ms` (harmless sandbox `EPERM` on Capacitor telemetry path at exit) | PASS | None | None |
| T62 | `npx cap ls` plugin detection | `@capacitor/geolocation` detected for Android | Reported `1 Capacitor plugin for android: @capacitor/geolocation@9.0.1` | PASS | None | None |
| T63 | `AndroidManifest.xml` location permissions | Foreground `COARSE` + `FINE` only; no `ACCESS_BACKGROUND_LOCATION` | Verified in `android/app/src/main/AndroidManifest.xml` | PASS | None | None |
| T64 | Android APK / AAB build & device test | Gradle builds APK/AAB and runs on Android device | Java JDK and Android SDK (`ANDROID_HOME` / `ANDROID_SDK_ROOT`) are not installed on this machine | NOT TESTED | Missing Android build toolchain on host | None (build via Android Studio: `npm run cap:android`) |

---

### 14. Remaining Bugs and Limitations

1. **Bundle size warning (T58 — FAIL, non-blocking):** `dist/assets/index-VCPhNJ_4.js` is `1,148.13 kB` (`344.50 kB` gzipped) because `recharts` and `xlsx` are imported statically. App compiles and serves cleanly; lazy-loading `AttendanceExportPage` / dynamic `import('xlsx')` will clear the warning.
2. **No automated live browser QA performed:** Chrome remote debugging (`DevToolsActivePort`) was unavailable on this machine, so visual layout checks at `1920px`–`360px`, hover/modal click-throughs, theme switching visually, and live console warnings remain `NOT TESTED`. Run `npm run dev` to inspect directly before committing.
3. **No Android APK/AAB build performed:** Java JDK and Android SDK are not installed here. Open `android/` in Android Studio (`npm run cap:android`) to compile and test on a real device.
4. **No ESLint configuration:** Only TypeScript strict checks (`tsc -b --noEmit`) and Node unit tests (`npm test`) run automatically.
5. **Temporary preview data still present (by design until backend is built):**
   - `src/data/seedData.ts` — deterministic preview accounts and 45 days of attendance + 2 sample corrections.
   - `src/services/localAuthStore.ts` — in-memory dev credential store (`Password@123`, zero `localStorage` storage).
   - `src/services/storageService.ts` — persists non-sensitive preview state under `rc_local_preview_store_v2`.
   - `src/config/clubConfig.ts` — placeholder lab coordinates (`26.8467, 75.809`, `120 m`) awaiting on-site verification.
6. **Production SPA fallback required:** When deploying `dist/` to a static host (Vercel, Netlify, Nginx, etc.), configure `/* -> /index.html` so hard refreshes on `/overview`, `/export`, `/manual`, `/configuration`, etc. succeed.

---

## Summary Totals

| Status | Count |
|---|---:|
| **PASS** | **44** |
| **FAIL** | **1** (T58 — non-blocking chunk size warning) |
| **NOT TESTED** | **19** |
| **TOTAL** | **64** |

### Critical Issues Remaining
- **0 critical runtime/build blockers.**
- **Action required before sign-off:** Run a quick manual browser walkthrough (`npm run dev`) across Light/Dark themes and `360px`–`1920px` widths to close out the `NOT TESTED` UI items (T09, T11, T14, T21, T32, T33, T36, T37, T41–T43, T55).

---

## Files Created & Modified in This QA Pass

**Created:**
- `src/styles/design-tokens.css`
- `src/styles/themes.css`
- `src/styles/typography.css`
- `src/services/contracts.ts`
- `src/services/index.ts`
- `FRONTEND_QA_REPORT.md`

**Modified:**
- `src/main.tsx`
- `src/styles/components.css`
- `src/styles/layout.css`
- `src/context/ToastContext.tsx`
- `src/pages/AuthPages.tsx`
- `src/pages/MarkAttendancePage.tsx`
- `src/services/apiClient.ts`

**Removed (superseded):**
- `src/styles/tokens.css`
- `src/styles/base.css`

---

## Exact Instructions for Manually Changing Fonts, Colours & Sizes

### 1. Changing Colours (Light & Dark Themes)
Open **`src/styles/themes.css`**:
- For **Light Theme**, edit variables inside `[data-theme='light'] { ... }` (lines 12–73).
- For **Dark Theme**, edit variables inside `[data-theme='dark'] { ... }` (lines 79–139).

| What you want to change | Variable name |
|---|---|
| Main page background | `--bg-primary` |
| Sidebar & mobile header background | `--bg-secondary` |
| Card / modal / popover background | `--bg-card` |
| Sub-card / table header / callout background | `--bg-card-muted` |
| Input & dropdown background | `--bg-input` |
| Primary brand accent (buttons, active nav, chart line) | `--accent`, `--accent-hover`, `--accent-active` |
| Text colour placed ON `--accent` buttons | `--accent-contrast` |
| Headings & main text | `--text-primary` |
| Descriptions & secondary labels | `--text-secondary` |
| Hints, timestamps, subtle labels | `--text-muted` |
| Card & input borders | `--border`, `--border-strong` |
| Present / Absent / Leave / Pending colours | `--status-present`, `--status-absent`, `--status-leave`, `--status-pending` |
| Text placed ON solid P/A/L buttons | `--status-on-solid` |

### 2. Changing Fonts
1. Open **`src/styles/design-tokens.css`**.
2. Edit `--font-sans` (primary UI font) or `--font-mono` (code snippets).
3. If switching to a different Google Font, update the `<link href="https://fonts.googleapis.com/...">` tag in **`index.html`**.

### 3. Changing Font Sizes, Dimensions, Spacing & Radii
Open **`src/styles/design-tokens.css`**:

| What you want to change | Variable name | Current default |
|---|---|---|
| Base rem scale | `--font-size-root` | `16px` |
| Page title (`<h1>`) | `--font-size-h1` / `--font-size-h1-mobile` | `1.5rem` / `1.32rem` |
| Section heading (`<h2>`) | `--font-size-h2` | `1.125rem` |
| Card subheading (`<h3>`) | `--font-size-h3` | `0.96875rem` |
| Body text | `--font-size-body` | `0.9375rem` |
| KPI stat numbers | `--font-size-stat` | `1.65rem` |
| Button heights | `--btn-height-sm`, `--btn-height`, `--btn-height-lg` | `32px`, `38px`, `44px` |
| Input & select height | `--input-height` | `38px` |
| Card padding | `--card-padding`, `--card-padding-mobile` | `20px`, `16px` |
| Corner roundness | `--card-radius`, `--btn-radius`, `--input-radius` | `14px`, `10px`, `10px` |
| Sidebar width | `--sidebar-width` | `248px` |
| Mobile header height | `--mobile-header-height` | `60px` |
| Main content max width | `--content-max-width` | `1340px` |

After saving any CSS edit:
- In development (`npm run dev`), Vite hot-reloads changes immediately.
- For production / Android, run `npm run build` (and `npx cap copy android` for Android).

---

*Backend development has NOT been started. Review this report before proceeding to Supabase Auth, PostgreSQL, server-side geofence validation, and Google Sheets Mother Spreadsheet integration.*
