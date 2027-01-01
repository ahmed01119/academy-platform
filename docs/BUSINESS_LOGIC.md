# Business Logic

> Source of truth: backend services in `backend/src/modules/*` and
> `packages/shared/src/constants/roles-permissions.ts` (2026-11-14).
> Rules here describe **current behavior**. Behavior that looks unintended is listed in
> [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md) (Known issues / Open questions) — it is
> **not** silently "corrected" here.

---

## 1. Actors and authority

### 1.1 Platform level (flags on `users`)

| Actor                                             | Authority                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Platform Owner** (`isPlatformOwner`)            | Everything a Super Admin can do **plus**: archive/permanently delete academies, view deletion impact, invite Super Admins, change platform-admin roles, modify another Owner's security policy. The last active Owner cannot be suspended.                                                             |
| **Platform Super Admin** (`isPlatformSuperAdmin`) | Platform console: metrics, list academies, change academy status & SaaS subscription, support access record, users (revoke sessions, suspend, force password reset), SaaS plans, announcements, audit logs, security events, review academy applications, invite users, storage metrics & maintenance. |

`PlatformSuperAdminGuard` admits **Owner OR Super Admin**; both flags are re-read from the DB on each request.

**Platform staff inside academies (owner decision 2026-11-28).** The platform owner and platform admins have a
platform dashboard (`GET /platform/dashboard`: every academy with its branches, groups, staff, players, guardians,
pending join requests and last-7-days attendance; platform totals; today's attendance; latest applications) and can
open any academy (active or suspended) from it or from the academy switcher. Inside an academy they are not a member
of, they act with the academy-wide MANAGER scope and `PLATFORM_STAFF_ACADEMY_PERMISSIONS` = the owner's permissions
**minus** taking attendance (`attendance.mark`, `attendance.close`), money writes (`payments.create/refund`,
`session_expenses.create/approve`, `session_cashier.close`) and writing evaluations (`evaluations.create`). They see
everything (money included) and may correct attendance with a reason. A real membership in that academy keeps its own
role. Enforced by TenantGuard/PermissionsGuard; the definer functions `tenant_provision_account` and
`link_join_request_account` accept an active platform owner/admin (migration `20261129100000`), so they can create
staff/player accounts (including an academy owner) and approve join requests there.

### 1.2 Academy (tenant) roles — `TenantRole`

**Academy roles since 2026-11-24 (owner decision).** Full plain-language guide: [ROLES_AND_PERMISSIONS.md](ROLES_AND_PERMISSIONS.md).

- **OWNER**: responsible for everything in the academy, and the only role with money (payments, refunds, session
  expenses, cashier, finance page).
- **MANAGER = the admin (إداري)**: branches, groups, players, sessions, attendance, evaluations, join requests and staff
  (invites coaches and admins); no money except quick-attendance payments and the players' subscriptions
  (`subscriptions.manage`: that part of the finance page only, 2026-12-30); cannot edit the academy profile.
- **COACH**: sees only the groups they coach, those groups' sessions and active players; marks attendance and writes
  evaluations / comments. No money, no administration. Other records answer 404.
- **Player** (portal): own sessions, academy and branch. **Guardian** (portal): own children and their progress.
- BRANCH_MANAGER, RECEPTIONIST and ACCOUNTANT members became MANAGER; VIEWER was retired (memberships revoked). The
  values remain in the database enum, grant nothing and cannot be assigned (migration
  `20261124110000_simplify_tenant_roles`).

Permissions are a static map (`ROLE_PERMISSIONS`) that equals `docs/security/ROLE_PERMISSION_MATRIX.md` (owner decisions
2026-11-16 and 2026-11-24; a test fails on any difference). The table below is the pre-2026-11-16 code version, kept for history; the
matrix document is authoritative. Narrower rules: a COACH marks attendance and claims expenses only for sessions they are
assigned to; `session_cashier.close` (owner, manager, branch manager, accountant) closes a cashier once (K8).

Pre-2026-11-16 code:

| Permission                           | OWNER | MANAGER | BRANCH_MGR | RECEPTION | COACH | ACCOUNTANT | VIEWER |
| ------------------------------------ | :---: | :-----: | :--------: | :-------: | :---: | :--------: | :----: |
| tenant.update                        |  ✅   |         |            |           |       |            |        |
| branches.manage                      |  ✅   |   ✅    |            |           |       |            |        |
| branches.read                        |  ✅   |   ✅    |     ✅     |    ✅     |  ✅   |     ✅     |   ✅   |
| staff.manage                         |  ✅   |   ✅    |            |           |       |            |        |
| staff.read                           |  ✅   |   ✅    |     ✅     |           |       |            |        |
| players.read                         |  ✅   |   ✅    |     ✅     |    ✅     |  ✅   |     ✅     |   ✅   |
| players.create / players.update      |  ✅   |   ✅    |     ✅     |    ✅     |       |            |        |
| players.delete                       |  ✅   |         |            |           |       |            |        |
| players.sensitive.read               |  ✅   |   ✅    |     ✅     |           |       |            |        |
| player.application.review            |  ✅   |   ✅    |     ✅     |           |  ✅*  |            |        |
| attendance.read                      |  ✅   |   ✅    |     ✅     |    ✅     |  ✅   |            |   ✅   |
| attendance.mark / attendance.correct |  ✅   |   ✅    |     ✅     |    ✅     |       |            |        |
| attendance.close                     |  ✅   |   ✅    |     ✅     |           |       |            |        |
| payments.read / payments.create      |  ✅   |   ✅    |     ✅     |    ✅     |       |     ✅     |        |
| payments.refund                      |  ✅   |   ✅    |            |           |       |     ✅     |        |
| session_expenses.read                |  ✅   |   ✅    |     ✅     |    ✅     |  ✅   |     ✅     |   ✅   |
| session_expenses.create              |  ✅   |   ✅    |     ✅     |           |  ✅   |     ✅     |        |
| session_expenses.approve             |  ✅   |   ✅    |     ✅     |           |       |     ✅     |        |
| reports.read                         |  ✅   |   ✅    |     ✅     |           |       |     ✅     |   ✅   |
| groups.read / sessions.read          |  ✅   |   ✅    |     ✅     |    ✅     |  ✅   |     ✅     |   ✅   |
| groups.manage / sessions.manage      |  ✅   |   ✅    |     ✅     |           |       |            |        |
| evaluations.read                     |  ✅   |   ✅    |     ✅     |           |  ✅   |            |        |
| evaluations.create                   |  ✅   |   ✅    |     ✅     |           |  ✅   |            |        |
| evaluations.manage                   |  ✅   |   ✅    |            |           |       |            |        |

\* COACH only when the membership has `canReviewApplications = true` (set by staff with `staff.manage`).
`platform.manage` exists in the enum but is assigned to no tenant role.

> Superseded on 2026-11-16: `docs/security/ROLE_PERMISSION_MATRIX.md` is now the code. It differed from this table in 18 cells
> (e.g. it grants COACH `attendance.mark`, MANAGER `players.delete`, VIEWER `evaluations.read`).
> See DEVELOPMENT_STATUS.md → Open questions.

### 1.3 Scoping rules

- **Branch-scoped role**: COACH (BRANCH_MANAGER and RECEPTIONIST were retired on 2026-11-24). It **must** have `membership.branchId`
  (else 403 `BRANCH_REQUIRED`); every request is pinned to that branch and an `x-branch-id` for another branch is rejected.
  Services repeat the check ("Access restricted to your assigned branch").
- OWNER and MANAGER are academy-wide; they may narrow with `x-branch-id`.
- Membership must be `ACTIVE`; `INVITED`, `SUSPENDED`, `REVOKED` are rejected with specific codes.
- **Suspended academy** (K3): every request of its members is refused (`ACADEMY_SUSPENDED`), its memberships are left out
  at login, and its players' and children's records are hidden from the portals, until the platform reactivates it.
- **Currency** (K4): every amount of an academy is recorded and shown in the academy's own currency (`tenants.currency`).
- **Forced password change**: while a platform administrator requires it (`must_reset_password`), the user can only open
  the account page and change the password; the flag clears itself when the password changes.
- **Account links**: only the account holder (claim code) or a join-request reviewer of the academy (approved request)
  can link an account to a player or guardian record; other staff cannot.
- The OWNER membership cannot be revoked.

### 1.4 Player & guardian (portal users)

- Have no tenant role. A user is a **player** if a `Player.userId` points to them and a **guardian** if any `Guardian.userId` does.
- Portal shows only their own linked data and **published** evaluations; private coach notes are not exposed.
- Linking happens through (a) join-request approval (K6: a PLAYER request links `Player.userId`, a GUARDIAN request
  creates the child's `Guardian` record with `userId`) or
  (b) a **claim token** generated by staff (`players.update`) and redeemed by the logged-in user. A player **or guardian** profile already linked to another account cannot be claimed
  (guardians protected since Phase 3A.2). Codes are `ACAD-` + 10 Crockford base-32 characters, valid 7 days, single use,
  stored only as a SHA-256 hash, case-insensitive; the academy must be ACTIVE; at most 10 attempts per account per hour.

---

## 2. Core workflows

### 2.1 Academy registration & approval

1. `POST /auth/register` (public): validates password policy (8–128 chars, upper, lower, digit, symbol).
   Email must be unused (409 `EMAIL_ALREADY_EXISTS`). Slug = provided or slugified name; made unique by
   suffixing `-1`, `-2`… against existing tenants and PENDING_REVIEW / MORE_INFO_REQUESTED / APPROVED applications (B3).
2. Creates `User` (unverified) + `AcademyApplication(PENDING_REVIEW)` in one transaction. **No session is issued.**
   The chosen sport is kept on the application and becomes the academy's main sport on approval (`tenant_sports`,
   written after `platform_approve_academy_application`). The owner edits the academy's sports in settings (first = main
   sport); new groups, plans and players default to the main sport, a session takes its group's sport. An academy with no
   recorded sport is a football academy.
3. Notifies all non-suspended platform staff in-app; emails the applicant (Arabic); audit `ACADEMY_APPLICATION_SUBMITTED`.
4. Login while pending → 401 `ACADEMY_PENDING_APPROVAL`; rejected → `ACADEMY_REJECTED`.
5. Platform review (`PATCH|POST /platform/applications/:id/review`) with status `APPROVED | REJECTED | MORE_INFO_REQUESTED`:
   - An already-APPROVED application cannot be reviewed again; a **REJECTED application cannot be approved** (B7).
   - **APPROVED** → creates Tenant (ACTIVE, EGP, Africa/Cairo) + branch `MAIN` ("الفرع الرئيسي") + OWNER membership
     - `TenantSubscription` (plan = `initialPlanCode` if active else STARTER, MONTHLY, renewal +1 month,
       negotiatedPrice = plan monthly price).
   - Each outcome sends an in-app notification and an email to the applicant.
   - The former anonymous entry `POST /platform/applications/public` was **retired** (S5, 2026-11-15): it filed applications under existing accounts by email, which let anyone block a portal user's sign-in. Registration happens only through `/auth/register`.

### 2.2 Authentication & session

- **Client IP** (used by every IP-based limit and audit entry): attested by the web proxy (S1, see
  SYSTEM_ARCHITECTURE §5); client-supplied `X-Forwarded-For` is never trusted on its own. IPv6 limits apply per /64.
- **Login**: rate limit 5 attempts / 15 min per (IP, email) in Redis; constant-time dummy hash when user is missing;
  generic `INVALID_CREDENTIALS`; suspended users rejected; failures audited.
  Memberships are discovered only after password verification. Active tenant = requested id if valid, else first ACTIVE membership.
- **Tokens**: access JWT (`JWT_EXPIRES_IN`, default 15 m) carries `sub, email, tenantId, role, branchId, platform flags`.
  Refresh token = 40 random bytes, stored SHA-256 hashed, `familyId` for rotation.
- **Session version** (K13b): `users.session_version` is stamped into each access token (`sv`) and refresh token.
  Password reset, password change, platform "revoke sessions" and user suspension increment it, so every access
  token and refresh token issued before is refused at once (access tokens no longer live out their 15 minutes).
- **Refresh**: each use revokes the old token and issues a new one in the same family. Re-use of a revoked token, or
  a lost race, **revokes the whole family** (theft detection). A refresh token whose session version is stale is
  refused as "session ended", not treated as theft. Rotation locks the user row (`FOR SHARE`), so it can never race a
  password change into a token for the new version.
- **Logout**: revokes the refresh-token family.
- **Forgot password** (K1): limits 10 / hour per IP; per email a 60 s cooldown (5 min after 3 requests in an hour);
  3 / 15 min per (IP, email). The limits apply whether or not the address is registered. Each request issues a
  6-digit code and a 256-bit link token (crypto RNG), both stored only as SHA-256 hashes, valid 5 minutes, single use.
  The email carries the code and a link with the token in the URL fragment (never sent to servers or logs). A new
  request replaces the previous code and link. Response is always neutral; in `development` it includes `debugOtp`.
- **Reset password** (K1): `{ token, newPassword, email? }`. A 6-digit code is accepted only **with its email**; the
  link token alone is enough. 5 wrong codes cancel the code; 10 failed codes per account in 24 h suspend code entry
  (the emailed link still works, so guessing cannot lock the owner out). 30 attempts / 15 min per IP. Every failure
  returns the same "invalid or expired" error. Token consumption, the password update and the session-version bump
  happen in one database statement; then all refresh tokens are revoked and a "password changed" email is sent.
- **Email verification**: 24 h token, resend limited to 3 / 15 min.
- **Platform privileges** (Phase 3A.2, enforced in the database too): only a platform owner grants or removes platform
  admin/owner status or invites platform admins; another owner's security policy or sessions need an owner; the last
  active owner can never be demoted or suspended; a demotion or suspension ends the user's sessions. A suspended
  platform admin has no platform-admin data access.
- **Change password** (authenticated): current password required; new must differ; email notification. Ends every
  other session (K13): session version bumped, refresh tokens revoked; the caller receives fresh cookies.
- **Tenant switch**: `POST /tenants/switch` requires an ACTIVE membership in the target tenant.

### 2.3 Accounts created with a first password (owner decision 2026-11-28)

Whoever creates an account for someone else types (or generates) its first password:

- **Who creates what**: the platform owner creates Super Admins and Co-Owners; any platform admin creates academy
  members (OWNER / MANAGER / COACH) from the governance tab; an academy OWNER or MANAGER (`staff.manage`) creates
  staff from Settings; whoever registers a player (`players.create`) may add a sign-in account for the player and/or
  the guardian. **Only an owner may create an owner** (the creator knows the first password, so a manager creating an
  owner would get owner access).
- **The e-mail** shows the address and the temporary password; its button opens `/login#email=…&password=…`. The
  values travel in the URL fragment (never sent to a server or logged); the sign-in page fills the form and removes them
  from the address bar. The e-mail body is never kept in the API's sent-mail buffer.
- **First sign-in**: the account has `must_reset_password`, so sign-in goes straight to the account page (current
  password already filled in) and the API refuses every other request until the password changes; changing it clears
  the flag (trigger) and ends the temporary password.
- **An address that already has an account is refused** (409 `EMAIL_ALREADY_EXISTS`, "This e-mail already has an
  account"): nobody can replace another person's password. Existing platform users are promoted from the users list.
- A player and guardian account need different addresses; a taken address undoes the whole player registration.
- Rules enforced in the database by the definer functions `platform_provision_account` and `tenant_provision_account`
  (migration `20261128100000`); passwords follow the platform policy (8+ characters, upper, lower, digit, symbol).

### 2.3b Staff invitation by link (previous flow, still served for pending invitations)

1. Staff with `staff.manage` invites `{email, role, branchId?}`. Rejected if the email is already an ACTIVE member
   or has a non-expired PENDING invitation. Branch must belong to the tenant.
2. Token: 32 random bytes, stored hashed, **7-day** expiry; email link `/auth/accept-invite?token=…`.
3. Accept: the user must be signed in with a **verified** account whose email matches the invitation; redemption is done by a DB function.
4. Resend (not for accepted invitations), revoke (not for accepted invitations), revoke membership (not OWNER).
5. Coach delegation: toggle `canReviewApplications` — only on COACH memberships.

### 2.4 Player lifecycle

- **Create** (`players.create`): branch-scoped users can only create in their branch; branch must be ACTIVE and below
  `capacity`; recording `medicalNotes` requires `players.sensitive.read`; `nationalId` unique per academy.
  Player gets a membership number and a QR card code.
- **Read**: branch-scoped users may only open players actively enrolled in their branch. Without
  `players.sensitive.read`, `nationalId` and `medicalNotes` are returned as `null` by **every** player endpoint
  (list, detail, create and update responses), and the roster search does not match on national ID
  (`backend/src/modules/players/player-sensitive-data.ts`).
- **Initial enrollment start date**: `POST /players` accepts optional `initialEnrollmentStartDate`
  (YYYY-MM-DD, real calendar date); omitted → the enrollment starts today.
- **Update**: same branch rules as create. Without `players.sensitive.read`, any `nationalId` or `medicalNotes` in the
  body is rejected with 403 (regardless of value). Creating a player with a national ID is allowed for these roles.
- **Duplicate national ID** (unique per academy, enforced by the `unique_player_national_id_per_tenant` partial index):
  permitted roles get `409` "A player with this National ID is already registered in this academy"; other roles get a
  generic `400 VALIDATION_FAILED` that does not confirm the ID exists.
- **QR card**: get / rotate (new code, old one invalid) / revoke; revoked cards are refused at scan time.
- **Delete** (`players.delete`): `deletion-impact` previews linked records; `DELETE` performs a **safe archive**
  ("history preserved"), not a hard delete — active enrollments become CANCELLED and active group
  memberships INACTIVE; financial and attendance history is kept.

### 2.4a Many players from an Excel sheet (owner decision 2026-12-31)

- Owner and admin only, for one branch at a time, up to 1000 players in a sheet. Needed: name (two words or more), birth year
  or date, guardian phone. Optional: guardian name, group, gender, jersey number.
- Each player is registered as from the form (guardian, enrollment, group). Without a guardian name, what follows the
  child's own name is used (in Arabic names it is the father's). A missing gender counts as male, as in the form.
- A child with the same name and guardian phone is left out, so the same sheet can be sent again.
- All of them are saved or none. Refused when the branch, a group or the academy's plan has no room for all.
- An unknown group name registers the player without a group; the screen says so before saving. No accounts, no e-mails.

### 2.4b The three kinds of applicant (K6, owner decision 2026-11-16)

| Applicant              | Request                                     | Reviewed by | Pending until | After approval                                              |
| ---------------------- | ------------------------------------------- | ----------- | ------------- | ----------------------------------------------------------- |
| COACH / academy owner  | academy application (`POST /auth/register`) | platform    | approved      | OWNER membership of the new academy                         |
| PLAYER (for themself)  | join request, `requesterType: PLAYER`       | academy     | approved      | account linked to the player record → `/player`             |
| GUARDIAN (for a child) | join request, `requesterType: GUARDIAN`     | academy     | approved      | account linked to the child's guardian record → `/guardian` |

- Every applicant has an account. Not signed in: the form asks for a password and the account is created together with
  the request (one transaction). Signed in: the request is linked to the current account. An e-mail that already has
  an account must sign in first (409), so nobody can attach requests to someone else's account.
- **Login gating** (`AuthService.assertApplicantMayLogIn`): an account with nothing else (no platform role, no active
  membership, no player/guardian link) cannot sign in while its latest application or join request is pending
  (`ACADEMY_PENDING_APPROVAL`, `PLAYER_PENDING_APPROVAL`, `GUARDIAN_PENDING_APPROVAL`), needs more information
  (`JOIN_MORE_INFO_REQUESTED`) or was rejected (`ACADEMY_REJECTED`, `PLAYER_REJECTED`, `GUARDIAN_REJECTED`). These codes are
  returned only after the password is verified; the login page shows a message per code.
- A player or guardian who already uses the portal **keeps signing in** while a new request (another child, another
  academy) is pending; the portal lists their requests and statuses (`GET /portal/my-join-requests`).
- An account holds at most one player profile (unique `players.user_id`): a PLAYER request from an account that has one is
  refused (`PLAYER_PROFILE_EXISTS`); the same account may still apply as GUARDIAN for a child.
- The same account cannot have two pending requests for the same player name at the same academy.
- New applicant accounts from the public form: at most 10 per IP and hour.

### 2.5 Player join requests

1. `POST /portal/player-join-requests` (anonymous or signed in, see 2.4b) with academy id, requester type, player name,
   contact email/phone, optional DOB and guardian name (required for GUARDIAN) → `PENDING_REVIEW`.
   The academy must be **ACTIVE** (B1; otherwise 404); at most **5 pending requests per academy and contact e-mail** (B2);
   OWNER, MANAGER and BRANCH_MANAGER members are notified. The requester type cannot be changed after submission.
2. Reviewers: `player.application.review` holders; a COACH only if delegated, and only for their own branch.
3. An APPROVED request cannot be reviewed again.
4. **APPROVED** (single transaction):
   - Enforces SaaS plan `maxPlayers` (count of ACTIVE players) — the only place a plan limit is enforced.
     SaaS plans are added and edited by platform staff from a form; a plan is never deleted, only disabled (new
     academies cannot be put on it, academies already on it keep it) — owner decision 2026-11-29.
     Platform staff can also create an academy directly, with its owner's account (first password e-mailed, changed at
     first sign-in); the academy gets the same main branch, owner membership and subscription as an approved
     application — owner decision 2026-11-29.
   - Splits name into first/last. Reuses an existing player only when it is certainly the same person: the applicant's
     own player profile (PLAYER), or a child of the same name this guardian is already linked to (GUARDIAN). Requests
     without an applicant (made before K6) keep the old **identical first+last name** match (K9, open). Otherwise creates one
     (defaults when unknown: gender MALE, DOB 2012-01-01, emergency contact = guardian name / phone or placeholders).
   - PLAYER request: the new player record gets `userId` = applicant. GUARDIAN request: a guardian record with `userId` =
     applicant (primary when the child has none). Otherwise a contact-only primary Guardian (if guardian name + phone).
   - Creates the branch Enrollment (`branchId` from review → reviewer's branch → first ACTIVE branch),
     and Group membership (if `groupId`).
   - After the commit: notifies the applicant (link `/player` or `/guardian`) and e-mails the contact address.
5. REJECTED / MORE_INFO_REQUESTED: status + notes, notification and e-mail (a pending applicant cannot sign in, so the
   e-mail is how they learn the outcome). User-supplied values in e-mails are HTML-escaped.

- **A player registered without an account (owner decision 2027-01-01)** keeps one record when the account comes later:
  1. staff (`players.update`: owner, admin) create a sign-in account for the player or the guardian from the player
     profile, at any time (`POST /players/:id/account`). The first password is e-mailed and changed at the first sign-in;
     when the e-mail does not go out, the screen shows the details to hand over. An e-mail that has an account is refused:
     a guardian then uses the link code;
  2. when a join request is reviewed, the academy sees the registered players it may be about: same national ID (only
     with `players.sensitive.read`), same name, or same phone. The reviewer chooses "link to the registered player" or
     "new player"; an approval waits for the answer and nothing is linked by itself (K9). Linking adds no player, takes no
     place in the plan and changes no branch or group; a guardian's account goes to the guardian record with the same
     phone. The API refuses a player who does not match the request, or who already has an account (PLAYER request).
- **Signing up with a membership code (owner request 2027-01-01)**: the join form has an optional membership code. Every
  player has one (`MEM-` and 8 characters, made by the database; codes already on cards stay). Staff who may edit players
  see it on the player profile and in the Excel download; it is also on the QR card.
  - Code, player name and phone all match the record (the phone is the emergency contact's or a guardian's): the account
    is linked at once, with no request and no review. A GUARDIAN is linked to the guardian record that has that phone.
    Owners, managers and branch managers are notified, and the link is audited.
  - Code and name match but the phone differs: an ordinary request, which the academy reviews. The code and the name are
    printed on the card, so they alone must not open a child's record.
  - Wrong code or wrong name: refused with one message, and no account is made. The player already has an account: refused
    (a guardian may still link). At most 10 tries an hour per IP address and per account.
- **Excel download of players (2027-01-01)**: owners and admins download every player the list shows (its filters, all
  pages) in the columns the import reads, plus branch, status and membership code. The import page's sheet is an empty form.
- **Confirmed e-mail for new accounts (2026-11-22)**: an academy application or a join request that creates an
  account is accepted only after the applicant confirms the sign-in e-mail with a 6-digit code (10 minutes, 5
  attempts). The account is stored as e-mail-verified. The optional guardian e-mail of a player request is not
  confirmed by code (its owner is not filling the form) but must be on a domain that receives mail.
- **Answering "more details" (2026-11-24)**: when the platform asks an academy applicant for more details, the e-mail
  has a button to a reply page (signed link, valid 14 days, only for that request, usable once). The applicant writes
  an answer and may correct governorate and phone; the application returns to PENDING_REVIEW, every platform admin is
  notified, and the answer is shown in the platform console's review window. A newer request replaces the old link.
- **Linking a guardian to a player (2026-11-24)**, three ways:
  1. the guardian registers the child (GUARDIAN join request): linked on approval (unchanged);
  2. the child has a player account: the guardian (signed in) types the child's sign-in e-mail and their own phone. The
     link needs the academy's record (the phone's last 10 digits must match a guardian the academy registered for that
     player, not yet linked) AND the child's consent (approve / decline from an e-mail to the child, link valid 7 days,
     usable once). The form answers the same whether or not anything matched. On approval the academy's owner and
     managers are notified and an audit entry is written;
  3. staff hand the guardian a one-time link code (7 days) from the guardian card of the player profile; the guardian
     enters it in the guardian portal (for children without an account).
- **Group timetable (2026-11-24)**: a group trains on fixed weekly slots. The admin (groups.manage) may cancel or move
  one session, add an extra session, or change a weekly slot (for every following week); past sessions cannot be
  changed and each session can carry one change (undo it to change it again). The group's coaches and players are
  notified of every change, and so are the guardians of the group's players (2026-11-25). Coaches, players and
  guardians see the timetable with its changes; they cannot change it.
- **Review notes in every review e-mail (2026-11-24)**: approval, rejection and "more details" e-mails show the
  reviewer's notes.
- **Join request e-mails (2026-11-22)**: the applicant gets an e-mail when the request is received and when the
  academy approves, rejects or asks for more information (with the academy's notes); same for academy applications.
- **E-mails in a PLAYER request (2026-11-22)**: `contactEmail` is the player's own sign-in e-mail; the guardian's
  e-mail is separate and optional (`guardianEmail`, must differ) and goes on the guardian record at approval. In a
  GUARDIAN request `contactEmail` is the guardian's sign-in.
- The landing page offers two separate entry points: "join as a player" and "register my child (guardian)".
- **Signed-in users never see the landing page (2026-11-27)**: opening `/` or `/landing` while signed in goes
  straight to the user's home (platform, dashboard, coach workspace, player or guardian portal), so every tab shows
  the same app; nothing of the landing page is painted meanwhile. Players and guardians send further join requests
  from "My requests" in their portal. Exception: an account without any role yet (e.g. its first request is under
  review) keeps the landing page, its only place to apply from.
- **Platform admin invitations (2026-11-27, replaced on 2026-11-28 by §2.3 for new invitations; links already sent
  keep working)**: a new invitee gets an e-mail whose button opens "Activate your account"
  (`/reset-password#token=…&activate=1`, valid 48 h, single use). Choosing the password and pressing "Done, open my
  dashboard" also signs that device in (`POST /auth/reset-password` with `signIn: true`, honoured for link tokens
  only; the usual sign-in rules apply), so the dashboard opens without a separate sign-in; later sign-ins are as usual.

### 2.6 Enrollments

- One active enrollment per player: creating a second → "Use branch transfer instead".
- Only ACTIVE players can be enrolled/transferred; target branch must be ACTIVE and below capacity.
- Transfer: only ACTIVE enrollments; branch-scoped users cannot transfer players from another branch; target ≠ current branch.

### 2.7 Training groups

- Belong to one branch; capacity cannot be reduced below the current active member count.
- Coach assignment: coach must be an ACTIVE member of the academy and, if branch-bound, of the same branch; no duplicates.
- Player assignment: group ACTIVE and below capacity; player ACTIVE and actively enrolled in the group's branch; no duplicate active membership.
- Schedules: weekly (`dayOfWeek`, `startTime < endTime`, optional location).

### 2.7a Erasing an account (owner decision 2026-12-28)

- **Platform owner only** (`POST /platform/users/:id/erase`, `PlatformOwnerGuard` + `platform_erase_user` re-checks it in
  the database). The account's current e-mail must be typed again and a reason (≥ 3 characters) given.
- Not allowed on one's own account, on a platform owner or a platform administrator (remove the role first), or twice.
- **Wiped:** name ("حساب محذوف"), e-mail (unique placeholder, so the real address is free again), phone, password and
  every pending link; the account is suspended for good (`erased_at`) and its sessions end at once. Academy memberships
  revoked, pending invitations to the address withdrawn, coach assignments and branch management removed, player /
  guardian records unlinked (they stay with the academy), notifications deleted.
- **Kept:** attendance, sessions, evaluations, payments and the audit log; they show "حساب محذوف". The audit entry keeps
  a masked address and the reason. One transaction; cannot be undone. Suspension stays the reversible option.

### 2.8 Attendance

- **Session creation** (`attendance.mark`): branch ACTIVE and in scope; group (optional) ACTIVE and in the same branch. Status `SCHEDULED → IN_PROGRESS → CLOSED`.
- **Coaches record attendance only for their own sessions** (the session's coach or a coach of its group; owner
  decision 2026-11-16), enforced in `validateCoachSessionAccess` (manual, bulk, card scan).
- **Attendance window (owner decision 2026-11-28)**: attendance is taken from **15 minutes before** the session starts
  until it **ends**, in the academy's time zone, by every way of taking it (manual, bulk, session QR, card scan,
  offline sync); before → `ATTENDANCE_NOT_OPEN_YET`, after → `ATTENDANCE_CLOSED`. A session whose end has passed is
  closed automatically (the next read of the academy's sessions closes it) and is never reopened; afterwards only
  corrections (`attendance.correct`, with a reason) change a record. Applies to sessions created by hand too.
  **Offline exception (2026-11-29)**: attendance taken on a phone without connection during the session is accepted
  up to **6 hours** after the end (its device time must fall inside the window), unless staff closed the session.
- **Timetable sessions**: a group's weekly timetable (with its one-off changes) gives today's sessions
  (`GET /attendance/today`, merged with the sessions created by hand). The attendance sheet of a timetable session is
  created the first time someone opens it inside its window (`POST /attendance/sessions/start`, group's active
  players as roster, one sheet per occurrence even under concurrent opens). The coach workspace shows the
  "quick attendance" button only while a session's window is open.
- **Academy-wide quick attendance (owner decisions 2026-12-28)**, `/attendance/branch` (`attendance.mark`: owner,
  admin, coach; platform staff never take attendance):
  - One list of **every player of every branch**, the same for everyone who takes attendance (a coach too, beyond his
    own branch on this screen only), with a branch filter. Marks are PRESENT / LATE / ABSENT / EXCUSED; available **any
    time today** (this screen is the exception to the 15-minute window; the per-session sheet keeps the window).
  - A player is recorded only in a group of a **branch he is enrolled in**. A mark goes to the player's group that
    trains today, or his only group; otherwise the user picks the group among his branches' groups (a player without a
    group is recorded in the chosen group's session without changing his memberships).
  - **Finish** saves **one session for the academy, its players split into sections by group and branch** (owner decision
    2026-12-29), whatever the number of groups. Each section keeps its group's time (its timetable slot's, else the one
    already held today, else the time it was taken for 90 minutes); the group's **unmarked members are recorded
    absent**, except a member of two groups who trained with his other group. Finishing **closes** the session
    (2026-12-28b); a closed session is refused and its players are locked on the screen (change request instead). A
    coach is not offered the sheet of another branch's session (the sheet keeps the branch scope).
  - **A new player can be registered from this screen by anyone who takes attendance, coaches included**, into the
    chosen group and its branch (no sign-in accounts); this is the only place a coach registers a player. A group page
    offers the same one-step "new player" to users with `players.create` + `groups.manage`. The group is always picked by
    the user, never guessed (preselected only when the list is filtered by a group).
  - **How one session is stored:** a section is a row of `attendance_sessions` (branch, permissions, reports, portals and
    evaluations depend on its group and branch); the rows of one session share `sheet_id`. The session list and the
    attendance report count and show a sheet once (`GET /attendance/sheets/:sheetId` opens it). A coach sees only the
    sections of his own groups and branch. The timetable report (`/reports`) still counts each group's training, because
    it compares held with planned group sessions. A later finish on the same day is another session.
  - **Another session on the same day (owner request 2026-12-30):** once a session is finished, "New session" on the same
    page starts another one at once, with no waiting time, even for the same groups. The finished one stays closed and
    unchanged. The new one takes a timetable slot of today that has already opened and has no closed session, else the
    time it is taken for 90 minutes; never a slot still to come. The absence rule applies to each session. Sending the
    same finish twice (`sheetId`) saves one session.
  - **Payments (owner decision 2026-12-29), never required:** the owner and the admins (`payments.quick_record`) see what
    each player owes and may type what he pays next to his name. It is recorded at once, apart from finishing. The oldest
    unpaid subscription is settled first. Each player shows: paid (and when the next one is due), partly paid with what is
    left, or how many unpaid subscriptions and their total (2026-12-30). Nothing is taken above what he owes, so
    recording closes once he is paid up and opens when his next period starts. "Edit subscription" (there and in the
    new-player form) sets or changes a player's subscription under the rules of §Player finance below. A player without
    one, when the academy has a unified subscription, may pay up to its fee at his first training: it then starts today.
    A repeated submission (`idempotencyKey`) records nothing twice. Coaches and
    platform staff neither see nor record money here. The entry is a normal ledger row: the owner sees it in the finance
    page and only the owner reverses it. **A payment belongs to a session (2026-12-30):** finishing records the amounts
    still typed (one that fails stops the finish), then counts what the session's players paid here today, and is in no
    session yet, in that session's cashier. A payment typed for a player whose session is already finished goes to that
    session. A session whose cashier is closed takes nothing more. The session sheet shows the total and what each player
    paid to the owner and the admins only. A payer who is in no section stays in the finance page only. What is not paid is listed there under "Unpaid by players", longest overdue first.
- **QR inside quick attendance (owner decision 2026-12-28b):** the camera panel is open from the start on the quick
  attendance screen, next to manual marking (both at once; it can be closed). A scanned player card (or a typed code)
  shows the player's status at once and marks him PRESENT, or LATE when scanned past the academy's grace minutes after
  the start of his group that trains today; the mark is saved with the others on finish. The old scanner page opens
  quick attendance.
- **Finishing closes for good (2026-12-28b):** "Finish attendance" closes the session at once; finishing is
  refused for a session already closed (also by the automatic end-of-session close). A closed session is final.
- **Changing a closed session (2026-12-28b, revised the same day):** the **owner**, the **admins** and a **coach given
  the permission** (`tenant_memberships.can_correct_attendance`, set by the owner or an admin from the staff list)
  change it directly; any other coach sends a change request (new status; the reason is optional since 2026-12-29; one open request per player and
  session) that reaches the admins and the owner, and an admin or the owner approves or rejects it (the requester is
  notified). Every change goes through `attendance_corrections` + `attendance_events` + audit. Platform staff, who never
  take attendance, neither request nor change.
- **Quick attendance without a connection (owner request 2026-12-31):** once the page was opened online on a device, it
  opens and works there offline for a week with the last list of players. "Finish" keeps the attendance and the amounts
  typed on the device; they are sent by themselves, once, when the connection is back, from any page of the app.
  - The session counts from when it was taken: that moment picks its timetable slot and is the arrival time. It must arrive
    the same day, or within 6 hours when that runs past midnight. A timetable session that ended by itself still takes it; one
    finished by staff does not.
  - A refused attendance stays on the device with the reason, to be put back on the list or deleted. A refused payment does
    not hold the attendance back; it is shown to be collected again.
  - Card scanning, new players, subscriptions, expenses and change requests need a connection.
  - Signing out removes the players' list from the device. Attendance not sent yet stays (ids only, no names) and is sent when
    the same user signs in again.
- Marking requires the player to have an **ACTIVE enrollment in the session's branch**.
- **Optimistic concurrency**: records carry `version`; mismatched `expectedVersion` → `CONCURRENCY_CONFLICT`.
- **Idempotency**: mutation `idempotencyKey` unique per tenant; replays return the stored response.
- Every change appends an `AttendanceEvent` (source MANUAL / QR_CHECKIN / BULK_MARK / SYSTEM).
- **Closed sessions** reject marking, QR generation, scans and offline sync — changes go through **corrections**:
  `attendance.correct`, optional reason (2026-12-29), version-checked, stored in append-only `attendance_corrections`.
- **Session QR** (`/qr` then `/checkin-qr`): time-limited secret; expired / invalid tokens rejected.
- **Player-card scan** (`/scan-player-qr`): card must exist, not revoked, player ACTIVE and enrolled in the branch;
  duplicate check-in reported; status PRESENT or LATE using `computeLateness`:
  late if check-in (in tenant timezone) is more than `tenant.latenessGraceMinutes` (default 15) after `startTime`.
- **Offline sync**: device batches with observed times, flagged `isOfflineSync`.
- **Reports** (`reports.read`): aggregated attendance statistics.
- **Who may leave (owner request 2026-12-31, `reports.read`):** active players absent 3 times in a row or more in the last 90
  days (an excused absence neither counts nor breaks the row), or whose oldest unpaid subscription started 15 days ago or
  more, with whom to call. Both reasons first. Platform staff see the absences only, never the money.

### 2.9 Evaluations

- `overallScore` = average of technical, tactical, physical, behavioral scores (2 decimals).
- `isPublished` defaults to true; only published evaluations reach portals; `privateCoachNotes` stay internal.
- Templates (`evaluations.manage`) hold criteria JSON per sport/age category.
- Development profile and rankings aggregate evaluations per player/tenant.

### 2.10 Academy finance

- **Plans**: per branch (optional), billing period MONTHLY/QUARTERLY/ANNUAL/PER_SESSION, fee, currency (default EGP).
- **Player subscription**: net fee = max(0, fee − discount); status starts **ACTIVE if net fee = 0 else OVERDUE**.
- **Automatic renewal (owner decision 2026-12-30):** each period is a subscription row of its own. When the player's latest
  one ends (its plan's 1/3/12 months, never before the renewal date written on it), the next is added with the same plan,
  fee and discount, on the same day of the month, whether he attended or not. Unpaid periods add up; all the months
  passed since an old subscription are counted. No renewal for inactive players (the time away is not charged when they
  come back), per-session plans, free subscriptions, or EXEMPT / PAUSED / EXPIRED. What was paid in advance covers the next
  periods. It runs hourly and before balances are read. Entering by hand a period of the same plan that is already
  running, or any period over a running unified one, is refused (409).
- **Unified subscription (owner decisions 2026-12-30), `subscriptions.manage`: owner and admins, not platform staff.**
  One monthly fee for every player, stored as the academy's single default plan (`player_subscription_plans.is_default`).
  - The first time it is set: active players without a subscription get it from the first session each attended (past
    months are owed, less earlier payments); players already paying that amount monthly join it; any other amount stays as
    a **special** subscription. From then on, a player who attends without a subscription gets it by himself.
  - Changing it later starts with each player's next month; current and past months keep their fee. **Exception:** on the
    day it was first set, a change also corrects the unpaid months it was just given to (a mistyped amount).
- **Editing one player's subscription (2026-12-30), same permission:** the unified one, a plan, or a monthly amount of his
  own (private training). While he has paid nothing at all it corrects every unpaid month; after that it applies to the
  current month if nothing was paid of it, else from the next (`next_plan_id`, `next_fee_amount`). A paid month is never
  reopened. A discount does not carry over to the new fee. Audited with the previous fee.
- **Exempt from the subscription (owner request 2026-12-30), same permission and same rule:** a player who never paid has
  everything he owes cleared; one who paid before keeps his older unpaid months, and the exemption starts with the current
  month, or with the next when the current one is paid. Stored as a row with no fee and status `EXEMPT` (its start date is
  the first exempt day); it never renews and the unified subscription is not given to him. Choosing a subscription again
  starts it today, or simply goes on when the exemption had not started. The desk refuses a new subscription for an exempt
  player (409).
- **Collect payment** (`payments.create`): creates a COMPLETED `MEMBERSHIP_FEE` transaction with receipt number
  (given or `REC-<yyyymmdd>-<8 random characters>`, unique per academy); applies the amount to the given subscription, else the oldest unpaid one, then to his other unpaid ones (2026-12-30):
  `paid += amount`, `outstanding = max(0, outstanding − amount)`, status `ACTIVE` if nothing outstanding else `PARTIAL`.
  Emails a receipt to the player's primary guardian with an email.
- **Reverse** (`payments.refund`): reason required; never deletes; sets REVERSED with who/when; a reversed transaction cannot be reversed again;
  for membership fees, takes it back from every subscription it settled, restores outstanding/paid and recomputes status (`PARTIAL` / `OVERDUE` / `ACTIVE`).
- **Session expense** (`session_expenses.create`): amount > 0 (rounded to 2 dp); session branch must match; branch-scoped users only for their branch;
  since 2026-11-24 only the OWNER records session expenses (and they are approved at once);
  idempotency key + 60-second duplicate guard. Created as PENDING.
- **Approve / reject** (`session_expenses.approve`): **separation of duties** — an approver cannot approve their own expense;
  already-approved/rejected/reversed expenses are refused accordingly.
- **Cashier summary**: per session — attendees/absent/late, active/overdue subscribers, cash vs electronic collected,
  expenses, net cash movement. Non-assigned coaches cannot view it.
- **Cashier close**: upserts one `SessionCashierClosing` per session (re-closing overwrites), marked reconciled; audited.
- **Dashboard**: academy financial metrics (optional branch filter).

### 2.10a Expenses and staff accounts (owner decisions 2026-12-31)

- **Who an expense is for:** a player, a coach, an admin, the academy owner, or general. It always keeps what it was spent
  on and who recorded it.
- **Player:** the amount becomes his debt, shown to him and his guardian beside the subscription. Owner and admins record
  what he pays back, in full or in part, never more than is left. It is paid at the academy, not online.
- **Staff:** whoever records it chooses: taken from the person's pay, or borne by the academy. Both show on the person's
  statement; only the first changes the balance.
- **Who records:** everyone who takes attendance, from quick attendance. Owner and admins at once; a coach's expense waits
  for the owner and counts only after approval. Platform staff never record money.
- **Staff account:** salary (once per month) + bonuses − deductions − expenses on the account − money received. The balance
  is added up from the rows, never stored. Only the owner sets salaries and records pay, never more than is owed: an advance
  is an expense on the account. Each person sees only their own account (`/account/statement`), and the database enforces it.
- **Corrections:** nothing is deleted. Money and expenses are reversed, salary lines are voided, both with a reason. An
  expense that was partly paid back is reversed only after its repayments. An approved expense is reversed, not rejected.
- **Net cash on the finance page** is this month's income minus this month's expenses and pay.

### 2.10b Online payments (phase A, 2026-11-22)

- A player, or a guardian for their children, sees **dues**: subscriptions with an outstanding balance > 0, not
  EXEMPT/PAUSED/EXPIRED, in an ACTIVE academy.
- **Subscription and payments in the portals (owner request 2026-12-30)**: the player, and a guardian for each child, see the
  state (paid up, payment due, exempt, stopped, none), the price with its discount, the next renewal, every unpaid period and
  the latest 24 payments with method and receipt number; a payment the academy reversed is marked cancelled. Never shown:
  other players, the academy's expenses and totals, staff names, notes and reversal reasons.
- **Pay now** pays the **whole outstanding balance** of one subscription by card or wallet (Paymob hosted checkout).
  Only the subscription's player or one of their guardians can start it; the currency must match.
- The money goes to the **platform's merchant account**; the platform owner transfers each academy its share later
  (recorded in `academy_payouts`).
- A payment counts only when Paymob's **signed** confirmation arrives (never from the return URL). It is then recorded
  exactly like a cashier payment (method ONLINE, receipt number, receipt email to the guardian), and only once.
- A declined or abandoned payment changes nothing in the balance.
- Refunds are made in Paymob; reversing the ledger entry in the platform does not refund the card.
- **Platform subscription (phase B)**: only the academy **owner** pays it online, one billing cycle per payment. Price =
  monthly price (negotiated, else the plan's) times the cycle's months (1/3/6/12); an annual cycle on the list price uses
  the plan's yearly price when set. After Paymob's signed confirmation the subscription becomes ACTIVE, the renewal date
  moves forward one cycle from the later of today and the current renewal date, and a PAID invoice is issued.
- **Payouts**: the platform owes each academy what its families paid online minus what was transferred. Platform staff
  see the balances; only the **platform owner** records a transfer, never more than the balance. The academy sees its
  own collections, transfers and the amount still held by the platform.

### 2.11 Branches & academy settings

- Branch code unique per academy; branch manager must be an ACTIVE member.
- `DELETE /branches/:id` = **archive** (status INACTIVE) with history preserved; `deletion-impact` previews counts.
- Academy profile (`tenant.update`): name, contact, currency, timezone, logo, lateness grace, etc.
- **Logo** (owner request 2026-12-30): optional at registration, added or changed later in the settings by the owner. PNG, JPEG
  or WebP up to 300 KB. It moves from the application to the academy on approval. Everyone working in the academy sees its
  logo and name instead of the Sportexus brand. Logo images are public to anyone who has their (random) address.
- **Colour** (owner request 2026-12-30): optional, chosen by the owner at registration or in the settings (`tenant.update`). It
  replaces the platform's accents for the academy's staff, players and guardians; colours with a meaning (green for present and
  paid, red for errors) never change. Shades that would be hard to read are adjusted automatically. No colour: Sportexus colours.
- **Installed app** (owner request 2026-12-30): the phone app carries the academy's name and logo; without a logo it keeps the
  Sportexus icon.
- **QR card**: a player's first card is issued when staff open it or when the player opens their portal, whichever is first.
- **E-mails about an academy** (invitations, accounts, enrolment, receipts, weekly report, join requests) carry its logo, name
  and colour and are signed "<academy> via Sportexus". Platform and account-security e-mails stay Sportexus.

### 2.12 Platform governance

- **Academy status**: ACTIVE / SUSPENDED; SUSPENDED also suspends the tenant subscription; re-activation restores it.
- **Archive/delete** (Owner only, confirmation slug must equal tenant slug): permanent delete only when the academy has
  **no players, attendance events or financial transactions**; otherwise it is suspended and all members' refresh tokens are revoked.
- **Support access**: records an audited 1-hour READ_ONLY_SUPPORT grant (an audit entry; no impersonation token is issued).
- **User security policy**: suspend / force password reset / platform flags; protections for Owners (above).
- **Storage maintenance**: dry-run, then execute purge of expired/revoked refresh tokens. Audit logs are append-only and
  are **retained**; aged operational logs are only counted until a retention policy is decided (K5, open question 13).

### 2.12a Plans, announcements and offers for visitors (owner decision 2026-12-31)

- **Plans:** every active plan shows on the landing page as the platform admin edits it. A plan with price 0 reads "by
  agreement". A disabled plan is hidden.
- **Choosing a plan while registering:** optional, and preselected from the plan's card on the landing page. It is a wish,
  not a payment: the platform admin sees it on the application, the approval starts from it, and the admin can change it. A
  plan disabled meanwhile is left out and the application still arrives.
- **Announcements:** written by the platform admins with a start, an optional end and an optional button. Each shows on the
  landing page, inside the app (to everyone or one kind of user, until dismissed on that device), or both.
- **Offers:** an announcement can give free months, a percentage off for some months, or both. It must have an end, and only
  one offer runs at a time.
- **Who gets it:** the database records the running offer on the academy's application the moment it is sent. Approval gives
  it, even if the offer has ended or changed since. Free months are a trial ending on the first renewal date; the discount
  counts from there. Academies the platform creates itself get no offer automatically.

### 2.13 Notifications, email, audit

- Notifications are per user (optionally per tenant) with `href` deep links; read/unread; mark-all.
- **On the phone (owner request 2026-12-31):** every notification a person gets under the bell is also shown on the screen of
  each device where they turned notifications on, for every role, in that device's language. Each person allows it on their own
  device: from the offer above the pages, or from the bell. Only "another admin reviewed this application" stays under the
  bell. A device follows the account that is signed in on it; signing out or a suspended account removes it.
- **Who may leave, weekly:** with the weekly report (Friday 22:00 academy time) every owner gets one notification with
  how many players may leave and the first three names, by the same rule as the list on the reports page. Nobody at risk: none.
- **Guardians (2026-12-31)** with a linked, active account hear about each child:
  - present, late or absent, when the session is closed (by staff, by quick attendance, or by itself); an excused absence is
    not sent. A later correction sends the new status. Only sessions of the last two days.
  - a subscription that renews within 3 days, once per renewal, between 10:00 and 20:59 academy time.
  - The same news is never sent twice (`dedupe_key`). It is under the bell, and on every phone where the guardian turned
    notifications on; signing out or a suspended account removes the phone. No WhatsApp messages (owner decision).
- Emails: application received/approved/rejected/more-info, password reset & changed, email verification,
  staff invite, platform admin invite, enrollment welcome, payment receipt, subscription alert. Retried up to 3 times. Mostly Arabic by default.
- Audit: `AuditService.logEvent` on security and business actions; table is append-only at DB level.

---

## 3. System-wide constraints

1. **Tenant isolation is defense-in-depth**: guard (membership) → service filters (`tenantId`) → PostgreSQL RLS (transaction-local settings).
   Tenant IDs used for queries must come from `TenantGuard`, never directly from the request body.
2. **Nothing financial or attendance-related is hard-deleted**: reversals, corrections, archives.
3. **Optimistic locking + idempotency** on attendance writes; idempotency on expenses.
4. **Neutral responses** on forgot-password / resend-verification (no account enumeration).
5. **Production config is fail-closed**: secure cookies, non-default JWT secret, no wildcard CORS, Redis required
   (unless explicitly allowed in-memory), non-admin DB role.
6. **UI restrictions are not security**: all authorization is enforced by the API.
