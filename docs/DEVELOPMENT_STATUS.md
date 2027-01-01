# Development Status

> Last updated: **2026-11-20**: full-platform walkthrough (§9h) and detailed functional pass (§9i). Earlier: **2026-11-16**: owner decisions applied (K2-K4, K8, K9, items 5-7, S2, Render, demo data); see §9f.
> Phase 2A: §9b and `docs/IMPROVEMENT_ROADMAP.md`.
> Update this file after every task (see CLAUDE.md §15).

## 1. Current phase

- Feature development phases 0–12 are marked COMPLETED in `docs/implementation/MASTER_PROGRESS.md`.
- The repository is mid-way through an **architecture/UI-UX refactor** on branch
  `frontend-architecture-uiux-audit`: ~140 uncommitted files (modified + untracked), including
  new backend repositories, extracted services, new frontend `components/{ui,finance,platform,layout}`,
  `loading.tsx` skeletons, and a `lib/ → api/ contexts/ utils/ locales/` reorganisation.
- **Next planned phase: controlled restructuring** — awaiting owner approval (not started).

## 2. Verification baseline (run 2026-11-14 on the working tree)

| Check                                     | Result                                                                                                                                                                                            |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@academy/shared` build + test            | ✅ 27/27 tests                                                                                                                                                                                    |
| `@academy/database` build                 | ✅                                                                                                                                                                                                |
| `@academy/database` test                  | ❌ 3/6 failing — `src/tenant-transaction.test.ts` expects separate `set_config` calls; the (uncommitted) implementation now batches them into one statement. Tests are stale, behavior is intact. |
| `@academy/api` test                       | ✅ 227/227 tests (22 files)                                                                                                                                                                       |
| `@academy/api` typecheck                  | ✅ 0 errors                                                                                                                                                                                       |
| `@academy/web` test                       | ✅ 84/84 tests (12 files)                                                                                                                                                                         |
| `@academy/web` typecheck                  | ✅ 0 errors                                                                                                                                                                                       |
| lint, format:check, build, SQL tests, E2E | ⏳ not run in this baseline                                                                                                                                                                       |

## 3. Completed (implemented in code)

Academy registration & platform approval · JWT/refresh-rotation auth, OTP reset, email verification ·
staff invitations & coach delegation · branches (archive + impact) · players & guardians (sensitive-field
gates, QR cards, safe archive) · player join requests with auto-provisioning · enrollments & transfers ·
training groups/coaches/members/schedules · attendance (manual, bulk, session QR, card scan with
lateness, offline sync, corrections, events, reports) · evaluations (templates, scoring, profile,
rankings) · academy finance (plans, subscriptions, payments, reversals, expenses with approval,
cashier closing, dashboard) · player & guardian portals · notifications · transactional email
(Resend/SMTP/dev) · platform console (academies, users, plans, announcements, audit, security,
applications, governance, storage) · bilingual UI (ar/en, RTL/LTR) · PWA/offline · CI pipeline ·
Docker/VPS/self-host deployment assets.

## 4. Incomplete / in-progress

| Item                    | Evidence                                                                                                                                                                  |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repository layer        | `backend/src/modules/database/repositories/*` registered in `DatabaseModule` but **no service uses them**.                                                                |
| Service extraction      | `AttendanceRosterService`, `FinancePlansService`, `PlatformMetricsService` are injected `@Optional()`; the original methods keep full fallback copies → duplicated logic. |
| Frontend reorganisation | `src/lib/*` are 2-line re-export shims; `src/lib/i18n/translations.ts` is a **byte-identical duplicate** of `src/locales/translations.ts`.                                |
| `AuthGuard` component   | `frontend/src/components/layout/AuthGuard.tsx` exists, unused; every page re-implements auth redirects.                                                                   |
| SaaS plan limits        | Only `maxPlayers` is enforced, and only on join-request approval (`players.service.ts:1135`). `maxBranches`, `maxCoaches`, and manual player creation are not limited.    |
| SaaS invoices           | `saas_invoices` table/model exists; no service creates or updates invoices.                                                                                               |
| Support access          | Records an audit entry only; no actual read-only support session mechanism.                                                                                               |
| Background jobs         | BullMQ mentioned in README "later"; emails are sent inline.                                                                                                               |

## 5. Known issues (verified in code — not yet fixed)

Severity is an engineering estimate; none of these were changed.

| #   | Sev                       | Issue                                                                                                                                                                                                                                                  | Location                                                                                                             |
| --- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| K1  | ✅ Fixed `1e31a60` (3A.1) | **OTP reset brute-force guard is ineffective**: the attempt counter key is the hash of the _submitted_ code, so every wrong guess uses a new key; reset accepts the 6-digit code without the email, so any pending reset in the system can be guessed. | `backend/src/modules/auth/auth.service.ts:570`, `packages/shared/src/schemas/auth.ts:75`                             |
| K2  | ✅ Fixed `a38429b`        | **Committed data dump** with 29 users incl. `passwordHash` and token columns, tenants, players.                                                                                                                                                        | `packages/database/backup_pre_migration_coach_delegation.json` (tracked in git)                                      |
| K3  | ✅ Fixed `0d5c62f`        | **Suspended academies keep working**: `TenantGuard` and login never check `tenant.status`; plain suspension does not revoke sessions (only Owner archive does).                                                                                        | `backend/src/modules/auth/guards/tenant.guard.ts`, `platform.service.ts:252`                                         |
| K4  | ✅ Fixed `cd184d0`        | **Currency hard-coded to `SAR`** on payments and expenses (and across finance UI), while tenants, plans and settings default to `EGP`.                                                                                                                 | `finance.service.ts:440, 512, 834`; `frontend/src/components/finance/*`, `app/finance/page.tsx`, `app/attendance/**` |
| K5  | ✅ Fixed `5110e57` (3A.2) | **Storage maintenance cannot purge audit logs**: `auditLog.deleteMany` hits the append-only trigger → the whole maintenance transaction (incl. token purge) fails when old logs exist.                                                                 | `platform.service.ts:2078` vs migration `20261016000100_audit_log_append_only`                                       |
| K6  | ✅ Fixed (§9e)            | **Public join requests never link the applicant**: `POST /portal/player-join-requests` has no JWT guard, so `@CurrentUser('id')` is always undefined → `applicantUserId` null → no applicant notifications, no login gating for players.               | `backend/src/modules/portal/portal.controller.ts:75`                                                                 |
| K7  | ✅ Fixed `f1ddeca` (F22)  | **National ID leaks in player list** to every `players.read` role (COACH, VIEWER, ACCOUNTANT); detail view masks it.                                                                                                                                   | `players.service.ts:156` vs `:263`                                                                                   |
| K8  | ✅ Fixed `af61196`        | **Cashier close requires only `session_expenses.read`** (granted to RECEPTIONIST, COACH, VIEWER).                                                                                                                                                      | `finance.controller.ts:171-172`                                                                                      |
| K9  | ✅ Fixed `ee1eebd`        | Join-request approval may **merge different children with the same first+last name** into one player; defaults gender MALE / DOB 2012-01-01 when unknown.                                                                                              | `players.service.ts` (`reviewPlayerJoinRequest`)                                                                     |
| K10 | Low                       | Invitation API response returns the raw invitation token to the inviter.                                                                                                                                                                               | `tenancy.service.ts:246`                                                                                             |
| K11 | ✅ Fixed `e25d30f`        | Receipt/expense numbers use `Math.random()` 4 digits (`REC-YYYY-####`) — collisions likely at volume; no uniqueness constraint.                                                                                                                        | `finance.service.ts:426, 823`                                                                                        |
| K12 | ✅ Fixed `e25d30f`        | Payment receipt email is sent (with retries) **inside** the DB transaction, holding the transaction open.                                                                                                                                              | `finance.service.ts:506`                                                                                             |
| K13 | ✅ Fixed `1e31a60` (3A.1) | `changePassword` does not revoke other refresh tokens (reset does).                                                                                                                                                                                    | `auth.service.ts` (`changePassword`)                                                                                 |
| K14 | Low                       | Missing space in class list: `bg-(--bg-base)text-(--text-main)` → text colour class not applied.                                                                                                                                                       | `frontend/src/components/layout/AppShell.tsx:22`                                                                     |
| K15 | ✅ Fixed `b33d68f`        | Stale tests in `packages/database/src/tenant-transaction.test.ts` (see §9b).                                                                                                                                                                           |                                                                                                                      |
| K16 | ✅ Fixed `e25d30f`        | Monetary amounts stored as `Float` (double) — rounding risk for ledger sums.                                                                                                                                                                           | `schema.prisma` (finance models)                                                                                     |

## 6. Documentation vs implementation discrepancies

| Doc                                       | Says                                                                                                                                                                                                                                      | Code does                                                                                                                                                      |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/security/ROLE_PERMISSION_MATRIX.md` | 18 cells differ, e.g. COACH `attendance.mark` ✅, MANAGER `players.delete` ✅, RECEPTIONIST/COACH/ACCOUNTANT/VIEWER `staff.read` ✅, VIEWER `evaluations.read` ✅, BRANCH_MANAGER `session_expenses.approve` ❌, VIEWER `reports.read` ❌ | See `ROLE_PERMISSIONS` table in BUSINESS_LOGIC.md §1.2                                                                                                         |
| `docs/implementation/MASTER_PROGRESS.md`  | Paths `apps/api`, `apps/web`; endpoints `/platform/applications/:id/approve                                                                                                                                                               | reject`                                                                                                                                                        | Paths `backend/`, `frontend/`; endpoint `PATCH | POST /platform/applications/:id/review` |
| `MASTER_PROGRESS.md` Phase 2              | "Removed debug tokens from all public API responses"                                                                                                                                                                                      | `forgot-password` returns `debugOtp` when `NODE_ENV=development`                                                                                               |
| `README.md`                               | Runtime role denied `INSERT` on `tenants`                                                                                                                                                                                                 | Platform approval creates tenants through Prisma under `withPlatformAdminTransaction` — must rely on later grants/policies (not re-verified against a live DB) |
| `README.md`                               | `packages/*-config` "Shared TypeScript / ESLint" and BullMQ                                                                                                                                                                               | Config packages exist; BullMQ not installed                                                                                                                    |

## 7. Open questions (need product-owner decision)

1. ~~**Permissions**~~ Decided 2026-11-16: `ROLE_PERMISSION_MATRIX.md` is the source of truth (§9f).
2. ~~**Currency**~~ Decided 2026-11-16: each academy's own currency (§9f, K4).
3. ~~**Tenant suspension**~~ Decided 2026-11-16: closed for everyone at once (§9f, K3).
4. ~~**Cashier close**~~ Decided 2026-11-16: owner, manager, branch manager, accountant; once (§9f, K8).
5. **Plan limits**: Should `maxBranches`, `maxCoaches` and manual player creation be enforced? What happens on downgrade?
6. ~~**Join requests**: Must applicants be logged in?~~ Decided 2026-11-16: every applicant gets a pending account (§9e).
7. **Coach attendance**: Code forbids coaches from recording attendance (explicit product rule) — confirm, as the role-matrix doc says otherwise.
8. **Platform Owner without Super Admin flag**: frontend checks only `isPlatformSuperAdmin`; backend accepts either. Can an Owner-only account exist? (`scripts/create-superadmin.js` sets both.)
9. **`academy_platform_mysql.sql`** (untracked, 84 KB, MySQL 8 schema + seed): purpose? The stack is PostgreSQL-only.
10. ~~**`backup_pre_migration_coach_delegation.json`**~~ Removed 2026-11-16 (K2), history not rewritten.
11. **Support access**: is a real time-boxed read-only access mechanism required?
12. **SaaS invoices**: manual, automatic, or out of scope?
13. **Audit log retention**: should operational logs be purgeable (conflicts with the append-only trigger)?
14. Remaining items in `docs/architecture/open-requirements.md` (PDPL consent, data residency, MFA, merchant of record…).

## 8. Pending tasks

- [ ] **Owner approval** of the project understanding and of a restructuring plan (blocking).
- [ ] Decide on open questions above (esp. 1–4, 9–10).
- [ ] Commit or otherwise stabilise the ~140 uncommitted working-tree changes before restructuring.
- [ ] Fix stale database tests (K15) so the suite is green before refactors.
- [ ] Run lint, format:check, build and SQL tests to complete the baseline.
- [x] K1 fixed (Phase 3A.1). K2 and K3 fixed 2026-11-16 (§9f).

## 9. Phase 1 (frontend refactor) — analysis baseline, 2026-11-14

Status: **analysis done, target architecture proposed, awaiting approval. No frontend code changed.**

| Check (frontend)                  | Result                                                                                                                                |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm --filter @academy/web lint` | ✅ 0 errors (warnings: Next ESLint plugin not detected; `eslint.config.js` module-type warning)                                       |
| `typecheck`                       | ✅ 0 errors                                                                                                                           |
| `test`                            | ✅ 84/84                                                                                                                              |
| `build` (Next 15.5.28)            | ✅ 36 routes; shared JS 103 kB; largest `/attendance/scanner` 231 kB first load                                                       |
| Prettier check                    | ❌ 91 files differ — ~50 only by CRLF line endings (`core.autocrlf=true` checkout; repo stores LF), **41 with real formatting drift** |

Frontend findings (in addition to K14):

- F1 God-components: 13 pages > 650 lines (`attendance/sessions/[id]` 2,187 lines / 38 `useState`; `attendance/scanner` 1,273; `settings` 1,077; `groups/[id]` 1,074; `players/[id]` 998).
- F2 `api/client.ts` is one 1,472-line file (HTTP core + cache + refresh + tenant header + ~110 endpoint methods).
- F3 Auth/role redirect `useEffect` duplicated in 21 pages; `components/layout/AuthGuard.tsx` unused.
- F4 UI kit underused: 216 raw `<button>`, 120 `<input>`, 39 `<select>` in pages; `Select`, `DataTable`, `PageHeader`, `StatCard`, `FilterBar`, `ErrorState` almost never used.
- F5 Feedback inconsistency: 8 native `confirm()` dialogs; per-page `error/success/message` state alongside `useToast`.
- F6 Duplicates/leftovers: `src/lib/*` re-export shims used only by tests; `src/lib/i18n/translations.ts` identical to `src/locales/translations.ts`; `/auth/accept-invite` and `/scanner` alias routes (intentional redirects — keep).
- F7 Only 4 hooks exist (`useAuth`, `useLocale`, `useTheme`, `useToast`); data-loading/loading/error logic is hand-written per page.
- F8 "Quick QR Check-in Simulator" is rendered inside the production session page (`attendance/sessions/[id]/page.tsx` ~line 1603).
- F9 Currency label hard-coded "SAR/ر.س" in finance/attendance UI (business decision pending — K4).
- Good: no `any`, no XSS sinks except the two static theme/locale init scripts in `app/layout.tsx`; tokens are httpOnly cookies (only user summary + tenant id in `localStorage`); all HTTP goes through the API client.

### Phase 1 progress

| Step                                                                                                                                                                                            | Status                                    | Commit         |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | -------------- |
| 0 — checkpoint of prior WIP (sensitive `academy_platform_mysql.sql` excluded, left untracked)                                                                                                   | ✅                                        | `64c3adc`      |
| 0 — Prettier-only formatting commit (frontend)                                                                                                                                                  | ✅                                        | `0553112`      |
| Fix — restore 258 erased CSS-variable classes on `attendance/sessions/[id]` (damage from `1e77d5a`)                                                                                             | ✅                                        | `402c5df`      |
| 1 — foundation: `config/`, `lib/http/`, `features/<domain>/api.ts`, `api/client.ts` facade, contract test, `ConfirmProvider`/`useConfirm` replacing 8 native `confirm()`, dev-only QR simulator | ✅                                        | `9dcc3ad`      |
| 2 — shell & guards: `resolveAccess` + `useAccessGuard` replace 20 inline guards; `AuthGuard` rebuilt on the same hook; AppShell K14 fixed                                                       | ✅                                        | see change log |
| 3 — auth & public pages (login, register, forgot/reset password, verify email, accept invite, landing) + 8 typo fixes (F12)                                                                     | ✅                                        | see change log |
| F17 notice — join form tells applicants which fields are not submitted/saved (generated from the pending-field list)                                                                            | ✅                                        | `7ce0fac`      |
| 4 — players (`/players`, `/players/new`, `/players/[id]`, `components/player-qr-card.tsx`)                                                                                                      | ✅ awaiting owner review                  | see change log |
| 5–13                                                                                                                                                                                            | pending (awaiting owner review of Step 4) |                |

Step 4 details:

- `features/players/`: `player-permissions.ts` (`players.sensitive.read` / `players.delete` via shared `hasPermission`,
  replacing hard-coded role lists — proven identical for all 7 roles), `player-profile.ts` (transfer validation, update
  payload, bilingual labels), `new-player-form.ts` (create validation + payload, moved verbatim),
  `hooks/usePlayerProfile.ts`, `hooks/usePlayersList.ts`, components `TransferBranchModal`, `EditPlayerModal`,
  `ArchivePlayerModal`. Shared hook `hooks/useDebouncedValue.ts`.
- Bugs fixed: **players list pagination** (clicking Next loaded page 2, then the effect reloaded page 1 — users could
  not leave page 1); list **load failures** were only `console.error`ed (looked like "no players") — now an alert with
  Retry; search fired one request **per keystroke** and branches were re-fetched on every filter change — search now
  debounced 300 ms (still live), branches load once; out-of-order responses ignored; detail page **swallowed load
  errors** (e.g. 403 branch restriction showed only "does not exist") — reason now shown; create page rendered a
  **blank page** while auth loaded — skeleton now.
- i18n: ~40 Arabic-only strings on `/players/[id]` (header, sections, all three modals, archive impact report, back
  link) now bilingual; existing Arabic text unchanged.
- a11y: modals have `role="dialog"`, `aria-modal`, `aria-labelledby`, named close buttons, `label`↔`input` links;
  clear-search button named; alerts use `role="alert"`/`"status"`.
- Errors: players pages and the shared QR card show only API messages (`getErrorMessage`).
- Unchanged: API calls/bodies, validation rules, role rules (QR card manage buttons still follow the previous
  `canViewSensitive` rule), Tailwind tokens/design.

New findings (documented, not changed):

- F21 ✅ **Resolved (backend `f1ddeca` + frontend).** Root cause: `CreatePlayerSchema` had no start-date field and
  `createPlayer` hard-coded `startDate: new Date()`. Added optional `initialEnrollmentStartDate` (YYYY-MM-DD, real
  calendar date — shared `isCalendarDate`) to the contract; the service stores it as the initial
  `player_enrollments.start_date`; omitted → today (previous behaviour). The create form now sends the field it already
  collected. **No migration** (column existed); **non-breaking** (optional field). No range rule was invented — past
  and future dates are accepted, as for enrollment create/transfer (open question: should future/back-dated starts be
  limited?).
- F22 ✅ **Resolved at the API + UI (backend `f1ddeca` + frontend).** Root cause: `listPlayers` returned `nationalId`
  unmasked and searched on it for every role (K7), and `createPlayer` echoed `nationalId`/`medicalNotes` back. Now one
  helper (`players/player-sensitive-data.ts`) decides `players.sensitive.read` for list, detail, create and update; the
  list and create responses return `null` without it, and the list search no longer matches on national ID for those
  roles (closes an existence/enumeration oracle; count and results share the filter). UI: the list hides the line and
  the search placeholder reads "Search name or phone…" for those roles. **Behaviour change (approved):** Accountant,
  Receptionist (and any role without the permission) no longer see or search by national ID in the roster.
- F23 ✅ **Resolved (backend `6efea56`).** Without `players.sensitive.read`, a duplicate national ID on
  `POST /players` or `PATCH /players/:id` now returns a generic `400 VALIDATION_FAILED` ("The player could not be
  saved. Please review the entered details and try again.") instead of `409 "A player with this National ID is already
registered…"`. Actors with the permission keep the specific 409. A concurrent duplicate that slips past the pre-check
  (Prisma `P2002` on `unique_player_national_id_per_tenant`) is mapped to the same responses — previously the global
  filter answered every role with `409 "A record with this tenant_id, national_id already exists"`. The partial unique
  index is unchanged. **Residual (inherent):** the request still _fails_ when the ID exists, so a restricted user who
  tries to create a player can infer a collision from the failure itself; the message no longer confirms it, and it
  is indistinguishable from other validation failures. Fully hiding the signal would require a different product flow
  (e.g. staff review of duplicates) — not implemented.
- F24 ✅ **Resolved (backend `6efea56`).** `PATCH /players/:id` now returns `403` whenever `nationalId` or `medicalNotes`
  is present in the body from an actor without `players.sensitive.read` — checked before any lookup. The previous
  medical-notes rule compared with the stored value, so a caller could confirm a guess (request succeeded only when the
  guess matched); that oracle is closed for both fields. Creating a player with a national ID stays allowed for these
  roles (owner decision). Frontend unchanged (it never sent these fields for restricted roles); a contract test now pins
  that.
- Enrollment start date (owner decision 2026-11-15): keep the calendar-date validation; past, present and future dates
  are allowed; no further restriction without a confirmed business requirement.
- `database/repositories/player.repository.ts` still contains a national-ID search, but no service uses the repository
  layer yet (unused code; to be aligned when repositories are adopted).

Outstanding (unchanged): **real authenticated testing with an actual account**. Step 4 browser checks used an
in-browser mocked API (no backend/DB contact); authentication is **not** considered verified.

Step 3 details:

- New `features/auth/`: `AuthPageLayout`/`AuthPageSuspense`, `AuthCard`/`BackToSignInLink`, `AuthAlert`
  (`role="alert"`/`"status"`), `PasswordVisibilityToggle` (aria-label/pressed/controls), `OtpCodeField`,
  `PasswordField`, `auth-styles.ts`; pure modules `login-form.ts`, `register-form.ts`,
  `password-reset-validation.ts` (rules moved verbatim). Shared hooks `useCooldown`, `useDelayedRedirect`.
- `features/landing/components/PlayerJoinRequestModal.tsx` extracted (landing page 1,280 → ~745 lines); form state
  still survives close/re-open.
- Security: auth/public pages now show only API (`ApiError`) messages; raw runtime error text is never displayed
  (generic localized fallback). Network failures on login keep the "could not connect" message.
- Fixes: delayed `/login` redirect after password reset is cancelled on unmount; 8 missing-space class typos (F12 — resolved);
  forgot-password success alert now uses the shared success colours (text green-300 → #4ADE80, same as other pages).
- Unchanged by request: validation rules, API calls/bodies, `debugOtp` localhost-only display, SAR labels,
  `--brand-surface`, legacy `[var(--x)]` syntax.

New findings (documented, not changed — need owner decision):

- F14 ✅ **Resolved (follow-up commit after Step 3).** `/login` and `/register` now honour `?redirect=` through
  `lib/auth/safe-return-path.ts`: strict allow-list (`/accept-invite`, `/auth/accept-invite`), query preserved, fragment
  dropped; rejects external/protocol-relative URLs, other schemes, backslashes, encoded separators, dot-segments,
  control characters, credentials and > 2048 chars. Invalid/missing → existing default (login: role home; register:
  `/dashboard`). Return path is carried across the login ↔ register links. Tests: 45 unit cases + 21 browser checks.
- F15 Login error mapping checks `code === 'VALIDATION_ERROR'`; the API emits `VALIDATION_FAILED`. Field mapping still
  works via `details.issues`.
- F16 ⏸ **Deferred to the backend phase (owner decision).** The API returns **401** for pending-approval, rejected,
  rate-limited and suspended logins; the login page maps every 401 to "Invalid email or password". Frontend keeps this
  generic behaviour and does not infer account status from a 401. Required work — see §10 "Backend-phase requirements".
- F17 ⏸ **Fields kept; backend support required (owner decision, updated).** The landing "player join" form keeps all
  fields. The API contract accepts only name, email, phone, DOB and guardian name, so the frontend now builds the request
  through `features/landing/player-join-request.ts`, which returns the contract `payload` **and** an explicit
  `pendingBackendSupport` object (gender, jersey number, national ID, emergency contact name, medical notes, guardian
  relationship) — nothing is dropped implicitly, and the pending fields are deliberately not sent (the API would strip
  them). Tests pin both sets and fail if the contract changes. Required work — see §10.
- F19 Invitees have no staff sign-up path: `/accept-invite` → "Create New Account" opens `/register`, which registers an
  **academy** (application `PENDING_REVIEW`). That user's login is then blocked as pending, so they can never accept the
  invitation (acceptance also requires a verified account). Needs a product/backend decision (invite-based sign-up).
- F20 The repository lives in a OneDrive-synced folder. OneDrive converts Next.js runtime cache files
  (`.next/server/route-cache`) into cloud placeholders (reparse points), which makes the next `next build` fail with
  `EINVAL readlink`. Workaround: delete `.next/server/route-cache` (or exclude `.next`/`node_modules` from OneDrive sync,
  or move the repo outside OneDrive).
- F18 `/forgot-password` step 2 only checks password length ≥ 8 while `/reset-password` enforces every strength rule
  (both end at the same backend policy). Kept as-is.

Step 2 details:

- Guard inventory (corrected): **20** page guards, not 21 — `forgot-password`/`reset-password` only redirect to
  `/login` after a successful submit (not access control; untouched). Rules: `authenticated` (10 pages),
  `admin` (5), `admin-or-coach` (2), `no-coach` (2, page-specific toast preserved), `platform-staff` (1).
  Mapping is pinned by `src/lib/auth/page-access-map.test.ts`.
- Equivalence: `src/lib/auth/access-rules.test.ts` compares the new rules with the verbatim legacy page logic over
  600 combinations (6 user kinds × 10 memberships × loading on/off × 5 rules) — identical.
- Only intentional behaviour difference: the hook never `router.push`es to the page already open (previously a
  no-op push, e.g. VIEWER on `/dashboard`) and never repeats the same redirect.
- Browser check (headless Chrome, fresh signed-out profile, production build): all 20 guarded URLs → `/login` with
  no loops (`/platform` keeps its original `/dashboard` → `/login` hop); public pages do not redirect.
- Authenticated, per-role browser checks: **pending** owner-provided test account (rules covered by unit tests).

New findings (documented for the separate cleanup phase, not changed):

- F12 Same missing-space typo as K14 in 8 more places: `bg-(--bg-base)text-(--text-main)` in `app/{accept-invite,landing,offline,register,reset-password,verify-email}/page.tsx`, and `bg-(--bg-base)text-(--text-muted)` twice in `components/platform/CoOwnerTab.tsx`.
- F13 `/evaluations` and `/evaluations/player/[id]` have **no client-side access guard** (only API enforcement). Preserved as-is; adding one is a product decision.

Step 1 verification: typecheck ✅, lint ✅ (0 errors), Prettier ✅, tests ✅ 108/108 (15 files; +24 new),
production build ✅; simulator strings absent from `.next` output (verified by grep); production server smoke test:
all 33 page routes 200, `/`→`/dashboard` and `/scanner`→`/attendance/scanner` 307, `/auth-test` 404;
`/v1/health` proxied to the local API 200. Authenticated end-to-end flow **not verified** — the local DB's demo
account password differs from the seed default; needs a test account from the owner.

New findings during Phase 1:

- F10 `--brand-surface` CSS variable is used (`attendance/sessions/[id]`, `components/finance/PlansTab.tsx`) but never defined in `globals.css` → transparent background. Pre-existing; not changed.
- F11 Many files still use the legacy `[var(--x)]` Tailwind syntax (editor suggests `(--x)`); both work in Tailwind v4. Not changed (cosmetic, high churn).
- Rule for dev-only UI: guard with inline `process.env.NODE_ENV === 'development'` at the call site; an imported constant is not folded across modules and ships to production (verified).

## 9b. Code-quality baseline (Phase 2A, 2026-11-15)

The issues recorded during F21–F24 were resolved in Phase 2A. All of them predated that work and came from the
checkpointed WIP `64c3adc`.

| Area                  | Before                                                                                     | After Phase 2A                                                                              | Commit    |
| --------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- | --------- |
| Database tests        | 3 of 6 failing (K15)                                                                       | 6/6; the tests assert the single batched `set_config` statement and bound parameters        | `b33d68f` |
| Backend lint errors   | 2 (`consistent-type-imports`)                                                              | 0                                                                                           | `4bb0699` |
| Backend lint warnings | 104 `no-explicit-any`                                                                      | 99; the rest are typed module by module when touched (no suppression)                       | `6f7277b` |
| Prettier              | 28 files with real drift                                                                   | 0 (`pnpm format:check` passes)                                                              | `4bb0699` |
| Line endings          | `core.autocrlf=true` produced CRLF checkouts, so Prettier failed on Windows                | `.gitattributes` `* text=auto eol=lf`                                                       | `ace1bd6` |
| Build side effect     | every local `next build` rewrote the tracked `version.json`                                | regenerated only for release builds (CI, deploy, release sync, `SPORTEXUS_STAMP_VERSION=1`) | `25ecbba` |
| Dead shims            | 9 re-export shims and a duplicate `translations.ts` in `frontend/src/lib` (F6)             | removed; tests moved next to their modules                                                  | `ab3a599` |
| ESLint config         | `MODULE_TYPELESS_PACKAGE_JSON` warning on every lint run                                   | `eslint.config.mjs`                                                                         | `4e00569` |
| Duplicated logic      | `@Optional()` fallback copies of three extracted services; tests exercised only the copies | removed; required injection; tests use the real services                                    | `6f7277b` |
| CI                    | Linux only                                                                                 | added a `quality-windows` job                                                               | `fea097a` |

Phase 2A completion (owner-approved follow-ups, 2026-11-15):

| Item                                      | Resolution                                                                                                                                                                                                                                                                                                                                 | Commit                          |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------- |
| Windows Prisma DLL lock                   | `prisma generate` removed from `@academy/database` `build`, which now verifies the generated client matches the schema (`scripts/check-prisma-client.cjs`). Generation is explicit in root `build`/`build:backend`/`dev`, CI, both Dockerfiles and `render.yaml`. Root lint, typecheck and test now pass while the dev API runs.           | `9a10f1f`                       |
| `prisma generate` required `DATABASE_URL` | `prisma.config.ts` used strict `env()`, so Docker image builds (no database URL at build time) and fresh checkouts failed since `64c3adc`. The URL is now passed only when set.                                                                                                                                                            | `478e31a`                       |
| Test files not type-checked               | Backend (110 hidden errors), frontend (31), shared (1): `tsconfig.json` includes tests, `tsconfig.build.json` excludes them from builds. The database package's tests were type-checked but compiled into `dist`; now excluded. Two vacuous assertions replaced with real ones.                                                            | `16cdd9e`, `5ae3ce6`, `0504aa3` |
| Next.js ESLint rules                      | `@next/eslint-plugin-next@15.5.28` (matches `next`), `recommended` + `core-web-vitals`. 0 errors, 3 warnings left for Phase 4.                                                                                                                                                                                                             | `7321c74`                       |
| Node.js version                           | Standardised on Node 22 LTS: `engines` `^22.0.0`, `.nvmrc`, CI, Dockerfiles, Render `NODE_VERSION`, docs.                                                                                                                                                                                                                                  | `d192a43`                       |
| Phantom dependencies                      | `express` (imported at runtime by `backend/src/main.ts`) and `dotenv` (`prisma.config.ts`) were never declared and resolved only through hoisted copies. A pnpm relink pruned `express` and the API stopped starting. Both are declared at the versions already in the lockfile; a scan of all packages finds no other undeclared imports. | `9de0902`                       |

Still open (reported, not changed):

- **OneDrive and `.next`:** besides `.next/server/route-cache` (F20), OneDrive also turned `.next/static` files into
  placeholders (`EINVAL readlink` during `next build`). Workaround: delete `frontend/.next` before building. Lasting fix:
  exclude `frontend/.next` and `node_modules` from OneDrive sync, or move the repository out of OneDrive.

- **Next.js lint warnings:** `app/layout.tsx` loads Google Fonts with `<link>` (`no-page-custom-font`, use
  `next/font`); `components/player-qr-card.tsx` uses `<img>` twice (`no-img-element`). Phase 4.
- **Node 22 end of life:** Node 22 is in maintenance LTS until 2027-04-30. Moving to Node 24 or 26 LTS needs a
  separate proposal (base-image change, verification on that version). The local machine runs Node 25 (non-LTS); pnpm
  now warns about it.
- ✅ **I1 (attendance contract drift)**: fixed in `29d6fff`. `RecordAttendanceResult` and `BulkRecordAttendanceResult` are shared types used by the API and the web client; the session page no longer casts.
- **S2, S3, S4:** security findings recorded in `docs/proposals/PHASE_3A_SECURITY.md` §9.

## 9c. Phase 3A.1 security (2026-11-15)

Scope approved by the owner: K1, K13, K13b, S1 and the S5 retirement. S2, S3 and S4 are separate phases (3A.2, 3A.3).
Design: `docs/proposals/PHASE_3A_SECURITY.md` and `PHASE_3A_SECURITY_DETAILS.md`.

| Item      | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Commit    |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| S5        | `POST /platform/applications/public` (anonymous; it filed applications under existing accounts by email) and its unused frontend method removed. Nothing called it.                                                                                                                                                                                                                                                                                                                                                                      | `45624c2` |
| S1        | The Next.js `/v1` proxy strips client-supplied identity headers, derives the client IP from `WEB_TRUSTED_PROXY_HOPS`, and attests it with `INTERNAL_PROXY_SECRET` (at least 32 characters, required in production, server-side only). The API accepts the attested IP only on a constant-time secret match; otherwise it uses Express `trust proxy` (`TRUST_PROXY_HOPS`, default 0). IPv6 rate-limit keys use the /64. Self-host compose no longer ships default JWT and Postgres secrets.                                               | `faa7e69` |
| M1        | Migration `20261116090000_password_reset_link_and_session_version`: `users.password_reset_link_token`, `users.session_version`, `refresh_tokens.session_version`; four SECURITY DEFINER reset functions; `complete_password_reset` re-created. Additive only.                                                                                                                                                                                                                                                                            | `a421c15` |
| K1        | Reset needs either the 6-digit code **with its email**, or the 256-bit link token from the email (URL fragment). Only hashes are stored; 5 minutes; single use; consumption and password update in one statement. 5 wrong codes cancel the code; 10 failures per account per 24 h suspend code entry, while the link keeps working, so an attacker cannot lock the owner out. Request flood limits: 10/h per IP, 60 s cooldown per email (5 min after 3 in an hour), 3 per 15 min per IP and email. One generic error for every failure. | `1e31a60` |
| K13, K13b | Password change, reset, platform "revoke sessions" and suspension bump `users.session_version` (row lock), then revoke refresh tokens. Access tokens carry `sv`; `JwtStrategy` rejects stale versions. Refresh rotation takes `FOR SHARE` on the user row and consumes the token with a conditional update, so a refresh racing a password change can never mint a token for the new version. `change-password` returns fresh cookies for the caller.                                                                                    | `1e31a60` |
| Tests     | Real-PostgreSQL integration tests (`session-concurrency.int.test.ts`, CI step "Integration tests (PostgreSQL)"): two deterministic interleavings, a 50-request stress test, pre-3A tokens, and the reset functions. Mutation-checked: removing `FOR SHARE` or reversing the invalidation order makes them fail.                                                                                                                                                                                                                          | `fb0ccad` |

Neon development database (not production):

- Backup before M1: a CSV logical dump of all 34 tables, with a manifest and a security snapshot, kept in the owner's
  local `academy-db-backups` folder (`neon-dev-pre-M1-20261115-185956`). Restore verified 34/34 tables identical in an
  isolated PostgreSQL 18; the restore copy was then dropped.
- **Baseline exception:** migration `20261104105500_academy_applications_insert_rls` was marked applied with
  `prisma migrate resolve --applied` **without running it**, because its anonymous SELECT policy is the S4 finding. Its
  corrected replacement is M2 (Phase 3A.2). `_prisma_migrations` was not edited directly.
- M1 applied with `prisma migrate deploy`; status up to date (24 migrations).
- Explicit before/after check:
  - policies: 81, unchanged (the earlier "101" was the snapshot's output line count; multi-line policy expressions span
    several lines. The comparison itself was exact);
  - functions: 4 new, and `complete_password_reset` redefined;
  - table grants, triggers and ownership: unchanged;
  - `sportexus_app`: 6 new column grants and 4 new function grants;
  - PUBLIC cannot execute any of the new functions;
  - every pre-existing value in `users` and `refresh_tokens`, compared column by column: identical. Only the new
    columns were added, all at their defaults.
- Rollback note: never drop the `session_version` columns. Dropping them would make invalidated sessions valid again.

Verification (2026-11-15):

| Check                                               | Result                                                                                                                                                                                                                                                                                                                                             |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backend unit tests                                  | ✅ 320                                                                                                                                                                                                                                                                                                                                             |
| Backend integration tests (PostgreSQL 18, isolated) | ✅ 8                                                                                                                                                                                                                                                                                                                                               |
| Shared tests                                        | ✅ 44                                                                                                                                                                                                                                                                                                                                              |
| Frontend tests                                      | ✅ 350/350, three consecutive runs in a clean clone outside OneDrive. In the OneDrive checkout, some component tests fail intermittently ("reading 'useState'" of null) because OneDrive turns `node_modules` files into reparse points. This is environmental (see §9b).                                                                          |
| Lint / typecheck / format                           | ✅ 0 errors (96 backend `no-explicit-any` warnings) / clean / clean                                                                                                                                                                                                                                                                                |
| Build                                               | ✅ `pnpm build`                                                                                                                                                                                                                                                                                                                                    |
| Migrations from scratch, repository SQL suites      | ✅ isolated PostgreSQL 18, no Prisma drift                                                                                                                                                                                                                                                                                                         |
| Runtime against Neon                                | ✅ API ready (Postgres and Redis ok); the production web build proxies `/v1`; reset responses are generic; a code requires the email; the retired route returns 404; forged `X-Forwarded-For` and client-IP headers sent through the proxy do not escape the per-IP limit. The probes' rate-limit keys were deleted from the dev Redis afterwards. |

Open after 3A.1:

- Self-host compose still sets `CORS_ORIGIN='*'` and connects as the admin database user. Both block a production
  start; they belong to S2 and S3.
- S2 needs the owner's exact list of trusted origins per environment.
- S3/S4 (M2, M3, runtime-role switch): SQL review and isolated Neon branch tests come first (Phase 3A.2).

## 9d. Phase 3A.2 (S3, S4, S6): applied (2026-11-16)

Approved by the owner on 2026-11-15 (decisions B1-B8 as recommended; B7: a REJECTED application can no longer be
approved). Design and SQL review: `docs/proposals/PHASE_3A2_SQL_REVIEW.md`.

| Item   | Change                                                                                                                                                                                                                                                                                                                                                                                                                                               | Commit    |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| M2     | `20261117090000_s4_rls_context_functions`: S4 policies and column grants on `academy_applications`; applicant SELECT on join requests; suspended platform admins lose admin RLS; trigger functions pin `search_path`; `append_audit_log`, `create_app_notification`, `list_public_academies`, `submit_player_join_request`, `redeem_portal_claim`; claim codes hashed in place; direct INSERT on audit logs, notifications and join requests revoked | `63cf332` |
| M3     | `20261117100000_s3_runtime_privileges`: S6 (privilege flags, password hash, session version and user deletes closed to the runtime role); `change_own_password`, `platform_create_user`, `platform_set_user_platform_role`, `platform_update_user_security`, `platform_revoke_user_sessions`, `platform_approve_academy_application`, `platform_delete_academy`; one runtime privilege baseline for every runtime role                               | `63cf332` |
| CI     | Runtime role created before migrations; `security-catalog.sql` (read-only catalog assertions) and `phase3a2-boundaries.sql` (122 checks as the runtime role) added; `runtime-role-setup.sql` replaced by `runtime-role-create.sql`                                                                                                                                                                                                                   | `63cf332` |
| API    | Every query path works under the restricted runtime role: audit, notifications, registration, login gating, password change, platform user administration, approval, deletion, portal claims, join requests, public directory; startup guard refuses an RLS-bypassing role in production                                                                                                                                                             | `df4cf89` |
| Deploy | Self-host compose runs the API as `academy_runtime` with a one-shot owner `migrate` service; no committed default runtime password; `CORS_ORIGIN` required. The Prisma CLI prefers `DATABASE_ADMIN_URL`                                                                                                                                                                                                                                              | `6f79f2c` |
| K5     | Storage maintenance purges tokens and retains append-only audit logs instead of aborting                                                                                                                                                                                                                                                                                                                                                             | `5110e57` |

Verification:

| Check                                                                                        | Result                                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backend unit tests                                                                           | ✅ 336                                                                                                                                                                                                                                                                                                                                    |
| Integration tests (real PostgreSQL)                                                          | ✅ 8; the reversed-order mutation of `change_own_password` fails 2 of them, as intended                                                                                                                                                                                                                                                   |
| CI database steps, emulated in order on an isolated PostgreSQL 18                            | ✅ all 7 (including the 4 existing suites)                                                                                                                                                                                                                                                                                                |
| Boundary suite, Neon-like history as `sportexus_app` / fresh history as `academy_runtime_ci` | ✅ 122 / 122                                                                                                                                                                                                                                                                                                                              |
| **Full API running as `sportexus_app`** (synthetic data, HTTP)                               | ✅ 49/49 workflow checks: registration, slug collision, login gating, approval and B7, tenant data, players, claim codes, invitation and reset, public directory, join requests, notifications, password change, session revocation, suspension, platform admin invite, audit trail. **0** permission, RLS or audit errors in the API log |
| Typecheck, lint, format, all package tests                                                   | ✅ (lint: 0 errors)                                                                                                                                                                                                                                                                                                                       |

Neon development database:

- Backup before M2/M3: `neon-dev-pre-M2M3-20261115-221653` (34 tables, 225 rows), restore verified 34/34 identical in an
  isolated PostgreSQL 18, restore copy dropped.
- `prisma migrate deploy` applied M2 and M3; status up to date (26 migrations).
- `security-catalog.sql` on Neon: all 9 sections pass.
- Before/after: data changed only in `_prisma_migrations` (+2 rows); for `sportexus_app` only removals or narrowing
  (audit, notifications, applications, join requests, `users` UPDATE now `name, phone, updated_at`, no DELETE), plus
  EXECUTE on the 13 new functions; triggers and ownership unchanged. Post backup: `neon-dev-post-M2M3-20261115-222115`.
- Smoke test of the API on Neon after the migration (owner connection): ready, public directory, login and reset
  paths OK, no errors; the startup guard warns that the owner role bypasses RLS (allowed outside production).

**Still to do by the owner: switch the dev API to the runtime role.** In `backend/.env`: `DATABASE_URL` = the
`sportexus_app` connection (password set by you in the Neon console), `DATABASE_ADMIN_URL` = the current owner URL
(used only by the Prisma CLI). The app was verified end to end as `sportexus_app` on the isolated model.

Open after 3A.2:

- K6: done in §9e (owner decision 2026-11-16).
- S2: exact trusted origins per environment.
- Residual: `users` readable on every column by the runtime role. (Account links and `must_reset_password`: fixed
  in §9f, items 5 and 6.)

## 9e. K6 join requests: three applicant kinds, pending accounts (2026-11-16)

Owner decisions 2026-11-16: every join request belongs to an account that stays pending until reviewed (player,
guardian and, as before, the academy owner/coach); an existing portal user keeps signing in while a new request is
pending; the three applicant kinds are kept apart in the code, each part commented.

| Area     | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Database | `20261118090000_k6_join_request_accounts`: `"JoinRequesterType"` (PLAYER/GUARDIAN), `player_registration_requests.requester_type` (not updatable), index on `applicant_user_id`; `submit_player_join_request` gains `p_requester_type`, refuses a second player profile (`PLAYER_PROFILE_EXISTS`) and a duplicate pending request (`DUPLICATE_PENDING_REQUEST`); GUARDIAN needs the guardian name                                                                                                                                                                                                                                                                                                                               |
| Database | `20261118100000_portal_user_read_policies`: SELECT-only portal policies on `tenants`, `group_members`, `training_groups`, `group_coaches`, `branches`, `attendance_sessions` (own players / children only). **Bug found by the end-to-end run**: under the restricted runtime role `/portal/player/me` and `/portal/guardian/me` returned 500 (the academy relation was invisible)                                                                                                                                                                                                                                                                                                                                              |
| API      | `POST /portal/player-join-requests`: optional authentication (`OptionalJwtAuthGuard`) + CSRF; anonymous → new pending account + request in one transaction (`applicant-account.ts`, shared with academy registration), 10 new accounts per IP and hour; signed in → linked to the account. `GET /portal/my-join-requests`. Login gating rewritten (`assertApplicantMayLogIn`): new codes `GUARDIAN_PENDING_APPROVAL`, `GUARDIAN_REJECTED`, `JOIN_MORE_INFO_REQUESTED`; existing portal users are no longer gated. Approval links the account (PLAYER → `players.user_id`, GUARDIAN → guardian record), never by name alone; notifications after the commit with `/player` or `/guardian`; more-info e-mail; e-mail HTML escaped |
| API bug  | Login and refresh read `hasPlayerProfile` / `hasGuardianProfile` without an actor context: always false under the restricted role (no portal for players/guardians). Now read under the user's context (`loadPortalAccess`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Web      | Join form: "who is applying" (guardian / player), password + confirmation when not signed in, account note when signed in, clear pending message after submission. Portal pages: "Join requests" card with statuses and a "new join request" button. Staff review list: requester badge. **Login page bug**: every 401 showed "wrong e-mail or password", so pending/rejected applicants (including academy owners) never saw why; the page now maps the account-state codes (part of BR-1, status codes unchanged)                                                                                                                                                                                                             |

Verification:

| Check                                                                     | Result                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit tests                                                                | ✅ api 355 (new: 5 login gating, 6 approval linking, 8 submission), web 360, shared 44, database 10                                                                                                                                                                                                         |
| Integration tests (real PostgreSQL)                                       | ✅ 8 (the stress test needs `connect_timeout` on a cold local server)                                                                                                                                                                                                                                       |
| CI database steps emulated in order                                       | ✅ 8/8, including the new `k6-join-request-boundaries.sql` (21 checks as the runtime role)                                                                                                                                                                                                                  |
| **Full API as `sportexus_app`** (Neon-like history, synthetic data, HTTP) | ✅ **67/67**: the 49 earlier checks plus guardian and player sign-up, pending at login, duplicate e-mail, rollback of a failed request, approval linking, guardian and player portals, signed-in second request, my requests, second player profile refused, rejection. 0 errors or warnings in the API log |
| Typecheck, lint (0 errors), format, build                                 | ✅                                                                                                                                                                                                                                                                                                          |

Neon development database:

- Backup before: `neon-dev-pre-K6-20261116-201613` (34 tables, 228 rows), restore verified 34/34 identical, copy dropped.
- `prisma migrate deploy` applied both migrations (28, up to date); `security-catalog.sql`: all 9 sections pass.
- Before/after: rows changed only in `_prisma_migrations` (+2); `player_registration_requests` content changed only by
  the new column (old rows: PLAYER). `sportexus_app`: + SELECT on `requester_type`, the 6-argument function replaced by the
  7-argument one; nothing else widened. 6 new SELECT-only policies (89 policies in total). Post backup:
  `neon-dev-post-K6-20261116-202134`.
- Smoke test as `sportexus_app` with the owner's real configuration: ready, public directory, `my-join-requests` 401 when
  anonymous; the startup guard reports no RLS bypass.

Still open: K9 (name-only match for requests made before K6; defaults gender MALE / DOB 2012-01-01); a confirmation
e-mail when a join request is received (academy registration has one); BR-1 status codes (401 kept).

## 9f. Owner decisions of 2026-11-16 applied (K2-K4, K8, K9, items 5-7, S2, Render, demo data)

Decisions: wipe the development data and replace it with synthetic Arabic/English data; one repository with independent
web, API and database; a suspended academy is closed for everyone at once (K3); each academy's own currency (K4);
cashier close by management and the accountant only, once (K8); the permission matrix of
`docs/security/ROLE_PERMISSION_MATRIX.md` is the source of truth; remove the committed dump without rewriting history
(K2); deploy web and API on Render (database on Neon).

| Item        | Change                                                                                                                                                                                                                                                                   | Commit    |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------- |
| K2          | Committed dump removed; data dumps ignored                                                                                                                                                                                                                               | `a38429b` |
| RBAC        | `ROLE_PERMISSIONS` = documented matrix (a test parses the doc); `session_cashier.close`; coaches mark attendance / claim expenses for their own sessions only; web menu, navbar, page guards and buttons use one `can()` over the same matrix; VIEWER had no menu at all | `af61196` |
| K8          | Cashier close needs `session_cashier.close`; a closed cashier cannot be closed again                                                                                                                                                                                     | `af61196` |
| K3          | Suspended academy refused on every academy request (TenantGuard), at login and in the portals                                                                                                                                                                            | `0d5c62f` |
| K4          | Money recorded and shown in the academy's currency (`tenantCurrency` on memberships, `useAcademyCurrency`)                                                                                                                                                               | `cd184d0` |
| K9          | Join approval never merges two children by name alone                                                                                                                                                                                                                    | `ee1eebd` |
| 5           | `players.user_id` / `guardians.user_id` writable only by definer functions; `link_join_request_account`                                                                                                                                                                  | `ff3d19d` |
| 6           | `must_reset_password` enforced (403 `PASSWORD_CHANGE_REQUIRED`, account page) and cleared by a trigger on a real password change                                                                                                                                         | `0334632` |
| 3C          | K16 money `numeric(12,2)`; K11 CSPRNG receipt numbers + unique per academy; K12 receipt e-mail after the commit                                                                                                                                                          | `e25d30f` |
| Warnings    | Web lint 0 warnings (next/font, next/image)                                                                                                                                                                                                                              | `0720693` |
| S2 / Render | `render.yaml`: `sportexus-web`, `sportexus-api`, private Key Value; exact `CORS_ORIGIN`; `docs/deployment/RENDER.md`                                                                                                                                                     | `675e36f` |
| Demo data   | `seed-demo.cjs` replaces `seed-local-demo.js`; four leftover debug scripts removed                                                                                                                                                                                       | `06e49b7` |

Migrations added: `20261118110000_account_links_definer_only`, `20261118120000_must_reset_password_cleared`,
`20261118130000_money_numeric`, `20261118140000_unique_receipt_numbers` (32 in total).

Verification:

| Check                                                           | Result                                                                                  |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Unit tests                                                      | ✅ api 366, web 360, shared 44+, database 10                                            |
| Integration tests (real PostgreSQL)                             | ✅ 8                                                                                    |
| CI database steps emulated in order (32 migrations)             | ✅ 9/9, incl. `account-links-boundaries.sql` (13 checks)                                |
| Schema vs migrations drift (`prisma migrate diff`)              | ✅ empty                                                                                |
| Full API as `sportexus_app`, isolated Neon-like database        | ✅ 67/67 workflow checks, 0 log errors                                                  |
| Every web API call has a backend route                          | ✅ 123/123                                                                              |
| Demo data, every role, API as `sportexus_app`                   | ✅ 44/44 on the isolated copy and 44/44 on Neon dev with the owner's real configuration |
| Production web build + proxy + API + Neon (login through `/v1`) | ✅                                                                                      |
| Typecheck, lint (0 errors; web 0 warnings), format, build       | ✅                                                                                      |

Neon development database: backup `neon-dev-pre-wipe-20261116-213233` (34 tables, 230 rows, restore verified 34/34),
the four migrations applied (up to date, 32), all data replaced by the demo seed (18 accounts, 3 academies, 14
players), `security-catalog.sql` all 9 sections pass. Demo credentials: `C:/Users/IT/sportexus-demo-accounts.txt`
(outside the repository).

Not changed (needs a decision or a later phase): BR-1 status codes (401 kept, messages now shown), BR-2 extra join-form
fields, BR-3, the root Windows helper scripts (`*.ps1`, run from the repository root), `academy_platform_mysql.sql`
(now ignored, still on disk), API lint warnings (86, not errors), Phase 5 screens for platform features.

## 9g. Login error and slowness (2026-11-18)

| Problem                                                                | Cause                                                                                                                                                     | Change                                                                                                                                                                                                                                                                                                            |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Login showed "A database constraint or query operation error occurred" | Neon scales to zero after 5 idle minutes; the first request timed out while it woke up (`P1001`), and the API reported every unknown Prisma code as a 400 | P1001/P1002/P1008/P1017/P2024 and `PrismaClientInitializationError` → 503 `DATABASE_UNAVAILABLE`; the login form asks for a retry; Neon URLs carry `connect_timeout=15` (`a599ac6`)                                                                                                                               |
| The API ran as the owner role (BYPASSRLS warning) in development       | `envFilePath` started one directory too high, so `backend/.env` was never read and the root `.env` (owner URL) won                                        | `backend/.env` first, root `.env` as fallback (`a599ac6`)                                                                                                                                                                                                                                                         |
| Login spun for several seconds after the header changed                | The database was in us-east-2 (Ohio): about 190 ms per round trip from Egypt and from the Frankfurt Render services, and a request makes 5-15 round trips | Development database moved to a new Neon project in Frankfurt (aws-eu-central-1): migrations (32), runtime role, demo seed; `security-catalog.sql` 9/9, demo smoke 44/44; requests about 3x faster locally. The old Ohio project is untouched (fallback; its URLs are kept as comments in the local `.env` files) |

Signed out after waiting with two tabs open: when the 15-minute access token expired, every tab refreshed at once with the
same refresh token; the API treats a second use of a rotated token as theft and revokes the whole session family.
Fix: tabs take turns through a Web Locks lock, and a tab that finds a rotation by another tab within 10 s reloads the
session with the shared cookies instead of rotating again (`frontend/src/lib/http/token-refresh.ts`; unit test with two
tabs, plus a real two-tab Chrome run through two expiries). Reuse detection on the API is unchanged. The 401 lines in
the browser console before a refresh are expected (the expired token is rejected, then the request is retried).

First paint and login hand-over (2026-11-18):

- The root layout reads the `NEXT_LOCALE` cookie, so the server renders the chosen language (`<html lang>`, text):
  no Arabic flash in English mode and no browser offer to translate an English page. The layout is therefore dynamic.
- `themeInitScript` / `localeInitScript` had always rendered empty: they were exported from `'use client'` modules and
  the server layout received client references. Moved to `src/lib/preferences/init-scripts.ts` (server-safe).
- `SyncStatus` showed "offline" on every page: Node 21+ has a global `navigator` without `onLine`, read during the
  server render. It now starts online and reads the real state in the browser.
- After a successful login the form is replaced at once by the destination's skeleton (`PostLoginSkeleton`).

Remaining: each request still opens several short transactions (Prisma interactive transaction + `set_config`, nested
`include` = one query per relation). On Render, next to the database, that costs milliseconds; locally about 1 s per
request. Reducing round trips (e.g. Prisma `relationJoins`) is a later optimisation, not started.

## 9h. Full-platform walkthrough and fixes (2026-11-20)

Every role was signed in on the production build (`next start` + `node dist/main.js`, Neon dev data) and every page
opened with Playwright (console errors, failed requests and redirects recorded); then a recorded video tour
(outside the repo). Findings and what was done:

| #   | Finding                                                                                                                                                                                                                                    | Fix                                                                                                                                                                                                                                                                                                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W1  | Guardian portal: "coach guidance for the guardian" was always empty and "View full development radar" opened a staff page; the page called the staff endpoint `GET /evaluations/player/:id`, which answers 400 to a guardian.              | `GET /portal/guardian/me` returns `children[].recentEvaluations` (additive, optional; same fields as the player portal, private coach notes never included, one mapper `toPortalEvaluation` for both portals). Link removed.                                                                                                            |
| W2  | Pages and menus offered things the API refuses (403): attendance reports to branch manager, receptionist, coach, viewer (API needs `reports.read`); `/finance` to coach; `/evaluations` unguarded; `/players/new` to every signed-in user. | Page rules (`page-access-map.test.ts` updated): reports `allOf attendance.read + reports.read`, finance `payments.read`, evaluations and evaluation profile `evaluations.read`, new player `players.create`, attendance hub `attendance.read`. Sidebar, Ctrl+K palette, dashboard and attendance-hub cards follow the same permissions. |
| W3  | Dashboard showed "0" groups/sessions for roles that may not read them (refused requests) and a hard-coded "+12%" player trend.                                                                                                             | Cards and requests only for permitted roles; fake trend removed.                                                                                                                                                                                                                                                                        |
| W4  | Coach workspace title "كابتن كابتن محمد علي" (name already carries the title).                                                                                                                                                             | Title added only when the name has none.                                                                                                                                                                                                                                                                                                |
| W5  | `start-sportexus.ps1` starts the web app in production without `INTERNAL_PROXY_SECRET` / `WEB_TRUSTED_PROXY_HOPS`, so every API call through the web app fails (login impossible).                                                         | The script sets both for the servers it starts (random per-run secret unless one is configured; 1 hop for the tunnel).                                                                                                                                                                                                                  |
| W6  | Data, not code: the Falcons demo academy (seeded SUSPENDED for K3) had been reactivated on 2026-11-18 09:19 (`PLATFORM_ACADEMY_STATUS_UPDATE`), so its owner could sign in.                                                                | Suspended again through the platform console during the recorded tour; K3 blocks the owner as designed.                                                                                                                                                                                                                                 |
| W7  | Arabic pages showed scores reversed ("10 / 8.0") because the fraction followed the RTL direction (guardian, player, evaluations, landing).                                                                                                 | Score fractions are isolated as LTR (`<span dir="ltr">`), 20 places.                                                                                                                                                                                                                                                                    |
| W8  | Auto breadcrumbs linked to `/attendance/sessions` and `/evaluations/player`, which are not pages (404 on prefetch; "player portal" label on an evaluation page).                                                                           | Those prefixes produce no crumb (`NON_PAGE_PREFIXES` in `Topbar.tsx`).                                                                                                                                                                                                                                                                  |

Still open (not changed):

- Typing a forbidden URL directly: the page sends its first request before the guard redirects, so one 403 appears in
  the console (the API refuses, the user is redirected). Fix belongs in a general "don't fetch until allowed" pass.
- `/settings` opens read-looking forms for VIEWER/ACCOUNTANT (saving is refused by the API, `tenant.update`).
- Accountant has `reports.read`, so the API would serve the attendance report; the UI keeps it to roles that also hold
  `attendance.read` (matrix: "no attendance" for the accountant). Confirm if the accountant should see it.
- Demo sessions are dated from the seed day (2026-11-18): "today" lists in quick attendance are empty until reseeded.

## 9i. Detailed functional pass: scanner, notifications, reports, offline, security (2026-11-20)

Driven in a real browser against the production build and the Neon dev data. The scanner was tested with real QR
images through Chromium's fake camera; offline behaviour with the browser set offline. Results: scanner 15/17
(the 2 misses were test timing), quick attendance 7/7, notifications and finance 25/28 (3 were test assumptions),
reports 14/14, security 15/17 (2 explained below), plus an all-page sweep (both languages, 390 px width, accessibility).

| #   | Finding                                                                                                                                                                                                                                                       | Fix (commit)                                                                                                                                 |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **Account takeover on a development-mode API**: forgot-password returned the reset code (`debugOtp`) whenever `NODE_ENV=development`; code + e-mail resets the password. `start-sportexus.ps1` runs such an API behind a public tunnel.                       | Code returned only with `AUTH_EXPOSE_DEBUG_OTP=true` and development (default off) (`14e6b4d`).                                              |
| D2  | Quick attendance offline: marks were queued as scans with a non-UUID id and the player id as card code. The sync batch was rejected (400), the marks were lost, and valid scanner items of the same session were blocked. The page never synced on reconnect. | Separate queue for manual marks (latest status wins, idempotency key), replayed through `POST /attendance/records` on reconnect (`655e055`). |
| D3  | Scanner offline: a card held in front of the camera was queued every 2 s (counter 5 for one player).                                                                                                                                                          | Same card and session queued once, first arrival time kept (`655e055`).                                                                      |
| D4  | Finance CSV: `data:` URI cut at the first `#`, quotes not escaped, formula injection (`=`, `+`, `-`, `@`), raw codes in the Arabic file.                                                                                                                      | `utils/csv.ts` (Blob, RFC 4180, formula-safe), translated labels (`06d32f1`).                                                                |
| D5  | Printing: sidebar and top bar printed; the inner scroll box cut the page at one screen height. No print styles existed.                                                                                                                                       | `print:` variants in `AppShell` (`d9fdea6`).                                                                                                 |
| D6  | Attendance report: group filter listed groups of other branches.                                                                                                                                                                                              | Groups follow the branch; group resets on branch change (`d9fdea6`).                                                                         |
| D7  | Notifications: items were clickable `div`s (no keyboard, no screen reader); the panel did not close on Escape or outside click.                                                                                                                               | Buttons, `aria-expanded`, Escape/outside close (`f69d8f8`).                                                                                  |
| D8  | 50 Tailwind classes glued to a CSS-variable shorthand (`bg-(--bg-base)px-3`) silently ignored in 11 files.                                                                                                                                                    | Separated; `lib/tailwind-class-hygiene.test.ts` guards it (`0215704`).                                                                       |
| D9  | Unlabelled controls (labels not linked; filters, dates and fields without a name); group detail page had 22 hard-coded Arabic strings.                                                                                                                        | `htmlFor` / `aria-label`; strings follow the language (`0215704`).                                                                           |

Verified as working (no change): QR check-in on time, late with minutes, duplicate, unknown card, other branch,
closed session; tenant isolation (other academy, forged `x-tenant-id`); RBAC on writes (viewer, coach, receptionist,
cashier close K8); CSRF (no or foreign `Origin` refused); HttpOnly SameSite cookies; no account enumeration (login and
forgot-password); XSS (HTML in names rendered as text); expense approval and rejection notifications, double approval
refused; payment, reversal, short-reason and double-reversal refusals; receipt numbers `REC-YYYYMMDD-XXXXXXXX`; no
horizontal scroll at 390 px; join request staff notification and pending applicant login.

Open (need a decision or a larger change):

- Notification titles and bodies are stored as fixed text in mixed languages (English for join requests, approvals,
  invitations; Arabic for expenses). Proper fix: store a message key + parameters and render per language; it touches
  the S4 definer function that creates the join-request notification, so it needs the owner's SQL review.
- Rate limits answer 401 (login), 400 (OTP, reset, portal) or 429 (one portal path). 429 everywhere is correct but is
  an API contract change for the login page. Login throttling itself works (after 5 attempts in 15 minutes).
- The finance "statement" export contains only the 15 most recent transactions (`recentTransactions`); a full
  statement needs a transactions endpoint.
- A player of the branch who is not in the session's group can be checked in (only the branch is checked). Confirm
  whether this is intended (make-up sessions).
- Closing a session leaves unrecorded members UNMARKED (not ABSENT). Confirm the intended rule.
- `start-sportexus.ps1` still starts the API with `backend/.env` (`NODE_ENV=development`) behind a public tunnel; D1
  removes the worst consequence, but a public server should run in production mode.

## 9j. Academies of any sport (2026-11-21)

Owner request: academies of every sport can register, not only football.

| Layer    | Change                                                                                                                                                                                                                                                                                                                                                                                                                               |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Database | Migration `20261121120000_more_sports`: `SportCode` gains SWIMMING, TENNIS, PADEL, BASKETBALL, VOLLEYBALL, HANDBALL, MARTIAL_ARTS, GYMNASTICS, ATHLETICS, SQUASH, OTHER (additive; applied to the Neon dev database with the owner role). No policy, grant or definer-function change.                                                                                                                                               |
| Shared   | `constants/sports.ts`: `SPORT_CODES`, `SportCodeSchema`, `DEFAULT_SPORT`, `isSportCode`; every `z.enum(['FOOTBALL'])` uses it. `UpdateAcademySettings.sports` (first = main sport), `AcademyProfile.sports`. A test keeps `SPORT_CODES` equal to the Prisma enum.                                                                                                                                                                    |
| API      | Registration keeps the chosen sport (it was rewritten to FOOTBALL). After `platform_approve_academy_application` (which does not record a sport), the platform service writes the main sport in the new academy's context; on failure the academy reads as football and the owner can fix it. `GET/PATCH /tenants/profile` return and replace the academy's sports (`tenant.update` only). Evaluations no longer hard-code football. |
| Web      | `useAcademySports()` (profile, cached per academy). Settings: "Academy sports" chips + main sport. New group: sport picker when the academy has several sports; session = its group's sport; plans and new players = main sport. Registration lists all sports. Labels and icons for every sport; football-only wording (⚽ titles, examples) made generic.                                                                          |

Verified: unit tests (shared 56, API 377, web 389, database 10); end to end 15/15 in the browser: a swimming academy
registers, is approved as swimming, adds tennis, creates a tennis group and session; existing academies read as
football; only the owner may change sports; empty or unknown sports are refused.

Notes:

- Test data left on Neon dev: swimming test academies `qa.swim.*@example.com` (one completed, two from interrupted runs).
- The web unit suite sometimes fails 17 React render tests with "Cannot read properties of null (reading 'useState')"
  right after `@academy/shared` is rebuilt; the same commit passes on the next run. Environment, not code; to watch.
- Not done: sport-specific features (swimming times, tennis rankings); evaluation templates stay generic (four axes).

## 9k. Online payments, phase A: families pay subscriptions by card or wallet (2026-11-22)

Owner request: real payments. Owner decisions: both flows (families pay the academy subscription; academies pay the
platform subscription), gateway **Paymob**, and the families' money is collected in **one platform merchant account**;
the owner then transfers each academy its share (payout ledger). Phase A (this section) is the family flow.

| Layer    | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Database | Migration `20261122100000_online_payments` (additive, applied to Neon dev with the owner role): enums `OnlinePaymentPurpose`, `OnlinePaymentStatus`; tables `online_payments` (one row per checkout attempt, `provider_order_id` unique, amount CHECK > 0) and `academy_payouts` (transfers from the platform to an academy). RLS forced on both. `online_payments_access`: own tenant, own payer, super admin, or the payment-webhook context. `academy_payouts`: tenant/super admin read, super admin insert. Grants for the three runtime roles. No definer function added or changed. |
| Database | `withPaymentWebhookTransaction` (package + `PrismaService`): sets `app.auth_context = 'payment_webhook'`, which only the `online_payments` policy admits, so the unauthenticated webhook can find a payment by order id and nothing else.                                                                                                                                                                                                                                                                                                                                                 |
| Shared   | `schemas/payments.ts`: `PaymentDueItem`, `CreateOnlinePaymentRequest/Response`, `OnlinePaymentStatusResponse`, `OnlinePaymentStatusSchema`.                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| API      | New `payments` module: `GET /v1/payments/dues` (what the signed-in player/guardian owes), `POST /v1/payments/online` (creates a Paymob intention, returns the hosted checkout URL), `GET /v1/payments/online/:id` (status for the result page), `POST /v1/payments/paymob/webhook` (public, signed). `FinanceService.recordPayment` split into `recordPaymentInTx` + `dispatchReceipt` (same behaviour) so the webhook records the payment through the same rules as the cashier.                                                                                                         |
| Web      | `PaymentDues` card ("المستحقات" with «ادفع الآن») at the top of the guardian and player portals, hidden when nothing is due. New page `/payments/result` (authenticated) polls our API for the status; the provider's query string is never trusted.                                                                                                                                                                                                                                                                                                                                      |

Security of the webhook:

- Paymob's transaction HMAC (SHA-512 over 20 documented fields) is checked with a constant-time compare; a bad or
  missing signature is 401.
- The HMAC does not cover `merchant_order_id` or `extras`, so the payment is found by the **signed** `order.id` (stored
  as `provider_order_id` when the intention was created), and the signed amount and currency must equal the stored ones.
- Idempotent: `updateMany ... where status = PENDING` claims the payment inside the same transaction that writes the
  ledger entry, so a retried callback records nothing twice. Declines set FAILED with the provider's message.
- The ledger entry is a normal `MEMBERSHIP_FEE` with method `ONLINE`, reference `PAYMOB-<transaction id>` and the
  payer as the recorder; the receipt email and the audit event `ONLINE_PAYMENT_CONFIRMED` follow the commit.

Configuration (documented in `backend/.env.example`): `PAYMOB_SECRET_KEY`, `PAYMOB_PUBLIC_KEY`, `PAYMOB_HMAC_SECRET`,
`PAYMOB_INTEGRATION_IDS` (comma-separated: card, wallet, ...), optional `PAYMOB_API_BASE`, `PAYMOB_CHECKOUT_URL`,
`PAYMOB_CURRENCY` (EGP), and `APP_PUBLIC_URL`/`NEXT_PUBLIC_APP_URL` (builds the webhook and return URLs). Without the
four keys online payment is off: dues still show, with "السداد لدى الأكاديمية".

Verification:

- Unit: `paymob.client.test.ts` (5) and `payments.service.test.ts` (8). Full suites: API 390 passed / 8 skipped,
  web 392, shared 56, database 10; typecheck clean; lint 0 errors.
- End to end against a local stand-in for Paymob (intention API plus a checkout page that sends a signed callback),
  with the real API, web app and Neon dev database: 13/13 checks passed. Dues shown, then checkout; a declined card
  leaves the balance; a paid card shows "تم الدفع بنجاح" with a receipt number and the subscription leaves the dues;
  a retried callback adds no second ledger row (checked in the database); a forged signature and a tampered amount
  get 401; another user gets 404 for the payment and for paying the subscription.

Notes and pending:

- Test data left on Neon dev: hany.parent's two demo subscriptions (Adam 300, Laila 1,650 EGP) are now paid online.
- Not yet tested against Paymob itself: needs the owner's merchant account and keys (test mode first).
- Phase B (academies pay the platform subscription; payouts screen): done, see §9l.
- Refunds are not automated: reversing the ledger entry does not refund the card; a refund is made in Paymob.
- Collecting on behalf of academies needs the owner's legal and accounting arrangement (contracts, invoices, fees).

## 9l. Online payments, phase B: academies renew the platform subscription; payouts (2026-11-22)

Owner request: continue with phase B.

| Layer    | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Database | Migration `20261122130000_platform_subscription_payments` (additive; applied to Neon dev with the owner's approval): `online_payments.billing_months` (1-12, CHECK) and `online_payments.saas_invoice_id` (unique, FK to `saas_invoices`, SET NULL). New definer function `fulfil_platform_subscription_payment(payment_id)`: callable only in the payment-webhook context, only for a PAID `PLATFORM_SUBSCRIPTION` payment; sets the subscription ACTIVE, moves `renewal_date` forward by `billing_months` from the later of the current renewal date and now, clears `grace_ends_at`, creates a PAID invoice (`INV-<yyyymmdd>-<10 chars>`, method ONLINE) and links it; idempotent. EXECUTE revoked from PUBLIC, granted to the runtime roles. **Security-relevant: please review the SQL in the migration before merging to main.**                                        |
| Shared   | `SAAS_BILLING_CYCLE_MONTHS`, `PlatformSubscriptionQuote`, `AcademyPayoutBalanceItem`, `AcademyPayoutItem`, `CreateAcademyPayoutRequestSchema`, `AcademyOnlineCollectionsSummary`; `OnlinePaymentStatusResponse` gains optional `purpose`, `invoiceNumber`, `renewalDate` (backward compatible).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| API      | `GET /v1/payments/platform-subscription/quote` and `POST /v1/payments/platform-subscription` (tenant + `tenant.update`, i.e. the academy owner); `GET /v1/payments/academy-summary` (tenant + `payments.read`); `GET /v1/platform/payouts/balances`, `GET /v1/platform/payouts` (platform staff), `POST /v1/platform/payouts` (platform owner only). The webhook fulfils `PLATFORM_SUBSCRIPTION` payments: claim PENDING to PAID and call the definer function in one webhook transaction; audit `PLATFORM_SUBSCRIPTION_PAID_ONLINE`. Payouts: balance = PAID family payments minus payouts per academy and currency; a payout may not exceed the balance (`PAYOUT_EXCEEDS_BALANCE`), with a per-academy advisory lock; audit `ACADEMY_PAYOUT_RECORDED`. Checkout start now marks the payment FAILED if the provider order id cannot be stored (it could never be confirmed). |
| Web      | Finance > plans tab: "جدّد اشتراك المنصة أونلاين" with amount, period and the new renewal date (owner only; hidden otherwise). Finance > overview: "الدفع الإلكتروني والتحويلات" card (collected online, transferred, still held, latest transfers; hidden until the first online payment). Platform console: new tab and sidebar entry "تحويلات الأكاديميات" (balances per academy, total owed, transfer history; "تسجيل تحويل" dialog for the platform owner). Result page handles platform payments (invoice number, renewed-until date).                                                                                                                                                                                                                                                                                                                                  |

Business rule chosen (prices are monthly across the platform, as the console's MRR shows): one payment buys one billing
cycle. Cycle price = monthly price (negotiated price, else the plan's monthly price) times the cycle's months
(1/3/6/12); an annual cycle on the list price uses the plan's yearly price when it is set. The owner can change this.

Verification:

- Unit: payments 24 tests (pricing and renewal date, platform webhook fulfilment once, amount mismatch, checkout
  abandoned when the order id cannot be stored) and payouts 4 tests (balances, record within balance, refuse above the
  balance, unknown academy). Full suites: API 401 passed / 8 skipped, web 392, shared 56, database 10; typecheck and
  lint clean.
- End to end against the local Paymob stand-in with the real API, web app and Neon dev database: 14/14. The owner of
  أكاديمية النجوم sees the renewal card (1,299 EGP, one month), pays, and the result page shows the invoice number and
  the new date; the subscription moved from 2026-12-18 to 2027-01-18; a repeated callback renews nothing (one invoice in
  the database); a manager gets 403; the academy summary shows 1,950 EGP collected; a platform admin sees the balance but
  gets 403 when recording; a parent gets 403; a payout above the balance gets 400; the platform owner records 1,000 EGP
  through the dialog and the balance drops to 950 for both the console and the academy.

Notes and pending:

- Test data left on Neon dev: أكاديمية النجوم renewed to 2027-01-18 with invoice `INV-20261121-DFA4EE091B`; a payout of
  1,000 EGP (reference CIB-TRX-55821); one PENDING platform payment without an order id from a test-setup failure (the
  stand-in reused an order number), harmless.
- Environment incident: the first `prisma migrate deploy` ran against the **local** database (`localhost:5432`,
  `packages/database/.env`), because the schema's `DATABASE_URL` wins over `DATABASE_ADMIN_URL` from the shell. That
  local database was 12 migrations behind (from `20261116090000` to this one) and all of them were applied; it holds
  almost nothing (0 academies, 7 users) and nothing was deleted. To target Neon, set `DATABASE_URL` itself for the CLI. (Fixed 2026-12-29, §9zp.)
- To check: `FinanceService.getTenantSubscription` creates a missing subscription in the academy's context, which RLS
  allows only to platform staff; an academy without a subscription row would get an error there (pre-existing; every
  demo academy has a row).
- Platform subscription payment does not change the plan (upgrade/downgrade stays a platform-console action).
- Not yet tested against Paymob itself (needs the merchant keys). Refunds stay manual in Paymob.

## 9m. Owner test-list findings: ten fixes (2026-11-22)

Found by the owner while following the test plan.

| #   | Problem reported                                                                                                   | Cause                                                                                                                                                                                                                                                                              | Fix                                                                                                                                                                                                                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | The site opens on the login page, not the landing page                                                             | `next.config.ts` redirected `/` to `/dashboard` (and `app/page.tsx` did the same), which sends visitors to the login                                                                                                                                                               | Redirect removed; `app/page.tsx` renders the landing page (it already shows signed-in users a dashboard button). Sidebar logo links to `/dashboard`.                                                                                                                                 |
| 2   | Every action on a pending request should e-mail the applicant, in the platform's design, from the platform address | Academy reviews already e-mailed; join-request e-mails were plain HTML; no "received" e-mail; the shell was dark                                                                                                                                                                   | `renderBaseTemplate` redesigned (light, Sportexus wordmark, brand gradient, inline styles and tables only); dark colours in existing bodies replaced. New `sendJoinRequestReceived` (on submit) and `sendJoinRequestDecision` (approved / rejected / more info).                     |
| 3   | Registering a player has no player e-mail; the father's e-mail became the player's                                 | One e-mail field, under the guardian section, was the account e-mail for PLAYER requests; approval also put it on the guardian record                                                                                                                                              | PLAYER form asks for the player's own e-mail (sign-in) and the guardian's e-mail (optional, must differ). Migration `20261122150000_join_request_guardian_email` (column + `submit_player_join_request` gains `p_guardian_email`); approval stores it on the guardian.               |
| 4   | Example text should disappear when typing; no people's names in examples                                           | Native placeholders stayed visible until the first character; several placeholders used names/real-looking data                                                                                                                                                                    | Global CSS hides placeholders on focus; examples replaced with generic ones (`name@example.com`, `01XXXXXXXXX`, "الاسم الأول"...).                                                                                                                                                   |
| 5   | Two eye icons in password fields                                                                                   | Microsoft Edge draws its own reveal button next to ours                                                                                                                                                                                                                            | CSS hides `::-ms-reveal` / `::-ms-clear`.                                                                                                                                                                                                                                            |
| 6   | "Remember me" did not work                                                                                         | The first refresh (after 15 minutes) re-issued the refresh cookie without an expiry, so the session ended with the browser                                                                                                                                                         | `remember_me` cookie (httpOnly, `/v1/auth`) keeps the choice; refresh and password change re-issue a persistent cookie when it is set.                                                                                                                                               |
| 7   | "Join as player" mixed player and guardian                                                                         | One form with an in-form "who is applying" switch                                                                                                                                                                                                                                  | Two buttons on the landing page (hero, call to action, footer): "انضمام كلاعب" and "تسجيل ابني / ابنتي (ولي أمر)", each opening its own form.                                                                                                                                        |
| 8   | Sudden sign-outs                                                                                                   | (a) a 10-second timer signed users out when the 15-minute access token's stored expiry passed (never updated on refresh); (b) a network/server error on refresh or on `/auth/me` signed users out; (c) a refresh whose answer was lost made the next refresh look like token theft | (a) timer and the expiry check on load removed; (b) only a 401/403 ends the session, temporary failures surface as a retryable 503; (c) 60-second reuse grace window in `TokenService` (revokes the unused successor, issues one fresh token; theft detection unchanged after 60 s). |
| 9   | The camera could not be turned off                                                                                 | No stop control; a stream that opened after a stop stayed on                                                                                                                                                                                                                       | "إيقاف" button over the video; the stream is kept in a ref and a late stream is closed at once.                                                                                                                                                                                      |
| 10  | The attendance counter did not update after a scan                                                                 | The session totals were loaded once with the page                                                                                                                                                                                                                                  | Totals reloaded (bypassing the 25 s GET cache) after each successful scan and offline sync, and every 15 s while the page is visible.                                                                                                                                                |

Verification: unit tests added (token grace window x2, transient refresh x4, join e-mails x4, join form rules x2);
full suites API 407 passed / 8 skipped, web 398, shared 56, database 10; typecheck and lint clean. End to end on a
separate local copy (ports 3100/3101, real Neon dev database, fake camera): 20/20 checks for the ten items.

Notes:

- E-mail delivery (owner decision 2026-11-22): SMTP through a dedicated Gmail account of the platform (App
  Password in `backend/.env`, never committed), sender name "Sportexus"; verified by sending test e-mails. All e-mails
  are in English: `MAIL_LOCALE` (default `en`, or `ar`) sets the language; callers no longer force Arabic.
- Test data on Neon dev: three approved QA players (`qa.player.<n>@example.com`, guardians `qa.guardian.<n>@example.com`)
  in أكاديمية النجوم, and five "U12 QA" sessions today (all closed).
- Build EPERM (`query_engine-windows.dll.node`): Windows locks the Prisma engine while an API process runs, and
  `prisma generate` rewrites it every time. The root `build`, `build:backend` and `dev` now run
  `db:generate:if-needed` (`packages/database/scripts/generate-if-needed.cjs`), which skips generation when the client
  already matches the schema; verified by building while an API was running. After a schema change, stop the API
  first. `pnpm db:generate` still always regenerates (CI, Docker).
- Security-relevant SQL in this round: `submit_player_join_request` re-created with one extra parameter (same body);
  review before merging to main.

## 9n. E-mail confirmation by code for new accounts (2026-11-22)

Owner request: an applicant could type an e-mail that is not theirs or does not exist. Owner decisions: a code
before submitting (not a link afterwards); the optional guardian e-mail of a player request gets a domain check only.

- **Flow**: under the sign-in e-mail of the academy registration form (`/register`) and of the join forms (player and
  guardian, when not signed in) the applicant presses "send verification code", gets a 6-digit code by e-mail and types
  it. The form cannot be submitted before that; changing the address afterwards drops the confirmation.
- **API** (public, CSRF-guarded): `POST /v1/auth/email-code` `{email}` and `POST /v1/auth/email-code/verify`
  `{email, code}` -> `{proof, expiresAt}`. `POST /auth/register` now requires `emailProof`; `POST
/portal/player-join-requests` requires it when the request creates a new account. Signed-in applicants need none.
- **Rules** (`EmailCodeService`): code valid 10 minutes, 5 wrong attempts then discarded, one code per minute, 5 per
  hour per address, 20 per hour per network; stored hashed in Redis under a hash of the address. The proof is an HMAC
  over the address and its expiry (30 minutes), so it cannot be forged or used for another address. The domain is
  checked in DNS first (MX, or address record; null MX and unknown domains refused; DNS failures let it through).
  Addresses that already have an account are told to sign in.
- **Database**: no migration. The new account is stored with `is_email_verified = true` inside the creating
  transaction, through the existing definer functions `request_email_verification` + `verify_user_email`.
- **Guardian e-mail** of a PLAYER request: refused when its domain cannot receive mail (`EMAIL_DOMAIN_INVALID`,
  `details.field = guardianEmail`).
- New error codes: `EMAIL_NOT_VERIFIED`, `EMAIL_DOMAIN_INVALID`, `EMAIL_DELIVERY_FAILED`.
- With `MAIL_PROVIDER=dev` nothing is sent; outside production the code is written to the API log.

Verification: unit tests (code service 12, gates in register/join 5, frontend helpers 5); full suites API 425 passed /
8 skipped, web 403, shared 56; typecheck and lint clean. End to end on ports 3100/3101 against the Neon dev database
(dev mail provider): 19/19 checks, and the three new accounts are stored verified. One real code e-mail sent through
Gmail SMTP to the platform address.

Not covered: e-mails typed by staff (adding a player or guardian, inviting staff) are not confirmed by code; invitations
already prove the address when accepted. Existing accounts keep their current `is_email_verified` value.

Test data on Neon dev: one academy application (`QA Verify ...`) and two join requests from `qa.verify.*@gmail.com`.

## 9o. Owner batch of 2026-11-24: stage 1, one player form (2026-11-24)

The owner asked for seven changes, done in stages (memory: birth year form, e-mail theme, "request details" reply page,
guardian linking, roles, fixed group schedules, skeletons). Stage 1:

- **One set of player fields** for the landing join form and the staff "new player" form:
  `features/players/components/PlayerProfileFields.tsx` + `features/players/player-profile-fields.ts` (values,
  validation, `birthYearToDate`). A change to the fields now reaches both forms.
- **Birth year only**: no full date and no toggle; stored as January 1st of the year (`date_of_birth` unchanged, no
  migration). Valid range 1950 to the current year.
- **No emergency section**: the guardian's name and phone are sent as the player's emergency contact (staff form); the
  join request already used them on approval.
- **Guardian = name + phone**: relationship is FATHER; the guardian e-mail field of a PLAYER request is gone (the API
  still accepts `guardianEmail` for older clients). A GUARDIAN request still asks the guardian's sign-in e-mail.
- Medical notes stay (optional) in the athlete section. Gender, jersey number, national ID and medical notes are still
  not stored by a join request (F17 notice lists them).
- API contract unchanged.

Verification: web tests 410 passed; lint and Prettier clean. On ports 3100/3101 against Neon dev: both join dialogs
(player, guardian) show the shared fields and no emergency section; the staff form created a player with
`date_of_birth = 2014-01-01` and the father as emergency contact.

Not changed yet: the player profile and "edit player" dialog still show the emergency contact fields.

Test data on Neon dev: player "يوسف سنة 7325" in the owner demo academy.

Stage 2, e-mails:

- **Device theme**: every e-mail declares `color-scheme: light dark` and carries one `<style>` block
  (`EMAIL_DARK_MODE_CSS`) that recolours the shell and the known light colours of the bodies when the reader's device
  is dark. The light design stays inline. Works in Apple Mail / iOS Mail, Outlook for Mac/iOS/Android, Thunderbird;
  Gmail on the web shows the light version (it ignores `prefers-color-scheme`), Gmail's apps use their own dark colours.
- **Review notes in every review e-mail**: the academy approval e-mail now shows the reviewer's notes (escaped) and
  puts them in the text version; rejection and "more details" e-mails already did, and so do join-request decisions.

Verification: API tests 429 passed / 8 skipped (new: approval notes, theme); e-mails rendered in Chromium with light
and dark colour schemes and checked by eye.

Stage 3, answering "more details" on an academy application:

- **E-mail**: the "more details" e-mail has a button "Answer the request" to `/application-reply?token=...` (it used to
  ask the applicant to reply to a no-reply address). The link is signed (`r1.<id>.<reviewedAt>.<expiry>.<HMAC>`, key
  derived from `JWT_SECRET`), valid 14 days, and bound to the request's `reviewed_at`: it stops working once answered
  or when a newer request is made. The API log masks the token.
- **API** (public): `GET /v1/academy-applications/reply?token=` and `POST /v1/academy-applications/reply` (CSRF-guarded)
  `{token, reply, city?, contactPhone?}`. `AcademyApplicationItem` gains `applicantReply`, `applicantRepliedAt`.
- **Database** (migration `20261124090000_academy_application_reply`, applied to Neon dev): columns
  `applicant_reply`, `applicant_replied_at`; definer functions `academy_application_for_reply` and
  `submit_academy_application_reply` (the applicant's account is pending and the runtime role may not update
  applications). **Security SQL to review before main.**
- **Platform**: every platform admin gets a notification; the console shows the reply on the card and in the review
  window.

Verification: API tests 437 passed / 8 skipped (new: reply service 7, e-mail button 1); web tests 410; lint and
typecheck clean. End to end on 3100/3101 against Neon dev: request details -> e-mail with link (masked in log) -> reply
page -> answer sent -> same link refused -> console shows the reply; both platform admins notified; status back to
PENDING_REVIEW with the corrected governorate.

Known: notification titles across the platform are stored in English (not translated in the bell).

Stage 4, linking a guardian to a player (owner decision: child's consent + academy's record):

- **Guardian portal**: "Link another child" now offers the academy code or "link with your child's e-mail" (child's
  sign-in e-mail + own phone). Rate limit 5 requests per hour per account; same answer whether or not it matched.
- **Child**: e-mail "Guardian link request" with a button to `/guardian-link?token=...` (signed: guardian record +
  requesting account + expiry, 7 days, `g1.` tokens, key derived from `JWT_SECRET`); approve or decline. Approving
  links the record (`approve_guardian_link`), writes `GUARDIAN_LINKED_BY_CHILD_APPROVAL` to the audit log and
  notifies the academy's OWNER / MANAGER / BRANCH_MANAGER; the guardian is notified either way.
- **Staff**: the guardian card on the player profile shows "linked to a guardian account" or a "guardian link code"
  button (existing `/portal/claim-token`, which had no UI); `GuardianSummary.hasAccount` added.
- **Database**: migration `20261124100000_guardian_link_by_child` (applied to Neon dev): definer functions
  `find_guardian_link_candidates`, `guardian_link_request_view`, `approve_guardian_link`. No table changes.
  **Security SQL to review before main.**

Verification: API tests 446 passed / 8 skipped (new: guardian link 9); web 410; lint, typecheck, Prettier clean. End
to end on 3100/3101 against Neon dev (11 checks): wrong phone sends nothing and answers the same; the matching phone
in another format sends the e-mail; the child's page, approval, single use; the child appears in the guardian portal;
4 notifications and 1 audit entry; staff see "linked" and can issue a code. The demo link (hany -> Ziad's guardian
record) was undone afterwards; one unused link code remains on the test player "يوسف سنة 7325" (expires in 7 days).

Stage 5, academy roles (owner decisions: branch manager, receptionist and accountant become the admin; viewer retired;
the admin has no money; staff management stays with owner and admin; the coach sees only own groups, no expenses):

- **Matrix** (`ROLE_PERMISSIONS`, `docs/security/ROLE_PERMISSION_MATRIX.md`, three columns now): money permissions
  (payments, refunds, session expenses, cashier) are the OWNER's only; MANAGER keeps the rest except the academy
  profile; COACH loses session expenses. Retired roles grant nothing; invites accept OWNER / MANAGER / COACH only
  (`ActiveTenantRoleSchema`; the platform invite list too).
- **Coach scope** (`backend/src/common/coach-scope.ts`): groups, sessions, players and evaluations are narrowed to the
  coach's groups in list endpoints; single records outside them answer 404.
- **Data** (migration `20261124110000_simplify_tenant_roles`, applied to Neon dev after exporting the affected rows to
  `database-backups/neon-dev-retired-roles-2026-11-24.json`, not committed): 3 demo memberships became MANAGER
  (karim.branch, sara.reception, hala.accounts) and 1 was revoked (youssef.viewer); no pending invitations.
- **Fix found on the way**: a signed-in account with any non-ACTIVE membership got 500 on every request (RLS hides that
  academy, and the session lookup included it). The session lookup and `/auth/me` now load ACTIVE memberships only.
- **Web**: role labels say "إداري / Admin" for MANAGER; invite lists offer owner / admin / coach; only the owner sees
  expense approval in a session; routing no longer names the retired roles.

Verification: API tests 449 passed / 8 skipped, web 411, shared 56; lint and typecheck clean. On 3100/3101 against Neon
dev: the owner opens finance; the former branch manager (now admin) and the manager open the dashboard, see all groups,
are turned away from finance and have no finance menu item; a coach sees 1 of 2 groups and 5 of 15 players, and gets
404 for another coach's group; the retired viewer signs in without errors.

Known: an account without any academy (like the retired viewer) lands on an empty dashboard, as before for accounts
without an academy. The demo credentials file still labels the converted accounts with their old roles.

Stage 6, fixed weekly timetable and one-off changes:

- **Model**: the weekly slots stay in `training_schedules`; one-off changes go to the new `schedule_exceptions`
  (CANCELLED / MOVED one occurrence, EXTRA session; one change per occurrence; tenant RLS; portal read policies for
  `training_schedules` and `schedule_exceptions`). Migration `20261124120000_group_schedule_exceptions` (additive,
  applied to Neon dev).
- **API** (`GroupScheduleService`, `group-calendar.ts`): `GET /groups/:id/calendar?from&weeks` (groups.read, coach scope),
  `POST /groups/:id/schedule-exceptions` and `DELETE .../:exceptionId` (groups.manage), `PATCH /groups/:id/schedules/:id`
  (changes the fixed slot; upcoming changes of that slot are removed). Dates are Cairo calendar days; past sessions
  cannot be changed. Every change notifies the group's coaches (link to the group) and the accounts of its active
  players (link to the player portal), in one statement per link target; a failed notification never undoes a change.
- **Web**: the group's schedules tab shows the next 4 weeks with status (as usual / cancelled / moved / new time /
  extra) and reason; the admin cancels, moves, adds an extra session, undoes, or changes the fixed time. Coaches see
  it read-only. The player portal's upcoming sessions come from the timetable (14 days) with the status and reason,
  plus sessions staff opened outside it. The group page no longer blanks into a skeleton on every refresh.

Verification: API tests (calendar 6, service 6, all groups 20); web 411; typecheck, lint, Prettier clean. End to end on
3100/3101 against Neon dev: admin cancels, moves and adds a session; coach and player notified; coach sees it
read-only; player portal shows cancelled and extra; undo restores; changing the fixed Monday time shows on every
Monday and was restored. Test changes and their notifications were removed afterwards.

Not done: guardians are not notified of timetable changes (the request named the coach and the player); notification
texts are English like the rest of the platform.

Stage 7, loading states (skeletons, no sudden jumps):

- Loading text or spinners in content areas became skeletons shaped like the content: quick attendance roster,
  scanner session list, session page and its event log, join requests (staff), notifications panel, platform admins,
  the portal's own requests, the academy list of the join form.
- Pages no longer blank into a full-page skeleton on every refresh: group page, attendance session page, player and
  guardian portals keep their content on screen after the first load.
- Dashboard cards show their skeleton from the first frame until the first data arrives (no "0" that then jumps).

Verification: web tests 411, typecheck, lint clean. On 3100 with every API answer delayed 2-2.5 s: the dashboard and
the player portal show skeletons from the first frame and replace them with the data; no loading texts; no page errors.

Not done: button spinners while saving stay (they are feedback for an action, not loading data); some pages still
replace their list with a skeleton while a filter reloads it.

## 9p. Owner follow-ups of 2026-11-25

- **Guardians follow timetable changes**: a cancelled, moved or extra session, an undo and a changed weekly time now
  also notify the accounts of the group's players' guardians (link to the guardian portal). The guardian portal
  shows each child's upcoming sessions (14 days) with the status and reason; `GuardianChildSummary` gains
  `upcomingSessions` and a real `upcomingSessionsCount`.
- **Join requests store the whole shared form**: gender, jersey number, national ID and medical notes are saved with
  the request (landing page and signed-in portal), shown to the reviewer (national ID and medical notes only with
  players.sensitive.read) and copied to the player on approval. The "fields not saved" notice is gone.
- **Jersey number column**: `players.jersey_number` (1-99). It used to be stored as the membership number; existing
  rows are unchanged. Staff enrollment, edit and approval write it.
- **Edit player** uses the shared fields (names, gender, birth year, jersey number, national ID and medical notes
  for sensitive access only, guardian name and phone) plus the status. `PATCH /players/:id` accepts `guardianName`
  and `guardianPhone`: they update the primary guardian and the player's emergency contact together. The profile's
  card is now "Health" (the guardian card already shows the contact).
- **Notifications in Arabic**: the bell translates known titles and texts (`localizeNotification`); unknown texts are
  shown as stored.
- **Roles guide**: `docs/ROLES_AND_PERMISSIONS.md` explains every role in plain language (what each sees and may do,
  how one gets it, what notifies them, a task-by-role table).
- **Migrations** (applied to Neon dev): `20261125090000_join_request_profile_fields` (request columns, jersey column,
  new `submit_player_join_request` with four optional parameters, replacing the 8-parameter one) and
  `20261125100000_players_jersey_number_grant` (the runtime role writes players column by column; the new column
  was refused until granted). **Security SQL to review before main.**

Verification: API 463 passed / 8 skipped, web 404, shared 56; typecheck, lint, Prettier clean. End to end on
3100/3101 against Neon dev: a signed-in guardian's request saved all fields; the owner saw them and approval copied
them to the player; the edit dialog saved birth year, jersey number and guardian (also the emergency contact); a
cancelled session notified the coach and the child's guardian, showed in the guardian portal and in Arabic in the
bell. Test request, player, change and notifications were removed afterwards; the test player "يوسف سنة 7325" keeps
the edited values.

## 9q. Merged to main for the first Render deployment (2026-11-27)

- **E-mail on Render** goes through the academy Gmail account (SMTP, Google app password): `render.yaml` sets
  `MAIL_PROVIDER=smtp`, `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`; the owner enters `SMTP_USER`, `SMTP_PASS` and
  `MAIL_FROM_EMAIL`. Resend stays supported for when a domain is bought (docs/deployment/RENDER.md).
- **Security SQL review** of every migration on develop but not on main (19 migrations, 23 SECURITY DEFINER
  functions): each definer pins `search_path`, has EXECUTE revoked from PUBLIC and granted only to the runtime roles;
  the platform functions check the caller (super admin / platform owner); the public flows (join request, application
  reply, guardian link, password reset) validate their input and act only on the row the API's signed token or hash
  names. No blocker. Residual, accepted: `fulfil_platform_subscription_payment` trusts `app.auth_context`, which only
  the API sets after verifying the webhook signature; join-request and guardian-link notifications still list the
  retired `BRANCH_MANAGER` role (grants nothing, harmless).
- **Merge**: develop merged into main (`f6e3740`, tree identical to develop) after API 463 / web 404 / shared 56
  passed and both production builds succeeded. Render deploys from main.
- **Pending (owner)**: Neon production project in Frankfurt with `sportexus_app` created before the first deploy,
  Render Blueprint with the secrets, then the first platform owner via `scripts/create-superadmin.js`.

## 9r. First deployment on Railway (2026-11-27)

- **Platform**: Render asked for a card, so the owner deployed on **Railway** instead (render.yaml kept). Two services
  from branch `main`, both built from the repository Dockerfiles: `sportexus-api` (`Dockerfile`; migrations run at
  start-up from `docker-entrypoint.sh` with `DATABASE_ADMIN_URL`; port 3001) and `sportexus-web` (`Dockerfile.web` via
  `RAILWAY_DOCKERFILE_PATH`; port 8000). Redis on Upstash, e-mail through the academy Gmail (SMTP). The variables are
  in the owner's private file outside the repository. Auto-deploy needs the Railway GitHub app on the repository
  owner's account; without it, deploy with "Deploy Latest Commit".
- **CI fixes**: Prisma datamodel declares the database default of `schedule_exceptions.id`; the security catalog
  test knows the current definer functions (12-argument join request, reply, guardian link, subscription payment).
  All CI database steps were re-run on a fresh postgres:16.
- **Web proxy**: no longer forwards `content-encoding` / `content-length` of a body `fetch()` already decoded
  (browsers failed with ERR_CONTENT_DECODING_FAILED behind Railway's compressing edge).
- **Password change kept signed in**: a refresh that starts while the change is answering waits for its new cookies;
  a refused refresh checks `/auth/me` before ending the session (the owner was signed out right after the change).
- **Redis reconnects (production sign-in 503)**: after a while every sign-in answered 503 "Authentication rate
  limiting is temporarily unavailable". The Redis client was dropped for good on its first connection error
  (`retryStrategy: () => null`), and Upstash closes idle connections, so one dropped socket disabled sign-in until the
  API restarted. The client is now kept and reconnects with a capped backoff (200 ms up to 5 s); while it is
  disconnected production still fails closed. Verified by restarting a real Redis mid-run. Files:
  `backend/src/modules/redis/redis.service.ts` (+ test).
- **Password change with an expired access token**: when the page sat open until the access token expired, "Change
  Password" spun forever and the app then signed out. The change itself came back 401, and its refresh waited for the
  change to answer, which was waiting for that refresh. `runSessionReplacement` now covers only the network exchange
  (`request(..., { replacesSession: true })`), so the change refreshes and retries like any request; it marks the
  rotation only on a successful answer. Tests reproduce the hang on the old code. Note: on 2026-11-27 the Railway web
  service was still serving a build from before the first password fix (`6542e19`); deploy the latest commit.
- **E-mail through Brevo (owner decision 2026-11-27)**: Railway blocks outbound SMTP on Free/Trial/Hobby, so Gmail
  SMTP cannot send from there. New provider `brevo` (`MAIL_PROVIDER=brevo`, `BREVO_API_KEY`; auto-selected when only
  the key is set): HTTPS `POST https://api.brevo.com/v3/smtp/email`; the sender (`MAIL_FROM_EMAIL`, the academy Gmail)
  must be a verified Brevo sender, no domain needed; free tier 300 e-mails/day. Every HTTPS send now has a 10 s time
  limit. Files: `backend/src/modules/email/email.service.ts` (+ tests), `.env.example`, `backend/.env.example`,
  `render.yaml` (comment), TECHNOLOGY_STACK, SYSTEM_ARCHITECTURE. Railway variables to set: `MAIL_PROVIDER=brevo`,
  `BREVO_API_KEY`, keep `MAIL_FROM_EMAIL` / `MAIL_FROM_NAME`; the `SMTP_*` variables can stay (unused).
- **E-mail through the Gmail API (owner decision 2026-11-28, replaces Brevo as the plan)**: the owner preferred not to
  use Brevo. New provider `gmail` (`MAIL_PROVIDER=gmail`, `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`,
  `GMAIL_REFRESH_TOKEN`): OAuth refresh token (scope `gmail.send` only) exchanged for an access token (cached, renewed
  on 401), message sent as base64url MIME (multipart text + HTML, RFC 2047 headers, line breaks stripped from header
  values) to `users/me/messages/send`. Mail leaves from the academy Gmail itself (about 500/day for a personal
  account). One-time token: `node scripts/gmail-refresh-token.cjs <CLIENT_ID> <CLIENT_SECRET>` (local loopback +
  PKCE, prints the token only in the terminal). The Google OAuth consent screen must be **published (In production)**:
  in "Testing" Google expires refresh tokens after 7 days. The Brevo provider stays available but unused. Files:
  `backend/src/modules/email/gmail-api.ts` (+ test), `email.service.ts` (+ test), `scripts/gmail-refresh-token.cjs`,
  env examples, `render.yaml` comment, TECHNOLOGY_STACK, SYSTEM_ARCHITECTURE.
- **Public privacy policy `/privacy`** (Arabic/English, linked from the landing footer): Google requires a homepage and
  a privacy policy URL before the OAuth consent screen can be published. Contact address: the academy Gmail. Files:
  `frontend/src/app/privacy/page.tsx` (+ test), `frontend/src/app/landing/page.tsx`.
- **Fonts bundled with the app**: the Railway web build failed in `next/font/google` ("Cannot read properties of null
  (reading '1')") when Google's font request failed on the builder; it had also failed once locally. The IBM Plex
  fonts now come from `@fontsource/ibm-plex-sans` and `@fontsource/ibm-plex-sans-arabic` (same weights 300-700 and
  subsets: Latin; Arabic + Latin), imported in `app/layout.tsx`; `globals.css` sets `--font-plex-sans` /
  `--font-plex-arabic`. The build makes no network request for fonts; verified with a production build and a browser
  (both languages load their font, zero requests to Google).

## 9s. Accounts created with a first password (owner decision 2026-11-28)

The owner asked that whoever creates an account (owner, super admin, staff, player, guardian) types its password, that
it is e-mailed with a button opening the sign-in page already filled in, and that the person must change it at first
sign-in; an address that already has an account must be reported. Rules: BUSINESS_LOGIC §2.3.

- **Database** (migration `20261128100000_accounts_created_with_password`): `platform_provision_account` and
  `tenant_provision_account` (definer functions, argon2 hashes only, `must_reset_password = true`, `EMAIL_TAKEN`;
  tenant one creates the staff membership or links `players.user_id` / `guardians.user_id`; only an OWNER may create an
  OWNER); internal `insert_provisioned_user` is not granted to the runtime roles. New boundary suite
  `packages/database/tests/provisioned-accounts-boundaries.sql` (29 checks, added to CI).
- **API**: `POST /platform/super-admin/invite` and `POST /platform/users/invite` now require `password` and refuse an
  existing address (409); the response adds `emailDelivered` / `deliveryStatus`. `PlatformInviteUserRequest.role` no
  longer lists PLAYER/GUARDIAN (they were never valid membership roles). New `POST /tenants/staff-accounts`
  (`staff.manage`). `POST /players` accepts optional `playerAccount` / `guardianAccount`. New e-mail
  `sendAccountCreated` (credentials + sign-in button; body redacted from the sent-mail buffer, link never logged). The
  API logs an error at start in production when the public app URL is unset (e-mail buttons would open localhost).
- **Web**: shared `InitialPasswordField` (type or generate, strength meter) in the platform governance and co-owner
  dialogs, the Settings "add staff" dialog (now with the person's name), and a new optional "Sign-in accounts" section of
  the new-player form. The sign-in page fills itself from the link and removes it from the address bar; a forced change
  goes straight to the account page with the current password filled in (before, the dashboard flashed and showed
  "failed to load join requests").
- **Kept**: the old staff invitation links and platform activation links already sent still work; listing, resending
  and revoking pending invitations is unchanged.
- **Verified**: unit tests (API 484, web 425); the CI database sequence on a fresh PostgreSQL 16 container (all suites,
  185 boundary checks); end-to-end on an isolated stack (throw-away database, dev e-mail): create an academy owner →
  phone-sized sign-in from the link → forced change → old password refused, new one works; staff, player and guardian
  accounts; taken address refused with nothing left behind; the e-mail rendered at phone width and its button opens the
  filled sign-in page.
- **Not verified here**: delivery through Gmail on Railway (needs the Gmail variables), and the e-mail button on the
  owner's phone: if the e-mail footer shows `localhost`, `APP_PUBLIC_URL` / `NEXT_PUBLIC_APP_URL` is not set on the API
  service, which is the likely cause of "the button does nothing on the phone".

## 9t. Attendance window and timetable sessions (owner decisions 2026-11-28, batch stage 1 of 5)

The owner asked that a coach sees a quick-attendance button when a session is on, that attendance opens only when the
session starts (decided: 15 minutes before) and closes for good at its end (also for sessions created by hand), and that
after the end only an admin or the owner corrects with a reason. Rules: BUSINESS_LOGIC §2.8.

- **API**: `attendance-window.ts` (window in the academy's time zone, daylight saving and past-midnight sessions
  handled; `closeEndedSessions` closes ended sessions before sessions are read). Every marking path checks the window
  (new error codes `ATTENDANCE_NOT_OPEN_YET`, `ATTENDANCE_CLOSED`); the old "24 h in the future" rule is gone. Session
  list/detail responses add `attendanceOpensAt`, `attendanceClosesAt`, `attendanceWindow`. New
  `GET /attendance/today` and `POST /attendance/sessions/start` (`AttendanceTodayService`). No migration.
- **Web**: coach workspace lists today's sessions first (open → upcoming → ended) with the quick-attendance button only
  while open, "opens at HH:MM" before, "attendance closed" after; quick attendance and the session page lock their
  controls outside the window and say why; the QR scanner link hides when locked.
- **Verified**: unit tests (API 500, web 428); the auto-close SQL on PostgreSQL 16; end-to-end on an isolated stack
  (throw-away database with demo data): today list, open/upcoming states, opening a timetable session (roster of 5,
  reopening reuses it), early start refused, marking inside the window, an ended session closed on read and marking
  refused; the coach screens at phone width (no sideways scroll, no page errors).
- **Offline (owner decision 2026-11-29)**: attendance saved offline during the session (manual marks carry the time
  they were taken; card scans already did) is accepted up to 6 hours after the session's end, even once the session
  closed by itself; never what was taken outside the session, and nothing after staff closed the session. A mark
  refused for good is removed from the phone and the coach is told; other failures are retried.
- **Next stages of the batch**: platform staff scope (dashboard; edit inside a chosen academy; correct but never take
  attendance), role views (coach/player/guardian), daily branch reports (page + daily e-mail), removing duplicate
  pages/buttons.

## 9u. Platform staff: dashboard and work inside academies (owner decision 2026-11-28, batch stage 2 of 5)

The owner asked that the platform owner has a real dashboard of every academy, person and request, may manage inside
any academy after choosing it, sees sessions and attendance and may correct it, but never takes attendance.
Rules: BUSINESS_LOGIC §1.1.

- **Database** (migration `20261129100000_platform_staff_in_academies`, additive): `is_active_platform_staff(uuid)`
  (definer, not executable by the runtime roles); `tenant_provision_account` and `link_join_request_account` also accept
  an active platform owner/admin; SELECT policy for platform staff on `player_registration_requests`. New suite
  `packages/database/tests/platform-staff-boundaries.sql` (8 checks, in CI); security catalog updated.
- **API**: TenantGuard lets platform staff into an academy they are not a member of (`platformView` context, MANAGER
  scope, `PLATFORM_STAFF_ACADEMY_PERMISSIONS`); PermissionsGuard checks that list. Login / refresh / `me` and
  `POST /tenants/switch` return the opened academy as a `platformView` active tenant (audit `PLATFORM_ACADEMY_OPENED`).
  Session money reads allowed for platform staff. New `GET /platform/dashboard` (`PlatformDashboardService`).
- **Web**: platform dashboard replaces the old platform KPI cards (and their fixed "3 plans"); academy switcher lists
  every academy for platform staff with "back to the platform"; `can()` uses the platform-staff list (no attendance
  taking: scanner, quick attendance, "create session", "close session", "start instant session" hidden); session sheet
  gains a **correction dialog** (status + reason) for whoever holds `attendance.correct` once marking is closed (there
  was no correction screen before); "collect fee" and expense approval now follow the permissions (they showed to
  every role). Arabic separators use "،" (the middle dot looked like the Arabic zero next to digits).
- **Verified**: unit tests (API 510, web 431); CI database sequence on a fresh PostgreSQL 16 (193 boundary checks);
  end-to-end on an isolated stack as the platform owner: dashboard lists the 3 academies; inside an academy reads
  players and sessions, corrects attendance, creates a coach account; taking attendance, creating a sheet and
  collecting money refused (403); menu without scanner; sheet shows "correct" and no marking or fee buttons; quick
  attendance redirects; no page errors.
- **Suspended academies**: platform staff can still open them (to fix them); their members stay locked out (K3).

## 9v. What each role sees (owner decision 2026-11-28, batch stage 3 of 5)

The owner asked that a coach sees their academies, exact branch, groups and session times; a player sees their
academy, group, branch, sessions and evaluations; a guardian sees their children and can ask to add one.

- **Database** (migration `20261129110000_portal_enrollment_branch`, additive): a player / guardian reads the child's
  enrollments and the branch of an active enrollment (the branch used to come only through a training group). New suite
  `packages/database/tests/portal-enrollment-boundaries.sql` (4 checks, in CI).
- **API**: portal profile and guardian children add `groups` (every active group with its branch and head coach);
  `branchName` falls back to the active enrollment's branch.
- **Web**: player page shows academy / branch / group (+ coach) tiles; the player and guardian pages no longer invent
  "الفرع الرئيسي" / "فريق البراعم" when data is missing (they say "not set yet" / "not in a group yet"); guardian's
  button reads "إضافة طفل جديد"; coach workspace adds "my academies and branches" (switch between academies) and "my
  week" (the groups' timetable for 7 days with cancelled / moved / extra marked), shows "join requests" only when
  delegated, and drops the header "sessions schedule" button that duplicated the section link.
- **Verified**: unit tests (API 512, web 433); CI database sequence on a fresh PostgreSQL 16 (197 checks); end-to-end
  at phone width on an isolated stack as a coach of two academies, a player and a guardian (16 checks, no sideways
  scroll, no page errors).

## 9w. Branch reports and the weekly e-mail (owner decision 2026-11-28, batch stage 4 of 5)

The owner asked for reports per branch with groups, sessions and attendance and whether the academy is growing or
shrinking, on a page and by e-mail; the e-mail is **weekly, Friday at 22:00 academy time** (the day was chosen by us:
end of the Egyptian week, covering Saturday to Friday; the owner can change it).

- **Database** (migration `20261129120000_weekly_academy_report`, additive): table `academy_report_deliveries`
  (RLS forced, no policies, no grants) and definer functions `weekly_report_recipients()` and
  `claim_weekly_report(uuid, date)` (once per academy and week). New suite
  `packages/database/tests/weekly-report-boundaries.sql` (5 checks, in CI).
- **API**: `GET /reports/academy?period=day|week|month&date=&branchId=` (`reports.read`: owner, admin, platform
  staff): per branch and per group — active / new players, sessions planned by the timetable, cancelled and held,
  present / late / absent / excused, attendance rate — for the period and the one before it (`academy-report.ts`, a
  pure function). `WeeklyReportJob` checks every 10 minutes and e-mails the week to every active owner on Friday 22:00
  academy time (`sendWeeklyAcademyReport`); off in tests and with `WEEKLY_REPORTS=off`.
- **Web**: new `/reports` page (day / week / month, date, branch; every figure with its change, green when better);
  the menu's single "Reports" entry and the dashboard tile open it; per-player attendance details stay at
  `/attendance/reports`, linked from it.
- **Verified**: unit tests; CI database sequence (202 checks, no schema drift); end-to-end on an isolated stack: the
  three periods per branch, the page, admin reads reports, a coach gets 403.

## 9x. One page and one button per task (owner decision 2026-11-28, batch stage 5 of 5)

- Attendance is taken on the quick-attendance screen only; the session sheet shows, corrects and reconciles (its
  marking buttons and "mark all" are replaced by a "take attendance" link while the window is open).
- The old `/attendance` hub (links that are already in the menu, linked from nowhere) redirects to `/sessions`.
- The landing header no longer carries a second app menu and academy switcher (the sidebar is the app's only menu).
- One "Reports" menu entry instead of "attendance reports" + the new page.
- Coach workspace header lost the "sessions schedule" button that repeated the section link (stage 3).
- Fixed on the way: the Settings "add staff" card and coach delegation showed to the owner only although admins hold
  `staff.manage`; its text still described invitation links.

## 9y. SaaS plans from a form (owner decision 2026-11-29)

- The platform's plans tab adds and edits plans in a form (`SaaSPlanFormModal`) instead of the browser `prompt`:
  code, name, description, monthly and yearly price, branch/player/coach limits and "active".
- Plans are never deleted: disabling one hides it when approving an application or changing an academy's plan;
  academies already on it keep it (the change-plan list still shows their current plan, marked disabled).
- Database (migration `20261129130000_saas_plan_free_codes`): `saas_plans.code` and `tenant_subscriptions.plan_code`
  change from the enum `SaaSPlanCode` (STARTER/PRO/ENTERPRISE/CUSTOM) to text checked by `saas_plans_code_format`
  (`^[A-Z][A-Z0-9_]{1,31}$`); the foreign key is kept; `platform_approve_academy_application` re-declared with text;
  the enum type is dropped. No row changes. DB checks SP-01..05 in `tests/saas-plan-codes.sql` (CI).
- API: `POST /platform/saas-plans` (409 on an existing code); `PATCH /platform/saas-plans/:code` now changes only the
  fields sent (a price-only edit used to reset the other price to 0 through `money(undefined)`); moving an academy to a
  disabled or unknown plan is refused (400). Shared `SaaSPlanCodeSchema` replaces the four-value enums.
- Same pass: the platform page title is "إدارة المنصة", the system health card follows the language, and filter
  fields have names and labels (browser "issues").

## 9z. Academy settings inside an academy; e-mail confirmation steps (owner decision 2026-11-29)

- Academy settings need an open academy: new page rule `academy-admin` (`lib/auth/access-rules.ts`). Platform staff
  with no academy open are sent to `/platform?tab=academies` with a "choose an academy first" message; inside an
  academy they opened (platform view) the settings load and save as before. The settings link left the user menu (it
  showed to everyone and repeated the sidebar entry); the command palette offers settings only inside an academy.
- Account page: the "e-mail confirmation" part, while unconfirmed, links to `/verify-email?email=…`, which now shows
  three steps and one "send the confirmation link" button (existing `POST /auth/resend-verification`, rate limit
  unchanged); the e-mail's link confirms as before. Signed in, the page leads back to the account; the account page
  reads the user again once on opening while the e-mail is unconfirmed (a confirmation made from the link raced the
  session restore and still showed "unconfirmed").

## 9za. Platform creates an academy with its owner (owner decision 2026-11-29)

- "Add academy" on the platform academies list opens a form: academy (name, link, main sport, plan, phone, e-mail,
  address) and owner (name, e-mail, phone, first password typed or generated). The owner gets the sign-in details
  by e-mail with the same "account created" message as an added admin and must change the password at first sign-in.
- `POST /platform/academies` (platform super admins): one transaction runs `platform_provision_account` (owner
  account) then the new definer function `platform_create_academy` (migration `20261129140000`, additive): ACTIVE
  academy, main branch, OWNER membership, subscription on the chosen active plan (else STARTER). The sport is recorded
  afterwards as for an approved application. A link used by an academy or by an application under review is a 409;
  an e-mail that already has an account is 409 `EMAIL_ALREADY_EXISTS`; either way nothing is left behind.
- DB checks CA-01..05 in `tests/platform-create-academy.sql` (CI).

## 9zb. Live updates for platform admins; "open academy" (owner decision 2026-11-29)

- Live updates: `GET /v1/realtime/stream` (server-sent events, JWT) pushes "something changed" — `notification`
  (a notification was created for this user) and `applications` (an academy application was submitted, reviewed or
  answered) — never data; pages reload through the usual API. `RealtimeService` delivers through Redis pub/sub when
  configured (every API instance), else on its instance. Streams end every 10 minutes and reopen (sign-in checked
  again); a 25 s heartbeat keeps proxies open. The web proxy (`app/v1/[...path]/route.ts`) streams `text/event-stream`
  answers instead of buffering them. `RealtimeUpdates` (root layout) keeps one stream per signed-in tab, renews an
  expired sign-in before reopening, and reloads what was missed after a drop or when the tab comes back.
- Notifications to platform staff go through `NotificationsService.notifyPlatformStaff`: each admin on their own (one
  failure no longer skips the rest) — new application, applicant reply, and now a review ("X approved / rejected /
  sent back ... by NAME", not sent to the reviewer). Applications show "reviewed by NAME, time"
  (`reviewedByName`); a review form open on an application another admin just reviewed closes and says who did it.
- The academies list's "support session" button (it only wrote an audit entry and gave no access) is replaced by
  "open academy" (same as the academy switcher, audited as PLATFORM_ACADEMY_OPENED). The support-access endpoint is
  kept unchanged for API compatibility.
- Verify on Railway after deploy: the stream passes Railway's edge (local test: another admin saw a review in 0.9 s).

## 9zc. Every coach works in one branch; a clear "Staff" entry (owner decision 2026-11-29)

- Cause of "This role must be assigned to a specific branch": the API scopes every coach request to the coach's branch
  (TenantGuard, `BRANCH_REQUIRED`), but the add-staff form never asked for a branch, so a coach created there could
  open no academy page at all.
- Add-staff form: a coach needs a branch (chosen in the form, preselected when the academy has one); an admin works in
  every branch and gets none. The API refuses a coach without a branch (400) or with a branch of another academy, in
  `POST /tenants/staff-accounts` and `POST /platform/users/invite`.
- New `PATCH /tenants/memberships/:id/branch` (`staff.manage`, audited STAFF_BRANCH_CHANGED): the staff list shows each
  coach's branch as a list to change it; a coach without one shows "no branch" in red — this is how existing coaches
  created without a branch are repaired.
- A coach without a branch now reads a clear message in Arabic/English (`lib/http/api-messages.ts`) instead of the API's
  English text.
- Sidebar: "Staff" (`staff.manage`) opens Settings → Staff, whose "Add staff" button is now the primary button.
- The platform "invite user" form no longer offers COACH (it cannot list an academy's branches); coaches are added
  inside the academy.

## 9zd. Registering a player: academy, then branch (owner decision 2026-11-29)

- Platform staff: the new-player form starts with an "Academy" field (every active academy; the open one
  preselected); the branch list then shows that academy's active branches, the player is created in it, and the
  player's page opens inside that academy. A "Register a player" button on the platform dashboard opens the form.
- Academy owner and admin: no academy field; the branch list is their academy's branches only (as before, scoped by
  the API, which also re-checks the branch belongs to the academy and pins a coach to their own branch).
- A branch is preselected only when the academy has one; otherwise it is chosen explicitly.
- `request()` gained a `tenantId` option (one request for another academy, own cache key); used by
  `branches.list`, `players.create` and `tenancy.getProfile`.

## 9ze. App icon from the logo; Arabic logo (owner request 2026-11-29)

- The installed-app icons (`icon-192.png`, `icon-512.png`, `apple-touch-icon.png`) were a placeholder ("A" on green);
  they are now rendered from the logo symbol on the brand background, plus `icon-maskable-512.png` (symbol inside the
  Android safe zone) and a new `favicon.ico`. iOS gets a full-square 180 px PNG (it rounds the corners itself).
- The dynamic `app/icon.tsx` / `app/apple-icon.tsx` routes (rounded corners that iOS shows black) were removed; the
  manifest, `layout.tsx` icons and the service-worker pre-cache point at the PNGs.
- `SportexusLogo` shows an Arabic wordmark when the page is Arabic: «سبورت» + «كسس» (same colour split as Sport/exus),
  «منصة الأكاديميات الرياضية», the symbol on the right; `lang` overrides the page language.
- An installed app keeps its old icon until it is re-added to the home screen (iOS) or the browser refreshes the
  manifest (Android).

## 9zf. Responsive pass: phones and tablets (owner request 2026-11-29)

- Audit: every page of every role (public, platform, academy owner, coach, player, guardian) at 360, 390, 768 and
  1024 px, measuring page-level horizontal scroll, elements outside the screen, the notifications panel and every
  header menu. After the fixes: no page scrolls sideways and every panel/menu stays on screen at all four widths.
- Notifications: on phones the panel spans the screen under the top bar (list height fits the screen); from `sm` it
  sits under the top bar at its end side instead of being anchored to the bell (it overflowed by 31 px on tablets).
- Dialogs (33 overlays in 22 files, incl. the shared `Modal`/`PromptModal`): `items-start` + `[&>*]:my-auto` and
  scrolling, so a form taller than the screen scrolls from its title to its save button (the top was cut off and some
  overlays did not scroll at all). Checked at 360x640 for "add staff" and "new academy".
- `input, select, textarea { min-width: 0 }` (globals.css): a field next to a button no longer pushes the button out
  (account e-mail badge, scanner manual code).
- Public header: compact logo (no subtitle, smaller wordmark) and no chevrons on phones; landing footer links wrap;
  storage/governance action bars stack below `lg`; staff rows wrap long e-mails.

## 9zg. Found while recording the demo videos (2026-11-30)

Fixed:

- Evaluations: the page required a criteria template although the API does not; a new academy has none, so no
  evaluation could be written there (the error showed off-screen). The template is optional now ("basic criteria").
- Group form: the age field's placeholder said "group name".
- New player: the enrollment start date defaulted to the UTC date (yesterday after midnight in Egypt); it is the
  device's date now.

Open (not changed yet):

- E-mails are English unless `MAIL_LOCALE=ar` is set on the API (deployment setting).

The other four issues found here were fixed on 2026-11-30 (§9zh).

## 9zh. Menu that stays put, faster navigation, open issues closed (owner request 2026-11-30)

Problem: clicking a menu entry looked like a small page refresh and the menu jumped back to the top. Cause: every
page rendered its own `AppShell` (menu + top bar), and every route's `loading.tsx` rendered another one, so a single
click unmounted and rebuilt the frame twice: the menu lost its scroll and briefly showed expanded, the notification
badge reset to 0 and was fetched again, and the entrance animation replayed.

- **Persistent frame.** `AppShellFrame` (root layout) owns the menu, the top bar and the scrolling content area and
  stays mounted across pages. A page's `<AppShell breadcrumbs>` keeps its API but only registers with the frame (layout
  effect, before paint). The server render decides from the route list `SHELL_ROUTES` (`components/layout/AppShell.tsx`)
  so the first paint already has the frame; afterwards the registered pages decide (login, landing, etc. never
  register). The wrappers around the page are the same elements with or without the frame, so showing or hiding it
  never remounts the page. A new pathname scrolls the content to the top and closes the mobile drawer (both used to
  come from the remount). Outside the frame (a page rendered alone) `AppShell` still renders the full frame.
- Menu scroll position and collapsed state are also remembered across remounts (module scope), so a full reload does
  not flash the expanded menu after the first page.
- **Platform console:** the 7 data sources fill their own tab as each arrives (`loaded` set) instead of every tab
  waiting for the slowest; a tab shows a skeleton until its data is in, instead of an empty "no data" state. The tab
  is read from `?tab=` during render (no first paint of the Academies tab).
- **Skeletons** where loading showed blank or text: platform payouts table, storage tab, coach's week schedule.
- **Measured** (production build, local API and database, owner account): menu clicks render the next page in
  65–140 ms; every API call of the owner, platform, coach and guardian pages answers in under 150 ms; route bundles are
  ~190–230 kB first load. Slowness on the hosted site is therefore network distance (browser ↔ Railway, Railway ↔
  Neon), not the code; the hosted latency was not measured here (no production URL in the docs).
- **Open issues from §9zg closed:** evaluations without a date are dated on the academy's day (tenant time zone);
  the web's "today" defaults and filters use the device date (`lib/dates.ts`; quick attendance, scanner, new session,
  add to group, transfer, subscription due date, new player); `academySlugFromName` (shared) writes Arabic academy
  names in Latin letters (`أكاديمية النسور` → `academy-alnsor`) for registration and the platform form; the weekly
  e-mail isolates signed numbers as LTR and carries the Arabic wordmark in Arabic; the dashboard Reports tile shows this
  week's attendance rate.

Files: `frontend/src/components/layout/{AppShell,Sidebar}.tsx`, `frontend/src/app/{layout,platform/page,dashboard/page}.tsx`,
`frontend/src/components/platform/{PlatformPayoutsTab,StorageTab,CreateAcademyModal}.tsx`,
`frontend/src/features/coach/components/CoachWeekSchedule.tsx`, `frontend/src/lib/dates.ts`, the pages listed above,
`packages/shared/src/schemas/academy-slug.ts`, `backend/src/modules/{evaluations,email,auth}`.
No API, database or business-rule change.

## 9zi. Release workflow fixed (2026-11-30)

The "Release & Deployment / Production Release Quality Gate" check failed on every push to `main` since Phase 3A.2
(2026-11-16): its database steps still ran `tests/runtime-role-setup.sql`, which M2/M3 replaced with
`runtime-role-create.sql` (run before the migrations). The gate now runs the same database sequence as `ci.yml`
(runtime role, migrations, drift, every security and boundary suite). Its second job synced deployment branches for the
old Hostless staging and waited for its health URL; Hostless is gone (404) and Railway deploys `main` itself and
reports each deployment on the commit, so that job was removed and the workflow is read-only
(`scripts/sync-release-branches.js` kept). Note: Railway builds do not stamp `version.json` (the live one is from
2026-11-14), so the deployed commit cannot be checked there.

## 9zj. Release stamp and old hosting leftovers (2026-11-30)

- **Every release had the same build id.** The Railway image build has no `.git` and none of the release variables,
  so `generate-version.js` kept the committed `version.json` (2026-11-14): the live site reported that commit, the
  Next build id and the service worker's cache name (`sw.js` VERSION) never changed, and the update check
  (`ServiceWorkerRegistrar` compares `/version.json` with the running build) never saw a new release, so installed
  apps could keep old cached files. Now both web Dockerfiles stamp on every image build
  (`SPORTEXUS_STAMP_VERSION=1`, `node scripts/generate-version.js`), the commit comes from `COMMIT_SHA`,
  `RAILWAY_GIT_COMMIT_SHA` (declared as `ARG`) or `GITHUB_SHA`, and a release build always gets a new build id (an
  unknown commit is labelled `unknown`, never the old one).
- **Hostless leftovers removed:** `scripts/sync-release-branches.js`, `scripts/deploy-hostless-staging.js`,
  `.env.staging.example` (only the removed deploy job and each other used them). The API's default `CORS_ORIGIN` no
  longer trusts the old Hostless staging domain (that domain is not ours any more); deployments set `CORS_ORIGIN`.
- **CI runs on `develop`** too (it ran only on `main` / `feat/**`), so the working branch is checked before a merge.
- Old branches deleted (owner, 2026-11-30): the 17 old remote branches and 3 local ones; only `main` and `develop`
  remain. Every commit not on `main` was a merge commit or a Hostless sync. `render.yaml` stays as the alternative host
  (decision 2026-11-27).
- **Release gate, Compose step:** `deploy.yml` and `release.yml` now pass the placeholder `INTERNAL_PROXY_SECRET` that
  `docker-compose.prod.yml` requires (as `ci.yml` already did); the step had never run because earlier gate steps
  failed first.

## 9zk. Narrated product tour behind "Request a demo" (2026-11-30)

- **Owner request:** the landing header's "طلب عرض تجريبي" should open a video that explains the whole application, with
  a male voice. Owner choices: Microsoft's Egyptian neural voice _Shakir_ (edge-tts; only the narration text is sent to
  the speech service), and "video, then the form".
- **Before:** the button linked to `#demo-request`, an anchor that no longer exists (the old demo form was removed), so
  it did nothing. There is no demo-request form; the academy application (`/register`) is the real "form", so the tour
  ends on it.
- **Video:** `frontend/public/media/sportexus-tour.mp4` (2:58, 1280x720 H.264 + AAC, 9.2 MB), 13 scenes recorded from
  the local demo data: landing, platform owner (academies, applications, plans), academy dashboard, branches / groups /
  sessions, player profile, live quick attendance, evaluations, finance, reports, staff and roles, coach (phone),
  player + guardian (phones), outro and an end card. Arabic captions `sportexus-tour.ar.vtt`, poster
  `sportexus-tour-poster.jpg`. Recording and assembly scripts are not part of the repo (scratchpad, Playwright + an
  ffmpeg container); to remake the video, record again against demo data.
- **Web:** `components/ProductTourModal.tsx` (video with controls, captions track, end screen with "register your
  academy" / "watch again", footer actions; the video is capped at ~60% of the screen height so the actions stay
  visible on laptops). `Navbar.tsx` renders it **outside** the header, whose backdrop blur would otherwise trap the
  fixed overlay inside the bar. New `landing.tour*` labels in both languages. The service worker does not cache
  `/media` (network only), so the video is never stored in the offline cache.
- **Tests:** `ProductTourModal.test.tsx` (4); browser check in Edge (H.264, like visitors' browsers), Arabic/light and
  English/dark: opens full screen, plays with sound, full length, 30 caption cues, end screen, watch again, Esc closes,
  link to `/register`, no page errors (20/20). Web suite 455 passing.
- **Open (first cut):** the header button was hidden on phones; English names in the seed data appear in the video.

### 9zk.1 Arabic and English cuts, clearer voices, button on phones (2026-11-30)

- **Owner request:** "a real person's voice, clear speech, once in Arabic and once in English, and show the button on
  mobile". A real voice needs a human recording; the owner chose the clearest available synthetic voices instead:
  Arabic in **Modern Standard Arabic** (`ar-SA-HamedNeural`, rate -2%) instead of the Egyptian dialect, English in
  `en-US-AndrewMultilingualNeural`. Only the narration text goes to the speech service. The Arabic script was rewritten
  in MSA; the closing line now matches the end screen ("register your academy") instead of "request a demo".
- **Media (replaces the first cut):** `frontend/public/media/sportexus-tour.{ar,en}.mp4` (Arabic 3:05 / 9.3 MB over the
  Arabic interface; English 2:19 / 9.0 MB over the English interface), `sportexus-tour-poster.{ar,en}.jpg`,
  `sportexus-tour.{ar,en}.vtt` (24 cues each, timed from the speech service's sentence boundaries). Same 13 scenes;
  the scene pacing scales to each narration's length.
- **Web:** `ProductTourModal.tsx` picks the cut, poster and captions by interface language (`productTourMedia`); the
  `<video>` is keyed by language so switching language loads the other cut. The navbar button is now shown on phones:
  below `sm` it reads "جولة" / "Tour" and the login link "دخول" / "Sign In" (full labels stay as `aria-label`), and below
  400px the header logo keeps only its symbol (`SportexusLogo compactOnMobile`, `max-[399px]:hidden` on the wordmark)
  so the actions fit; checked at 320 / 360 / 375 / 390 / 412 px in both languages, no horizontal overflow. New labels:
  `common.requestDemoShort`, `common.loginShort`; `landing.tourDesc` updated, `landing.tourCaptions` is "English" in
  English.
- **Tests:** `ProductTourModal.test.tsx` (6: both cuts, their files, labels); Edge browser check 40/40 (Arabic and
  English, desktop 1366x768 and phone 390x844: button, opens, plays with sound, correct cut and length, captions in the
  same language, end screen, watch again, Esc, `/register`, no page errors). Web suite 457 passing; tsc and ESLint clean.
- **Open:** a recorded human voice can replace either narration later without re-recording the picture; the seed data
  still has some English names in the Arabic cut and Arabic names in the English cut.

### 9zk.2 Staff scene follows the three staff roles (2026-12-01)

- **Owner report:** the tour's staff scene still showed branch manager, receptionist, accountant and a "Viewer", and the
  narration listed "manager, accountant, reception and coach", although the 2026-11-24 decision (migration
  `20261124110000_simplify_tenant_roles`) left three roles: OWNER, MANAGER (admin, no money) and COACH.
- **Root cause:** `packages/database/scripts/seed-demo.cjs` still created the retired roles, so every demo database
  (and the video recorded from it) showed them.
- **Fix:** the seed now mirrors the migration: Karim, Sara and Hala are MANAGER (no branch on the membership; Karim stays
  the Nasr City branch manager on the branch record via `managesBranch`), and the viewer account is no longer created
  (17 demo accounts instead of 18; `youssef.viewer@example.com` is gone). Scene 10 of both cuts was re-recorded with new
  narration: "three clear roles: the owner sees everything, money included; admins run branches, players and sessions;
  coaches see only their own groups". New lengths: Arabic 3:06, English 2:22; captions regenerated. Edge check 40/40.

### 9zk.3 The tour tells the academy's story: from registration to the first attendance (2026-12-01)

- **Owner request:** the video should show, while narrating, how an academy registers and how it starts operating with
  staff, branches, groups and sessions, and should show the attendance feature.
- **New scenes (both cuts, recorded on a fresh demo academy per language, "أكاديمية النسور الرياضية" / "Eagles Sports
  Academy"):** intro; registration on `/register` with the e-mail code; platform approval; the owner adds a branch; adds
  an admin and a coach (with branch); adds players; creates a group, assigns its head coach and players and sets the
  fixed weekly timetable; the coming weeks' sessions on the group page (with cancel / move one week); the coach on a phone
  during the attendance window taps "quick attendance" and marks present / late / absent; the office sees the session
  sheet, and the QR scanner. Kept from the previous cut: evaluations, finance, reports, player + guardian, outro.
- **Note for future recordings:** timetable sessions are listed on the group page and in today's sessions; the
  attendance session record is created only when attendance opens in its window (`AttendanceTodayService`), so the
  sessions page is empty for a brand-new group. Registration e-mails must be on a domain that receives mail (the form
  checks it), so the demo addresses are invented `*.demo@gmail.com` ones; the local stack never sends mail
  (`MAIL_PROVIDER=dev`).
- **Media:** Arabic 4:17 (11.6 MB), English 3:26 (10.6 MB), captions 36 cues each; long actions are played up to 1.6x so
  the picture follows the narration. `landing.tourDesc` updated. Web suite 457 passing; Edge check 40/40.

## 9zl. Quick attendance in the side menu, dark date fields, pinned top bar on phones (2026-12-07)

- **Owner request:** a "quick attendance" entry in the side menu for whoever may take attendance, opening the sessions
  page with today's sessions in order of time and the take-attendance action only for the session whose time is near;
  the sessions filters' text white in dark mode; the top bar pinned while scrolling on phones.
- **Quick attendance:** `Sidebar.tsx` entry "الحضور السريع" → `/sessions?tab=today`, shown with `attendance.mark`
  (owner, admin, coach; platform staff never take attendance, so they don't see it). `/sessions?tab=today` shows
  `TodayAttendanceSection` (new) instead of the full list: `GET /attendance/today` through the existing
  `TodaySessionsList`, now sorted by start time (previously open → upcoming → ended; this also applies to the coach
  workspace). The take-attendance button still appears only inside the attendance window (15 minutes before the start
  until the end); other sessions show "opens at …" or "closed". A coach sees only his groups (API scope). Sidebar links
  now carry `aria-current="page"`.
- **Dark date fields:** `globals.css` sets `color-scheme` from the app theme (`:root` light, `[data-theme='dark']` dark)
  instead of the device's (`select { color-scheme: light dark }` removed), so native fields (date / time, pickers)
  draw light text in the app's dark mode everywhere. The sessions date filters also got visible "من / إلى" labels:
  an empty date field on iPhone shows no hint at all.
- **Pinned top bar:** `AppShell` uses `h-dvh` instead of `h-screen`; on iPhone 100vh is taller than the visible screen
  under Safari's bars, so the page itself scrolled and took the top bar with it.
- **Tests:** `TodaySessionsList.test.tsx` (order by time; only the open session gets the button); web suite 459 passing;
  local browser check 17/17 (owner desktop, coach phone in dark mode, English, platform owner without the entry, top bar
  after scrolling on a 390x844 phone, date-field colour scheme in both themes).

## 9zm. Branch-wide quick attendance (2026-12-28)

- **Owner request:** taking attendance should be fast: the coach sees every player whatever the group, can register a
  new player on the spot (marked in this attendance), a player added from the player form shows up when he comes
  back, and when he finishes the players are split by group and each group's session is created from who attended.
  A group page can also take a brand-new player directly.
- **Owner decisions (2026-12-28):** all players of the **coach's branch**; a player goes to the one of his groups that
  trains today (or his only group), otherwise the coach picks; a group's **unmarked members are recorded absent**;
  available **any time today**, each session at the group's timetable time for today, else the time it was taken
  (90 minutes). The 15-minute window still applies to the per-session sheet. **Coaches may register a new player here
  only** (into their branch and the chosen group); they still have no general `players.create` / `groups.manage`.
- **API** (`attendance.mark`; owner, admin, coach; platform staff excluded as before), `QuickAttendanceService`:
  - `GET /attendance/quick/roster?branchId=`: branch players (active enrollment), their groups, which groups train
    today, and today's existing marks (so the screen resumes).
  - `POST /attendance/quick/players`: checks the group (branch, capacity) first, then the regular
    `PlayersService.createPlayer` (no sign-in accounts from here) and `GroupsService.assignPlayer`.
  - `POST /attendance/quick/finish`: per group, reuses today's session of its slot (or the one already held today),
    else creates it; writes the marks, records unmarked members absent, skips a member of two groups who trained with
    the other one, writes `attendance_events` for every change and an audit entry per session. Idempotent: finishing
    again updates the same sessions. Refused for another day, another branch, a player outside the branch, a group of
    another branch, or a session closed by staff.
- **Web:** `/attendance/branch` (side menu "الحضور السريع", replacing the today's-sessions view of 9zl): search, group
  filter (groups training today flagged), one tap per status, "rest present", inline "new player"
  (`QuickNewPlayerModal`, the shared player fields), group choice only when needed, marks kept on the device until
  finish (`features/attendance/quick-roster.ts`) and the list reloads when the screen is shown again; a confirmation
  previews each group (incl. who will be recorded absent), then a per-group summary links to each sheet. The
  `?tab=today` view on `/sessions` and `TodayAttendanceSection` were removed (that entry now opens this screen).
  Group page: "لاعب جديد" registers and adds to the group in one step (players.create + groups.manage).
- **Tests:** API `quick-attendance.service.test.ts` (9); web `quick-roster.test.ts` (5) and the page-access map; API
  suite 546, web 466 passing; local browser run 27/27 (coach phone in dark mode across two groups incl. one he does
  not coach, a player registered from the form mid-attendance, inline new player, preview, DB check of both sessions,
  re-finish without duplicates, coach still without the player form, group-page new player, platform owner without
  the entry).
- **Open:** no offline mode on this screen yet (the per-session quick sheet keeps its offline queue).

### 9zm.1 Every branch, for everyone who takes attendance (2026-12-28)

- **Owner request (same day):** show every player of every branch, and apply the system to everyone who can take
  attendance. The roster is now academy-wide for the owner, the admin and the coach (the coach's branch pin is lifted
  on this screen only, `academyWideContext`), with a branch filter and group names carrying their branch.
- **Rule kept:** a player's mark can go only to a group of a branch he is enrolled in (`branchIds` in the roster; the
  API refuses otherwise), so reports and fees follow the branch; a new player is enrolled in the chosen group's branch.
- **API changes (not yet released):** `GET /attendance/quick/roster` takes no branch and returns `branches`, groups
  with `branchId`, players with `branchIds`; `quick/players` and `quick/finish` no longer take `branchId`; finish
  sessions carry `branchName` and `canOpenSheet` (false for a coach on another branch, whose sheet stays scoped).
- **Web:** the dashboard's "quick attendance" button opens this screen too. Draft key per academy and day.
- **Tests:** API 10 (incl. a coach recording another branch's group, refused when the player is not enrolled there),
  web 6 in `quick-roster.test.ts` (group options follow the player's branches); browser run 31/31 (coach sees all 10
  players of both branches, records a Zayed player, no sheet link for that branch; owner filters by branch).

### 9zm.2 Quick attendance button in the top bar (2026-12-28)

- **Owner request:** the quick attendance button clearly visible to everyone who can take attendance.
- **Web:** `Topbar.tsx` shows a green "الحضور السريع" / "Quick attendance" button (short "حضور" / "Attend" on phones) on
  every app page for users with `attendance.mark` (owner, admin, coach; platform staff never), hidden on the quick
  attendance page itself. The dashboard's own button was removed (one button for one thing, owner decision
  2026-11-28); the side-menu entry stays.
- **Tests:** browser run 29/29 (coach, owner and admin, Arabic and English, 320 / 360 / 390 / 1366 px: visible, inside
  the screen, no top-bar overflow; opens the screen; hidden on it; shown on other pages; no second button on the
  dashboard; platform owner without it). Web suite 467 passing.

## 9zn. Erase an account for good (2026-12-28)

- **Owner request:** delete an account from the platform entirely. Chosen design (owner): wipe the person, keep the
  history; **platform owner only**.
- **Database:** migration `20261228100000_platform_erase_user` (additive): `users.erased_at` and the SECURITY DEFINER
  function `platform_erase_user(target, reason)` (owner check, not self / not platform staff / not twice, then the wipe,
  revocations and unlinking in one transaction; see BUSINESS_LOGIC §2.7a). It runs on the live database at the next API
  deploy (migrations run at API startup); it changes no existing row until the function is called.
- **API:** `POST /platform/users/:id/erase` (`PlatformOwnerGuard`), body `{ confirmEmail, reason }`; the service checks
  the typed e-mail, calls the function, maps its errors and writes `PLATFORM_USER_ERASED` with a masked address.
  `PlatformUserItem.erasedAt` added.
- **Web:** platform → Users: "مسح الحساب" for the platform owner only (not on his own row or platform staff),
  `EraseAccountModal` (type the e-mail, reason, warnings); erased rows show "محذوف" without actions. The success
  message is shown after the reload (the reload clears the feedback line; the other user actions on that page still
  set their message before reloading, so theirs flash away: pre-existing, not changed here).
- **Tests:** API `platform.service.test.ts` (+3); web suite 467; local browser + database run 17/17 (administrator
  without the button, no button on own row / staff, e-mail confirmation, wipe, revocations, history counts unchanged,
  masked audit, the open session ends, sign-in refused, address free, second erase refused).

## 9zo. QR inside quick attendance, closing on finish, change requests (2026-12-28)

- **Owner request:** "quick attendance is the QR attendance: merge them; when a session closes it is closed for good,
  no change without approval." Owner choices: scan button inside quick attendance; the session closes when "finish" is
  tapped; the coach or the admin requests, the academy owner approves.
- **Database:** migration `20261228110000_attendance_change_requests` (additive): enum
  `AttendanceChangeRequestStatus`, table `attendance_change_requests` (tenant RLS, one pending request per player and
  session, no DELETE for the runtime role). Runs at the next API deploy.
- **API:** `POST /attendance/quick/scan` (card → player, PRESENT / LATE); `quick/finish` closes each session it writes
  and refuses any closed session (`ATTENDANCE_CLOSED`); roster: `today.sessionId` / `today.locked`,
  `group.closedToday` / `closedSessionId`. `AttendanceChangeRequestService`: `POST/GET /attendance/change-requests`,
  `POST .../:id/approve|reject` (owner only, decided once, applied through corrections, notifications both ways,
  audit). `attendance.correct` removed from MANAGER (owner only).
- **Web:** quick attendance: "مسح كارت" (`QrCameraScanner`: BarcodeDetector or jsQR, typed-code fallback), locked rows
  with "طلب تعديل" / owner "تعديل", finish blocked for a new mark in a closed group's session; `?scan=1` opens the
  camera once. `AttendanceCorrectionDialog` now sends change requests (sheet + quick). New page
  `/attendance/requests` (owner approves / rejects with an optional note; others see their own). Menu: "طلبات تعديل
  الحضور" replaces the QR scanner; `/attendance/scanner` redirects to quick attendance with the camera; scanner links on
  the dashboard and sessions page removed, others repointed; command palette updated. Notification texts translated.
- **Removed with the old scanner page:** its offline scan queue and live counters (quick attendance saves on finish;
  the per-session quick sheet keeps its offline queue).
- **Tests:** API 558 (+ change requests 7, quick finish closing / closed refusal); web 472; browser + database run 22/22
  (menu, old link, card scan present / late, unknown card, close on finish, locked rows, reload does not reopen the
  camera, coach request pending + owner notified, duplicate 409, admin "request change" only and 403 on approve /
  correct, owner approves → record + correction + coach notified, owner's own change applies at once).

### 9zo.1 Revised the same day: admins and allowed coaches change directly; camera open with manual marking

- **Owner (follow-up):** "the admin edits normally, a coach too if allowed; a coach who is not allowed sends a request
  that reaches the admin; the camera stays open and whoever is scanned shows his status at once, and what I enter by
  hand works too: both options".
- **Changes:** `attendance.correct` back on MANAGER (matrix unchanged). New `tenant_memberships.can_correct_attendance`
  (in the same, not yet released migration `20261228110000`), `PATCH /tenants/memberships/:id/attendance-correction`
  (staff.manage), a toggle on the staff list, `canCorrectAttendance` in the membership summary and
  `canCorrectDirectly` in the quick roster. Change requests: created directly-applied for owner / admin / allowed coach,
  otherwise pending and notified to the admins and the owner; approve / reject by an admin or the owner.
- **Quick attendance:** the camera panel sits on the page, open from the start (closable), with the last scan's result
  shown at once; manual marking works at the same time. The camera error message is shown in the screen's language.
- **Fixed for CI:** the change-requests migration now matches the Prisma schema (no id default, Prisma foreign-key
  names): `prisma migrate diff` exit 0 on a fresh database.
- **Tests:** API 560, shared 62, web 472; browser + database run 24/24 (camera open with manual marking, scan, close on
  finish, locked rows, coach request → admin + owner notified → admin approves, admin's own change at once, owner allows
  the coach from the staff list → his change at once, owner's change at once).

## 9zp. Prisma CLI uses DATABASE_ADMIN_URL (2026-12-29)

- **Problem:** `prisma.config.ts` meant to run the CLI on `DATABASE_ADMIN_URL`, but Prisma 6 ignores a config
  `datasource` that has no `engine: 'classic'`, without any warning. The CLI used the schema's `DATABASE_URL`, so
  migrations meant for Neon ran against the local database (§9l incident). On Render, `pnpm db:migrate:deploy` would
  have used the runtime role. The Docker image was not affected: `docker-entrypoint.sh` sets `DATABASE_URL` itself.
- **Fix:** `engine: 'classic'` added; unit test `packages/database/src/prisma-config.test.ts`.
- **Rule:** `DATABASE_ADMIN_URL` (shell or `packages/database/.env`) wins over `DATABASE_URL`. The CLI still does not
  read `backend/.env`, so on a laptop it stays on `packages/database/.env` (local) unless told otherwise. Check the
  `Datasource` line it prints before applying migrations.

## 9zq. One session per quick attendance, payments on the screen, optional reason (2026-12-29)

- **Owner:** paying during quick attendance should be easy (type the amount), never required per session, and money still
  owed should show in the payments / transactions page; finishing should make one session with the players in sections by
  group, not a session per group; the reason for a change is optional. Follow-up answers: payments by the **owner and the
  admins**; **one session for all branches**.
- **Database:** migration `20261229100000_one_session_per_quick_attendance` (additive): `attendance_sessions.sheet_id`
  (every existing session gets its own), index, `reason` nullable on `attendance_corrections` and
  `attendance_change_requests`, and its length check dropped. **It must be applied before this code runs.**
- **Technical decision:** a session's groups stay rows of `attendance_sessions` sharing `sheet_id`, instead of a session
  without a branch: branch permissions, RLS portal policies, reports, cashier and evaluations keep working unchanged.
- **API:** `GET /attendance/sheets/:sheetId`, `POST /attendance/quick/payments`; `GET /attendance/sessions` returns one
  item per sheet with `sections`; `quick/finish` returns `sheetId`; `quick/roster` returns `canRecordPayments` and, for
  those users only, `money`; `GET /finance/player-subscriptions?unpaid=true`; `branchId` optional on
  `payments/collect`. New permission `payments.quick_record` (owner, admin).
- **Web:** payment row on `/attendance/branch`, new page `/attendance/sheets/[sheetId]`, combined card on `/sessions`,
  "Unpaid by players" on `/finance`, optional reason in the correction dialog and the requests page.
- **Bugs fixed on the way:** "Collect" on the finance page sent the academy id as the branch when the owner has no branch,
  so the payment failed; reversing a payment larger than the balance invented a debt.
- **Verified:** unit suites, lint, typecheck, build; the whole flow over HTTP and in a browser on a temporary clone of the
  local database with a role subject to RLS. **Not run:** the SQL suites of `packages/database/tests`.
- **Known:** sessions finished before this change stay one per group. The group sheet (`/attendance/sessions/:id`) still
  shows a player's subscription balance to coaches, as before.

## 9zr. Session payments, new player's group, another session on the same page (2026-12-30)

- **Payments missing from the session:** quick payments were saved without `session_id`, so the session's cashier stayed at
  zero, and an amount typed without pressing "Record" was not saved by finishing. Finishing now records the typed amounts
  and links the players' payments of today to the session (existing column, **no migration**). `quick/payments` accepts
  `sessionId` for a payment made after finishing; `GET /attendance/sheets/:id` returns `collected` and `paid` (owner,
  admins).
- **New player in the wrong group:** the form reset itself to a default group whenever the page behind it re-rendered
  (returning to the tab reloads the list; a scanned card). The form's state now lives only while it is open, and no group
  is preselected unless the list is filtered by one.
- **Another session:** `quick/finish` accepts `newSession` and `sheetId` (repeating an id returns the saved session).
  "New session" on `/attendance/branch`; the choice survives a reload.
- **Files:** `quick-attendance.service.ts`, `attendance-roster.service.ts`, `schemas/attendance.ts`, `quick-roster.ts`,
  `QuickPaymentRow.tsx`, `QuickNewPlayerModal.tsx`, `/attendance/branch`, `/attendance/sheets/[sheetId]`.
- **Verified:** unit suites; the flow in a browser and over HTTP on a temporary clone of the local database with a role
  subject to RLS.
- **Known:** payments recorded before this change stay outside their sessions (they are in the finance page).

## 9zs. Monthly subscriptions on quick attendance, automatic renewal (2026-12-30)

- **Owner:** show whether a player paid, what is left, and how many months add up; close recording once he is paid up until
  his next month. Answers: fee = a plan or a typed amount; the first month counts from the first attended session; old
  subscriptions owe every month passed since; a month without attendance is owed.
- **Technical decision:** a period is a row of `player_subscriptions`, so finance, the portal's dues and online payment work
  unchanged. **No migration.** `finance/subscription-renewal.ts` (rules) and `subscription-renewal.job.ts` (hourly,
  `SUBSCRIPTION_RENEWAL=off` disables the job only).
- **API:** new `POST /attendance/quick/subscriptions` (`payments.quick_record`); `quick/roster` adds `plans` and
  `money.subscription`; `quick/payments` refuses more than what is owed; `POST /finance/player-subscriptions` answers 409 for
  a running period of the same plan; collecting without a subscription settles the oldest unpaid one.
- **On deploy, the months passed since each old subscription appear as debt within an hour.** The local API ran the job
  once on the Neon database of `backend/.env` during development (10 rows, notes `Renewed automatically`).
- **Known:** the price of a player who has already paid changes only by a new subscription from the finance page; the
  platform's count of active player subscriptions counts periods, not players.

## 9zt. Unified subscription for the academy, editing a player's subscription (2026-12-30)

- **Owner:** the owner or an admin sets one subscription for every player from the finance page and changes it later; a
  player who trains privately has his own; quick attendance shows it at once, with "Edit subscription" instead of asking
  for the month's amount. Answers: players without one count from their first attended session; a new fee starts with each
  player's next month; players on another amount keep it; an admin sees the subscriptions part of the finance page only.
- **Technical decision:** the unified subscription is a plan with `is_default`; renewal reads its current fee, so nothing is
  copied per player. A change saved for one player waits on his latest row.
- **Migration `20261230100000_unified_player_subscription`** (additive: three columns, one index, one check, one key). The
  API needs it: **deploy it before or with this version** (`docker-entrypoint.sh` does when `DATABASE_ADMIN_URL` is set).
- **API:** `GET /finance/subscription-settings`, `PUT .../unified`, `PUT .../players/:playerId` (`subscriptions.manage`, new);
  `quick/roster` adds `unifiedFee`; `quick/subscriptions` accepts `unified: true` and admins may edit an existing one.
- **Files:** `backend/src/modules/finance/{subscription-settings.service,subscription-renewal,finance.controller}.ts`,
  `quick-attendance.service.ts`, `packages/shared/src/schemas/player-subscriptions.ts`,
  `frontend/src/components/finance/SubscriptionSettingsPanel.tsx`, `QuickPaymentRow.tsx`, `SubscriptionFeeFields.tsx`.
- **Exemption (same day):** "Exempt from the subscription" in the edit choices of the finance page, quick attendance and the
  new-player form (`exempt: true`; `kind: EXEMPT`, `exemptFrom`). No migration.
- **Known:** a player
  stopped before the unified fee was set and activated after it is counted from his first attended session, the time away
  included.

## 9zu. Slow pages and clicks (2026-12-30)

- **Owner:** the site is very slow and loads on every page change and every click.
- **Cause 1, database round trips.** Queries are fast; the distance is not. A signed-in request made 10 to 32 sequential
  trips to the database (session, membership, then one query per relation). Fixed: `relationJoins` in `schema.prisma` (one
  statement per read with its relations) and `TenantGuard` uses the ACTIVE membership `JwtStrategy` read for the same
  request. Nothing is kept between requests: revoked sessions and suspended academies are still refused immediately.
- **Cause 2, pages always waited.** Every full load waited for `/auth/me` before asking for its data, and every page asked
  again after 25 s. Fixed: `contexts/auth-cache.ts` (last confirmed academy and role, display only; no redirect for a
  missing permission until the server confirms), `staleWhileRevalidate` + `useApiUpdates` (the last answer, up to 10
  minutes old, shows at once and is replaced when a newer one arrives), router `staleTimes` of 5 minutes. Taking attendance,
  quick attendance and reports still wait for the server. Any saved change clears the cache, and an answer asked for before
  the change is no longer kept.
- **Also fixed:** a member whose membership was revoked or suspended got a 500 instead of the reason (403); on Groups and Sessions, page 2 went back to page 1 with a second request; the groups search sent one
  request per letter.
- **Measured** (production web build, 100 ms per database trip, 200 ms browser latency; owner account): 407 to 229 trips for
  the same 20 requests; page seen before 2.4-5.3 s to under 0.1 s; first visit 2.6-3.9 s to 1.4-2.3 s; full reload of
  Players 5.3 s to 1.9-2.6 s. 324 responses of six roles compared before and after: identical except the audit log.
- **Cause 3, regions: open (owner).** The live web answers through Railway's US East edge (`x-hikari-trace: ...,iad1`) and
  `/v1/health/ready` (one database and one Redis call) costs about 190 ms more than `/v1/health`. The API, the database and
  Redis must be in one region (Frankfurt / Amsterdam for users in Egypt); it is the largest remaining gain.
- **Note:** the database in `backend/.env` is not the live one (no sign-in since 2026-11-27). Migrations reach the live
  database when the API starts (`docker-entrypoint.sh`); the backups in `backups/` are of the `.env` database.
- **Known:** `relationJoins` is a Prisma 6 preview feature; removing the line returns to one query per relation.

## 9zv. The academy's own logo and name across the app (2026-12-30)

- **Owner:** whoever registers an academy adds its logo and name, and the dashboard must feel like the academy's own platform.
- **Before:** `tenants.logo_url` was a typed link in the settings that no page showed.
- **Registration and settings:** `LogoPicker` takes a PNG, JPG or WebP from the device, shrinks it in the browser (512 px at
  most) and sends it. Optional at registration; without it the first letter of the name is shown and the dashboard offers
  the owner "add your academy logo". In the settings it is saved as soon as it is chosen (owner only, `tenant.update`).
- **Where it shows:** menu header, dashboard banner, phone top bar, browser tab (title and icon), and the platform's
  application review. The menu ends with "Powered by Sportexus". The academy switcher now appears only for members of several
  academies and platform staff.
- **API:** `POST /auth/register` accepts an optional `logo` (data URL); `PUT` / `DELETE /tenants/logo`; public
  `GET /academy-logos/:id`; memberships carry `tenantLogoUrl` and applications `logoUrl`.
- **Database:** migration `20261230110000_academy_logos` (additive): table `academy_logos` (RLS) and the function
  `academy_logo_content`. The logo belongs to the application, then to the academy on approval, in the same transaction. The
  type is checked from the bytes; SVG is refused (it can carry scripts); 300 KB at most. Stored in PostgreSQL because the
  project has no file storage and the servers' disks are not permanent.
- **Files:** `frontend/src/features/branding/`, `backend/src/common/academy-logo.ts`, `backend/src/modules/{tenancy,auth,platform}`.
- **Not covered here:** the public academy list. The portals, e-mails and colours followed in §9zw.

## 9zw. The academy's identity in the portals, e-mails and colours (2026-12-30)

- **Owner:** the player portal, guardian portal, e-mails and platform colours must carry the academy's identity too.
- **Colour:** `BrandColorPicker` in the settings (owner, saved on its own) and at registration (optional): the colour read from
  the logo in the browser, eight ready ones, any other, or back to the Sportexus colours. `academyPalette` (shared) makes a
  readable shade for the light and the dark theme from any colour (WCAG AA, 4.5:1, on the pages and under button text).
- **How it is applied:** `AcademyBrandProvider` sets `--ab-*` variables on `<html>` and `globals.css` maps the accents to them;
  the values are kept in the browser and applied before the first paint, and removed at sign-out. Green for present/paid,
  red for errors and the neutral surfaces do not change. Solid accent buttons now use `--accent-primary-fg` for their text.
- **Portals:** menu, top bar, browser tab, QR card and colours. A guardian with children in several academies sees the
  academy of the selected child. The guardian portal keeps its purple only for academies without a colour.
- **E-mails:** staff invitation, new account, enrolment, payment receipt, weekly report, guardian link, join request received
  and decided: logo, name, colour, and "<academy> via Sportexus" as the sender name (same address). Account and platform
  e-mails (codes, password reset, applications) stay Sportexus.
- **API (additive):** `brandColor` on `POST /auth/register`, `PATCH /tenants/profile` and the academy profile;
  `tenantBrandColor` on memberships; `tenantLogoUrl` / `tenantBrandColor` in the portal data; `academyLogoUrl` /
  `academyBrandColor` on the QR card.
- **Database:** migration `20261230120000_academy_brand_color` (additive): nullable `brand_color` (`#rrggbb`, CHECK) on `tenants`
  and `academy_applications`, INSERT grant on the latter's new column (security catalogue check 08 updated to match), and the
  definer function `academy_brand(uuid)` for e-mails sent without an academy context.
- **Fixed on the way:** `a { color: inherit }` sat outside the CSS layers and beat every text colour class on links (dark text on
  blue link buttons); it is now in the base layer. The browser tab went back to "SPORTEXUS" after a reload.
- **Known limits then** (WebP logos in Outlook, the installed app's icon, the QR card in the portal): solved in §9zx.

## 9zx. Installed app, QR card in the portal, logos in Outlook (2026-12-30)

- **Installed app (owner):** it carries the academy's name and logo; without a logo the Sportexus icon stays under the
  academy's name. `/manifest.webmanifest` is now a route (`lib/pwa/app-manifest.ts`): without a query it answers the same platform
  manifest as the file it replaces; inside an academy the page links to it with the name, logo id and colour. `/academy-icon/<logo
id>` draws the logo as square PNG icons (180, 192, 512, maskable) with `next/og`; a missing or broken logo falls back to the
  Sportexus icon. Platform staff visiting an academy keep the platform's app.
- **Already installed apps:** Android (Chrome) updates name and icon by itself, usually within days and after asking; an
  iPhone keeps the old ones until the app is removed and added again. Not tested on real phones.
- **QR card in the portal:** the portal context may only read `players`, so issuing a first card failed with 404 and the
  button stayed hidden. It is now issued in the academy's context, limited to the signed-in player's own record without a card,
  with the same audit entry (`PLAYER_QR_CARD_ISSUED`). No RLS or schema change.
- **Outlook on Windows:** logos are now saved as PNG (or JPEG for a photo that would be too large), never WebP. A logo already
  saved as WebP must be uploaded once more. Not tested in Outlook itself.

## 9zy. Many users at the same time (2026-12-30)

Request: every part fast and stable under a very large number of users. Measurements, host settings and rules:
`docs/operations/scaling.md`.

- **Row security** (migration `20261230130000_rls_evaluated_once`): the portal policies scanned the members of every
  academy on each request, and the platform-admin check ran for each row. Same rules, evaluated once per statement. 52
  behaviour checks pass identically on the old and the new policies, and the answers of 172 endpoint/role pairs are
  unchanged (`rls-performance-boundaries.sql`, in CI).
- **Indexes** (migration `20261230140000_scale_indexes`): attendance by player, sessions by group and date, and by date.
- **Counted by the database** instead of loading rows: portal attendance, finance dashboard, attendance reports,
  rankings, platform dashboard; the renewal check reads only players whose period may be over; finishing quick attendance
  writes players together.
- **Pool deadlock fixed**: 25 places wrote the audit log through a second connection while holding a transaction, so
  many payments at once stopped the whole API for 10 seconds. The audit entry is now part of the same transaction (undone
  with it). Invitation and welcome e-mails are sent after the commit.
- **Stability**: explicit pool size, heap by container memory, keep-alive longer than the proxies, open requests and live
  streams finish at a deploy, a forgotten rejection is logged instead of ending the process.
- No API contract or business rule changed.

Remaining: both migrations are not on any hosted database yet; the regions and the number of instances on Railway are
set by the owner; the session sheet's bulk mark and the offline sync still write player by player; the platform storage
page measures table sizes on every visit; the numbers come from one computer, not from the hosted environment.

## 9zz. Subscription and payments in the player and guardian portals (2026-12-30)

- **Before:** the portals showed only the unpaid periods. Price, discount, renewal and past payments were missing, the card
  vanished both when nothing was due and when loading failed, and the plan name was always empty (portal accounts cannot read
  an academy's plans under RLS).
- **Now:** `GET /v1/payments/family-accounts` (`payments/family-accounts.service.ts`) and the "Subscription and payments"
  section (`frontend/src/features/payments/components/FamilyAccounts.tsx`, `FamilyAccountCard.tsx`), which replaces
  `PaymentDues.tsx`. The numbers come from `describeSubscriptions`, the same function as the finance page and quick
  attendance. `GET /v1/payments/dues` is unchanged for pages still open on the old version.
- **Access:** players, subscriptions and payments are read as the portal user (RLS) with an explicit filter as well; plan names
  are read in the academy's context, only for the plans of those subscriptions. No migration.
- **Verified:** unit tests, four new checks in `rls-performance-boundaries.sql` (payments, plans), and player, guardian and owner
  accounts against a real database: same amounts as the finance page, a reversed payment marked, no notes or reasons sent.
  Online payment was not tried (no Paymob keys on the test server).

## 9zza. More load: identity in one call, faster web server (2026-12-30)

- **Found by measuring:** the database had room; the time went to the number of database calls per request and to rows wider
  than needed. The web server was a harder limit than the API: one process, 527 proxied API calls per second.
- **API:** `public.request_identity(uuid)` (migration `20261230150000`, additive) reads the user, active memberships and
  academies in one call instead of four, at every request, not cached. It runs with the caller's rights and puts the caller's
  context back. Heavy screens select only the columns they send; a guardian's timetable is read once for all the children.
- **Web:** `frontend/src/server/` is the image's entry point: two processes by default (`WEB_WORKERS`), one that dies is
  replaced, and `/v1` calls are streamed to the API before they reach Next, with the same client-IP and secret rules (S1).
- **Browser:** the unread count is asked every 5 minutes while the live stream is open, and never by a hidden tab.
- **Fixed on the way:** an API answer without a body (204, 304) became a 502 in `route.ts`.
- **Tried and not kept:** the Prisma driver adapter (slower here) and a larger statement cache (no difference).
- **Verified:** the same answers from the old and the new code on 172 calls of five roles; one web process killed under load
  (9 of 12,300 requests cut, replaced by itself); all SQL suites, with seven new checks. `scripts/smoke-web-image.sh` starts the
  real Linux image in CI, which now also runs on `develop-2`. Figures and settings: `docs/operations/scaling.md`.
- **Deploy order:** the migration must be in the database before the new API answers; the API applies it at start.

## 9zzb. Outage: the free database ran out of hours (2026-12-30)

- **What happened:** about 17:10 UTC the live Neon project reached the free plan's 100 CU-hours a month and was suspended, so
  the API could not start (`P1001`). The later "Prisma 8" message came from the start script's `npx` fallback, not the cause.
- **A cause in our code:** the weekly report job asked the database every 10 minutes, and Neon sleeps after 5 idle minutes, so
  the database was awake at least half of the time with nobody using the platform (more with a second API service). It now
  asks only while it is Friday 22:00 somewhere. The hourly renewal check stays.
- **Free plan arithmetic:** 100 CU-hours at 0.25 CU are 400 hours a month, about 13 a day.

## 9zzc. Guardian notifications (2026-12-31, `develop-2`)

- **What:** attendance and renewal news for guardians, under the bell and on the phone. Rules: `BUSINESS_LOGIC.md` §2.13.
- **Database:** migration `20261231090000_family_notifications` (additive): `app_notifications.dedupe_key`,
  `push_subscriptions`, `save_push_subscription`, `notify_player_guardians`, and a trigger that drops a suspended user's phones.
- **API:** `notifications/family-notifications.service.ts` (called after closing, quick finish and corrections; a failure never
  fails the attendance), `family-notifications.job.ts` (hourly), `push.service.ts`, `web-push.ts`. New routes:
  `GET /v1/notifications/push/key`, `POST /v1/notifications/push/subscriptions`, `POST .../subscriptions/remove`.
- **No new dependency:** the encryption (RFC 8291) and signature (RFC 8292) use Node's crypto. Phones are contacted only on
  the known push services' addresses (no SSRF).
- **To turn phones on:** set `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` on the API (`scripts/generate-vapid-keys.js`). On
  iPhone the platform must be opened from the Home Screen. Without the keys the bell still works.
- **Verified:** unit tests, 16 checks in `family-notifications-boundaries.sql`, and a real browser with a restricted database
  role: turned on, attendance finished, both notifications arrived in Arabic through Microsoft's push service. Not tried on a
  real Android phone or iPhone. Not applied to any live database.
- **Not done:** messages for guardians without an account.

## 9zzd. Players from an Excel sheet (2026-12-31, `develop-2`)

- **What:** `/players/import`, from the players page: choose the academy's own sheet (or download a ready one), review every
  row, save. Rules: `BUSINESS_LOGIC.md` §2.4a.
- **API:** `POST /v1/players/import` (`players/player-import.service.ts`; `players.create` and `groups.manage`). `dryRun` gives
  the same answer without saving. One import at a time in an academy (advisory lock). No migration.
- **Web:** `utils/xlsx.ts` reads .xlsx and .csv in the browser with no new dependency (the file is never uploaded; 5 MB, and a
  limit on the unpacked size); `features/players/player-sheet.ts` finds the columns by their titles, in Arabic or English.
- **Verified:** unit tests, and a browser with a restricted database role and sheets saved by real Excel: the ready sheet, 200
  players with formulas, dates and numeric phones, the same sheet twice, an old .xls, and the three limits.
- **Limits:** the first sheet only; .xls must be saved as .xlsx; only the first 100 groups of a branch are matched by name.

## 9zze. A new hosting account with an empty database (owner decision 2026-12-31)

- **Decision:** the owner moves to a new, free Railway account and starts today with an empty database, without waiting for
  Neon. The old data stays in the old Neon project and is not merged.
- **Setup:** `node scripts/setup-empty-database.js` reads `.env.railway` (ignored by git), creates the restricted role, applies
  the migrations and the platform owner, and writes the variables of both services to `.env.railway.ready`. It refuses a
  database that has users.
- **Free account:** three services only, so no Redis (`ALLOW_IN_MEMORY_RATE_LIMIT=true`; one API instance, and
  `/v1/health/ready` answers 503 without Redis: use `/v1/health` for health checks). Usage stops when the monthly credit ends.
- **Verified:** on an empty local database: 58 migrations, API in production mode with the restricted role, sign-in with a
  forced password change.
- **Moved (2026-12-31):** run on the new Railway database: 63 migrations, 43 tables. `sportexus.up.railway.app` now points to
  the new account and reaches the new database, and CORS accepts the new address. The daily backup uses the new database; its
  first copy restored (43 tables).
- **Expected notice:** the platform page shows a partial degradation because Redis is not installed; PostgreSQL is healthy.
- **Remaining:** one backup of the old Neon data when its quota returns. Nothing in the old accounts is deleted before that.

## 9zzf. Expenses and staff accounts (owner decisions 2026-12-31)

- **Rules:** `BUSINESS_LOGIC.md` §2.10a.
- **Database:** migrations `20261231120000_expense_types` and `20261231121000_expenses_and_staff_accounts` (additive): ledger
  columns `expense_party`, `staff_user_id`, `charged_to_person`, `settles_transaction_id`; tables `staff_account_entries` and
  `staff_salaries` with forced row-level security. SQL suite `packages/database/tests/expenses-and-staff-accounts.sql`.
- **API (`/v1/finance`):** `expenses` (POST, GET, `/:id/approve|reject|repay`), `players/:id/charges`, `my-account`,
  `staff-accounts` (list, statement, salary, pay, void). Permissions `expenses.record` and `staff_accounts.manage`.
- **Screens:** expense button and player expenses on quick attendance; finance tabs "Expenses" (`?tab=expenses`) and "Pay &
  Accounts" (`?tab=staff`); `/account/statement`; player profile; family accounts.
- **Changed behaviour:** "net cash" used to subtract every expense ever recorded from this month's income; it is now this
  month only. An approved expense can no longer be rejected (it is reversed).
- **Backups:** the scripts now include the new tables, and tables that were missing before: online payments, payouts,
  attendance change requests, schedule exceptions, report deliveries. Logos and push subscriptions are still not in
  `db-backup.js`.
- **Verified:** unit tests, SQL suites, and the whole flow in a real browser against the restricted database role.

## 9zzg. Plans, announcements and offers (owner decision 2026-12-31)

- **Rules:** `BUSINESS_LOGIC.md` §2.12a.
- **Database:** migration `20261231130000_announcements_and_offers` (additive columns, trigger `academy_applications_offer`,
  new body of `platform_approve_academy_application`). SQL suite `announcements-and-offers.sql`.
- **API:** public `GET /v1/platform-info` (kept 60 s in memory, so visits do not wake the database), `GET /v1/announcements`
  (signed-in user), `PATCH /v1/platform/announcements/:id`. Announcements moved to `AnnouncementsService`.
- **Screens:** plans and announcements on the landing page, the offer on `/register` and on the application, "Announcements &
  Offers" tab for platform admins, announcements above every app page.
- **Price:** `common/platform-price.ts` applies a running discount to the shown price, the online renewal and the platform's
  monthly revenue. A longer billing cycle is reduced only for the months that begin before the discount ends.
- **Also fixed:** the `dark:` styles followed the device instead of the theme chosen in the app.

## 9zzh. Quick attendance offline, and who may leave (owner request 2026-12-31)

- **Rules:** `BUSINESS_LOGIC.md` §2.8. No database change.
- **API:** `POST /v1/attendance/quick/finish` takes an optional `takenAt` (error code `OFFLINE_ATTENDANCE_TOO_LATE`); new
  `GET /v1/reports/at-risk-players?branchId=`.
- **Web:** `features/attendance/offline-quick.ts`, `WaitingAttendance`, `SyncStatus` (sends from any page),
  `public/sw.js` (keeps `/attendance/branch` and the scripts of `/offline`, whose buttons did nothing offline before),
  `features/reports/components/AtRiskPlayers` on the dashboard and the reports page.
- **Checked** in a real browser with the restricted database role: page opened cold with the network off, three players and a
  payment finished, reload, network back: sent once by itself, payment counted in the session.
- **Known limits:** the day follows the device's clock while offline; an old copy of the list (another day) does not know which
  groups train today, so a player of several groups needs his group chosen.

## 9zzi. Daily backup (owner decision 2026-12-31)

- **Where:** a private GitHub repository of the owner's, `sportexus-backups`; it runs daily at 01:23 UTC on GitHub's machines.
- **What:** a full `pg_dump` of the `public` schema with the server's own version, plus the roles without passwords, encrypted
  (AES-256, passphrase known to the owner only). Kept 30 days, Sunday's copy 90 days. Each copy is then restored into a
  throwaway PostgreSQL; the run fails, and GitHub e-mails the owner, when that does not work.
- **Checked** on this project's real migrations with made-up rows, PostgreSQL 16 and 18: all 43 tables identical row by row,
  `security-catalog.sql` and `runtime-role-privileges.sql` pass on the copy, a wrong passphrase, a non-empty target and a
  database user limited by row security are refused.
- **Pending (owner):** the secrets `BACKUP_DATABASE_URL` and `BACKUP_PASSPHRASE`, then a first manual run. No copy of the real
  database has been taken this way yet.

## 9zzj. Plan chosen at registration, weekly at-risk notification (owner request 2026-12-31)

- **Database:** migration `20261231140000_application_requested_plan` (additive): nullable `requested_plan_code` on
  `academy_applications`; the runtime role may insert it and never change it. **Not applied to Neon yet**: it runs at the
  next API start, with the three migrations of §9zzf and §9zzg.
- **API (backward compatible):** `POST /auth/register` takes an optional `planCode`; applications carry `requestedPlanCode`;
  an approval without `initialPlanCode` now uses the requested plan before `STARTER`.
- **Web:** `PlanPicker` on the register page (`/register?plan=CODE` from the landing cards); the applications tab shows the
  choice and starts the approval from it. Unreadable light-theme text on the "submitted" page and approval form fixed.
- **Weekly notification:** `WeeklyReportJob` tells the owners who may leave, under the same once-per-week claim as the
  report.

## 9zzk. Phone notifications for everyone (owner request 2026-12-31)

- **What:** every personal notification also goes to the recipient's phones, not the guardians' only. Rules:
  `BUSINESS_LOGIC.md` §2.13.
- **Database:** migration `20261231150000_notification_devices` (additive, one read function). **Not applied to Neon yet.**
- **API:** `NotificationsService.announce` refreshes open pages and calls `PushService.deliver` after the commit, without
  waiting; timetable changes use it too. `phone: false` keeps a notification under the bell.
- **Shared:** `localizeNotification` moved from the web app to `packages/shared`, so the bell and the phone use one wording.
- **Web:** `PushPrompt` above the pages (until turned on or closed) and a switch in the bell panel.
- **To turn it on:** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` on the API service. Without them nothing is
  offered. On iPhone only from the app on the Home Screen.
- **Verified:** SQL suites, unit tests, and a real browser: an owner turned it on and received two notifications in Arabic
  through Microsoft's push service. Not tried on a real Android phone or iPhone.

## 9zzl. Accounts for players registered without one, and the Excel download (owner requests 2027-01-01)

- **Problem:** a player registered without an e-mail could not get an account later, and approving their join request made
  a second, empty record. The only sheet to download was the empty import form.
- **Added:** `POST /players/:id/account`, `GET /players/registration-requests/:id/matches`, `existingPlayerId` in the join
  request review, `withGroups` in `GET /players`, `hasAccount` in the player details. All optional for older clients.
- **Fixed:** the players list is ordered by name and then id, so its pages never repeat or miss a player of the same name.
- **Database:** no migration; the existing functions `tenant_provision_account` and `link_join_request_account` do the
  linking and re-check the permissions.
- **Files:** `player-accounts.service.ts`, `request-matching.ts` (+ tests), `players.service.ts`, `players.controller.ts`;
  `CreateAccountButton`, `RequestMatchPicker`, `ExportPlayersButton`, `player-sheet.ts`, `utils/xlsx.ts`.
- **Verified** in a browser on a local database: 34 players downloaded; an account created and signed in; a player's and a
  guardian's request linked to registered players, still 34 players.
- **Not included:** joining two records that are already duplicated.

## 9zzm. Signing up with a membership code (owner request 2027-01-01)

- **Added:** an optional membership code in the public join form. When code, name and phone match a registered player, the
  new account opens that record at once (rules in BUSINESS_LOGIC §2.5).
- **API:** optional `membershipCode` in `POST /portal/player-join-requests`; the answer then has `linkedByCode: true` and
  status `APPROVED`. Errors `MEMBERSHIP_CODE_INVALID` (400) and `MEMBERSHIP_ALREADY_LINKED` (409). `membershipNumber` in
  the player details, and in the list with `withGroups`, for `players.update` holders.
- **Database:** migration `20270101090000_membership_code_sign_up`: a default code, codes for the players who have none,
  and the functions `membership_code_player` and `redeem_membership_code`. Nothing is removed; the rollback is in the file.
- **Files:** `portal/membership-code.ts` (+ test), `portal.service.ts`, `players.service.ts`; `PlayerJoinRequestModal`,
  `player-join-request.ts`, `player-sheet.ts`, the player profile page; `membership-code-boundaries.sql`.
- **Verified** in a browser on a local database: a wrong code shows its message and makes no account; the right code links
  the player, who signs in and lands on `/player`; a guardian links through the API; another phone gives an ordinary
  request; still 34 players.

## 9zzn. One look on every page (owner request 2027-01-01)

- **Shared pieces:** `PageHeader` (an icon on every page, buttons fill the row on phones), `Tabs` (now also on players,
  settings, evaluations and group pages), `StatCard` (two per row on phones), one arrow for every drop-down and the font
  of codes and amounts in `globals.css`. New pages use these instead of their own styles.
- **Phones:** players are a list with a call button instead of a cut-off table (`PlayerCardList`); filters take two
  columns; wide tables scroll instead of squeezing their text; the notifications offer is shorter.
- **Text:** Arabic screens no longer repeat labels in English, and show one kind of digits (`ar-EG-u-nu-latn`, 0-9).
  Payment methods are translated; phone numbers and signed amounts keep their sign in front.
- **Fixed:** pale alert text in light mode; "requests" in the Arabic breadcrumb.
- **No change** to the API, the database, permissions or what each page can do.

## 10. Backend requirements (recorded by owner decisions)

**Workflow (owner direction 2026-11-15):** frontend issues whose root cause is in the backend are now fixed across both
layers in the same increment (inspect both → fix root cause → server-side authorization → tests on both sides →
separate commits). No large backend refactor. Status: BR-1 and BR-2 — documented, **pending scope review** before any
implementation; BR-3 — **pending product decision**.

### BR-1 (F16) Distinguishable login failures without account enumeration

Current API: every failure below is HTTP 401 (`UnauthorizedException`). Order in `AuthService.login`: rate limit →
password verification → suspension → pending/rejected application or join request.

| Situation                               | Checked         | Current                        | Required status + `code`                          | Frontend message (to implement then)        |
| --------------------------------------- | --------------- | ------------------------------ | ------------------------------------------------- | ------------------------------------------- |
| Wrong email or password                 | —               | 401 `INVALID_CREDENTIALS`      | keep 401 `INVALID_CREDENTIALS`                    | generic "Invalid email or password"         |
| Too many attempts                       | before password | 401 `RATE_LIMIT_EXCEEDED`      | 429 `RATE_LIMIT_EXCEEDED` (+ retry-after seconds) | "Too many attempts, try again in N min"     |
| Account suspended                       | after password  | 401 `FORBIDDEN`                | 403 `ACCOUNT_SUSPENDED` (new code)                | "Account suspended — contact support"       |
| Academy application pending / more info | after password  | 401 `ACADEMY_PENDING_APPROVAL` | 403 `ACADEMY_PENDING_APPROVAL`                    | "Your academy application is under review"  |
| Academy application rejected            | after password  | 401 `ACADEMY_REJECTED`         | 403 `ACADEMY_REJECTED`                            | "Your academy application was not approved" |
| Player join request pending             | after password  | 401 `PLAYER_PENDING_APPROVAL`  | 403 `PLAYER_PENDING_APPROVAL`                     | "Your join request is under review"         |
| Player join request rejected            | after password  | 401 `PLAYER_REJECTED`          | 403 `PLAYER_REJECTED`                             | "Your join request was not approved"        |

Rules: account-specific codes only **after** successful password verification (already true), so they reveal nothing
to someone without the password; add the new codes to `packages/shared` `ErrorCode`; the frontend maps on `code`
(never on message text or bare status) inside `features/auth/login-form.ts` `resolveLoginError`, with localized copy;
unknown codes keep the generic message. Also fix F15 (`VALIDATION_ERROR` → `VALIDATION_FAILED`) at the same time.

### BR-2 (F17) Persist all player join-request fields

- Schema/migration: add to `player_registration_requests` — `gender`, `jersey_number`, `national_id`,
  `emergency_contact_name`, `emergency_contact_phone`, `medical_notes`, `guardian_relationship` (nullable; reversible migration;
  existing rows untouched).
- Contract: extend `CreatePlayerJoinRequestSchema` (optional fields, lengths/enums matching `CreatePlayerRequestSchema`
  and `GuardianRelationship`), DTOs, service and the approval flow (copy into `players` / `guardians` instead of the
  current defaults gender MALE / placeholders).
- Protection: `national_id` and `medical_notes` readable only with `players.sensitive.read` (same as player records);
  masked in list endpoints; excluded from notifications, e-mails and audit metadata; RLS unchanged (tenant-scoped).
- Frontend then: send `pendingBackendSupport` fields (remove them from `JOIN_FIELDS_PENDING_BACKEND_SUPPORT`; the
  contract-drift test will flag the change).

### BR-3 (F19) Invite-based staff sign-up

Product decision needed: a staff sign-up that creates an account bound to the invitation email (no academy application),
with e-mail verification, so invitees can accept invitations.

## 11. Change log

| Date       | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Files                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-31 | Players from an Excel sheet (§9zzd): review, then register up to 1000 at once.                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 2026-12-31 | Guardian notifications (§9zzc): attendance and renewal news, under the bell and on the phone.                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2026-12-30 | More load (§9zza): identity in one database call, several web processes with a direct `/v1` proxy, fewer notification requests.                                                                                                                                                                                                                                                                                                                                                                            |
| 2026-12-30 | **Subscription and payments in the portals** (§9zz): price, discount, renewal, dues and payment history for the player and each child of a guardian.                                                                                                                                                                                                                                                                                                                                                       |
| 2026-12-30 | Many users at the same time (§9zy): row security evaluated once, indexes, database-side totals, pool deadlock, graceful restarts.                                                                                                                                                                                                                                                                                                                                                                          | `packages/database/{prisma,tests}`, `backend/src`, `docker-entrypoint.sh`, `docs/operations/scaling.md`                                                                                                                                                                                                                                                                               |
| 2026-11-30 | Persistent app frame (menu and top bar no longer rebuilt on each click), progressive platform tabs, skeletons, academy-local dates, Arabic academy links, weekly e-mail numbers and logo, Reports tile (§9zh).                                                                                                                                                                                                                                                                                             | `frontend/src/{components/layout,app,components/platform,lib}`, `packages/shared/src/schemas/academy-slug.ts`, `backend/src/modules/{evaluations,email,auth}`                                                                                                                                                                                                                         |
| 2026-11-22 | E-mail confirmation by code before a new account is created (§9n): academy registration and join forms; domain check for the guardian e-mail.                                                                                                                                                                                                                                                                                                                                                              |
| 2026-11-24 | One shared set of player fields for the landing and staff forms; birth year only; no emergency section; guardian name + phone (§9o).                                                                                                                                                                                                                                                                                                                                                                       |
| 2026-11-22 | Owner test-list fixes (§9m): landing at `/`, join-request e-mails in the platform design, separate player/guardian e-mails and forms, placeholders, single password eye, remember me, no sudden sign-outs, scanner stop button and live counter.                                                                                                                                                                                                                                                           |
| 2026-11-22 | Online payments phase B (§9l): academies renew the platform subscription online (definer function, paid invoice); payouts ledger with platform-console tab and academy card.                                                                                                                                                                                                                                                                                                                               |
| 2026-11-22 | Online payments phase A (§9k): families pay subscriptions through Paymob into the platform account; a signed, idempotent webhook records the ledger entry and receipt; dues card and result page.                                                                                                                                                                                                                                                                                                          |
| 2026-11-21 | Academies of any sport (§9j): 11 new sports, registration keeps the sport, academy sports in settings, forms follow the academy's sports.                                                                                                                                                                                                                                                                                                                                                                  |
| 2026-11-20 | Detailed functional pass (§9i): debug reset code opt-in (D1), offline quick marks and scan dedupe (D2, D3), safe CSV (D4), printing (D5), report group filter (D6), accessible notifications (D7), 50 lost classes (D8), labels and group page language (D9).                                                                                                                                                                                                                                              |
| 2026-11-20 | Full-platform walkthrough (§9h): guardian coach feedback via the portal (W1), UI follows the API permissions (W2), dashboard without refused counts or fake trend (W3), coach title (W4), laptop start script proxy settings (W5).                                                                                                                                                                                                                                                                         |
| 2026-11-18 | Login error and slowness (§9g): unreachable database = 503 with a retry message; `backend/.env` loaded first; development database moved to Neon Frankfurt.                                                                                                                                                                                                                                                                                                                                                | `backend/src/common/filters`, `backend/src/config`, `frontend/src/features/auth`, `docs`                                                                                                                                                                                                                                                                                              |
| 2026-11-16 | **Owner decisions applied** (§9f): documented RBAC matrix, K8, K3, K4, K9, account links via definer functions, must-reset-password, K16/K11/K12, web lint warnings, Render blueprint + S2, demo seed; Neon dev data replaced after a verified backup.                                                                                                                                                                                                                                                     | `packages/{shared,database}`, `backend/src`, `frontend/src`, `render.yaml`, `docs/{deployment,security}`                                                                                                                                                                                                                                                                              |
| 2026-11-16 | **K6** (§9e): join requests from PLAYER / GUARDIAN with pending accounts, login gating per applicant kind, approval links the account, portal "join requests" card, login page shows account-state messages; portal read policies (portals were broken under the runtime role) and portal flags read under the actor context. Both migrations applied to Neon dev after a verified backup.                                                                                                                 | `packages/database/{prisma,tests}`, `packages/shared/src/schemas/platform.ts`, `backend/src/modules/{auth,players,portal}`, `frontend/src/{app/{guardian,player},components/dashboard,features/{auth,landing,portal}}`, `.github/workflows/ci.yml`                                                                                                                                    |
| 2026-11-16 | **Phase 3A.2 applied** (§9d): migrations M2/M3 (S4, S6, definer functions, runtime privilege baseline), API runs under the restricted runtime role (verified end to end as `sportexus_app`), CI database steps, self-host compose, K5. M2/M3 applied to Neon dev after a verified backup.                                                                                                                                                                                                                  | `packages/database/{prisma/migrations,tests,scripts,prisma.config.ts}`, `backend/src/{common,modules/{audit,auth,database,evaluations,finance,notifications,platform,players,portal}}`, `frontend/src/{app/{guardian,player},components/platform/StorageTab.tsx}`, `packages/shared/src/schemas/platform.ts`, `.github/workflows/ci.yml`, `docker-compose.selfhost.yml`, env examples |
| 2026-11-15 | **Phase 3A.2 SQL review package** (§9d): M2/M3 drafts, boundary tests, catalog verification; `provision-runtime-role.sql` keeps the `session_version` grant (S7); policy-count wording corrected in §9c. No migration applied.                                                                                                                                                                                                                                                                             | `docs/proposals/PHASE_3A2_SQL_REVIEW.md`, `docs/proposals/phase-3a2/**`, `packages/database/scripts/provision-runtime-role.sql`                                                                                                                                                                                                                                                       |
| 2026-11-15 | **Phase 3A.1 security** (§9c): S5 retired, S1 trusted client IP, M1 migration, K1 reset bound to email plus link token, K13/K13b session versions, real-PostgreSQL concurrency tests. M1 applied to the Neon dev database after a verified backup; 104105500 recorded as a baseline exception. API change: `reset-password` needs `email` with a code.                                                                                                                                                     | backend `modules/auth/**`, `common/client-ip.ts`, `config/*`, `main.ts`, `platform.*`; frontend `app/{reset,forgot}-password`, `features/auth/reset-link.ts`, `lib/http/proxy-forwarding.ts`, `app/v1/[...path]/route.ts`; `packages/shared/src/schemas/auth.ts`; migration M1; compose, Render and env examples; CI                                                                  |
| 2026-11-15 | **Phase 2A completion.** Prisma generation made explicit, with a client freshness check (`9a10f1f`); `prisma generate` no longer needs `DATABASE_URL`, fixing Docker and fresh-checkout builds (`478e31a`); test files type-checked in all packages, with 142 hidden errors fixed (`16cdd9e`, `5ae3ce6`, `0504aa3`); Next.js ESLint rules (`7321c74`); Node 22 LTS everywhere (`d192a43`). Phase 3A proposal written (`docs/proposals/PHASE_3A_SECURITY.md`).                                              | see §9b                                                                                                                                                                                                                                                                                                                                                                               |
| 2026-11-15 | **Phase 2A, structure and hygiene (no behaviour change).** Database tests fixed (K15); 0 lint errors; Prettier clean; LF line endings enforced; `version.json` no longer rewritten by local builds; `frontend/src/lib` shims and the duplicate translations removed; duplicated `@Optional()` fallbacks removed from the attendance, finance and platform services; Windows CI job. Commits `b33d68f`, `4bb0699`, `ace1bd6`, `25ecbba`, `ab3a599`, `4e00569`, `6f7277b`, `fea097a`.                        | see §9b                                                                                                                                                                                                                                                                                                                                                                               |
| 2026-11-14 | Initial knowledge baseline: created the five core docs; no application code modified.                                                                                                                                                                                                                                                                                                                                                                                                                      | `docs/PROJECT_OVERVIEW.md`, `docs/SYSTEM_ARCHITECTURE.md`, `docs/BUSINESS_LOGIC.md`, `docs/TECHNOLOGY_STACK.md`, `docs/DEVELOPMENT_STATUS.md`                                                                                                                                                                                                                                         |
| 2026-11-14 | Phase 1 frontend analysis + verification baseline (§9); proposal pending approval.                                                                                                                                                                                                                                                                                                                                                                                                                         | `docs/DEVELOPMENT_STATUS.md`                                                                                                                                                                                                                                                                                                                                                          |
| 2026-11-15 | F23 + F24. **Backend `6efea56`:** generic 400 for duplicate national ID without `players.sensitive.read` (specific 409 kept for permitted roles); P2002 race mapped; presence-based 403 for `nationalId`/`medicalNotes` on update. **Frontend:** contract test only. Docs: §9b pre-existing issues. No migration; API error responses changed for restricted roles only.                                                                                                                                   | `backend/src/modules/players/{players.service.ts,player-sensitive-data.ts}` (+2 test files), `frontend/src/features/players/players-logic.test.ts`                                                                                                                                                                                                                                    |
| 2026-11-15 | F22 + F21 full-stack. **Backend `f1ddeca`:** `players/player-sensitive-data.ts` (single sensitive-data rule), list/create responses mask `nationalId`/`medicalNotes`, list search excludes national ID without `players.sensitive.read`; `CreatePlayerSchema.initialEnrollmentStartDate` (optional) + `isCalendarDate`; `createPlayer` uses it. **Frontend:** create form sends the start date; roster hides national ID + adjusts search placeholder by permission. No migration; no breaking API change. | `backend/src/modules/players/{players.service.ts,player-sensitive-data.ts}` (+2 test files), `packages/shared/src/schemas/player.ts` (+test), `frontend/src/features/players/new-player-form.ts`, `frontend/src/app/players/{page,new/page}.tsx`                                                                                                                                      |
| 2026-11-14 | Phase 1 Step 4: players feature (`features/players/**`), pagination/search/error-state fixes, bilingual + accessible player profile and modals; F17 applicant notice (`7ce0fac`). No backend/API/DB/currency changes.                                                                                                                                                                                                                                                                                      | `frontend/src/app/players/{page,new/page,[id]/page}.tsx`, `frontend/src/components/player-qr-card.tsx`, `frontend/src/features/players/**`, `frontend/src/hooks/useDebouncedValue.ts` (+2 test files)                                                                                                                                                                                 |
| 2026-11-14 | Step 3 follow-up: F14 safe return path implemented; F17 explicit contract mapping (fields kept, pending list); F16/F17/F19 backend requirements documented (§10). No backend/API/DB changes.                                                                                                                                                                                                                                                                                                               | `frontend/src/lib/auth/safe-return-path.ts`, `frontend/src/hooks/useSafeReturnPath.ts`, `frontend/src/app/{login,register,accept-invite}/page.tsx`, `frontend/src/features/landing/{player-join-request.ts,components/PlayerJoinRequestModal.tsx}` (+2 test files)                                                                                                                    |
| 2026-11-14 | Phase 1 Step 3: auth & public pages restructured onto `features/auth` + `features/landing`; error-message hardening; 8 typo fixes. No API, validation-rule, backend or currency changes.                                                                                                                                                                                                                                                                                                                   | `frontend/src/app/{login,register,forgot-password,reset-password,verify-email,accept-invite,landing,offline}/page.tsx`, `frontend/src/components/platform/CoOwnerTab.tsx`, `frontend/src/features/{auth,landing}/**`, `frontend/src/hooks/{useCooldown,useDelayedRedirect}.ts` (+6 test files)                                                                                        |
| 2026-11-14 | Phase 1 Step 2: shared access guard, AuthGuard rebuilt, AppShell text colour fixed. No permission, API or backend changes.                                                                                                                                                                                                                                                                                                                                                                                 | `frontend/src/lib/auth/access-rules.ts`, `frontend/src/hooks/useAccessGuard.ts`, `frontend/src/components/layout/{AuthGuard,AppShell}.tsx`, 20 pages under `frontend/src/app/` (+3 test files)                                                                                                                                                                                        |
| 2026-11-14 | Phase 1 Steps 0–1 + session-page CSS repair (see §9 progress). No backend, API contract or currency changes.                                                                                                                                                                                                                                                                                                                                                                                               | `frontend/src/{config,lib/http,features/*/api.ts,api/client.ts,components/ui/ConfirmDialog.tsx,features/attendance/components/QrCheckInSimulator.tsx}`, 5 pages (confirm dialogs), `app/layout.tsx`                                                                                                                                                                                   |
