# Vylaura security baseline

Status of this document: an engineering record of controls actually implemented
in this codebase, the gaps that remain, and the risks that are accepted.

**What this document does not claim.** Vylaura is not certified, accredited or
audited against anything. Nothing here asserts NIST certification, ISO
certification, SOC 2, or legal compliance with the DPDP Act. NIST CSF 2.0 and
OWASP ASVS are used as *reference frameworks* to structure the work and to find
gaps; using them is not the same as being certified against them. Several DPDP
obligations are policy and contract questions that code cannot answer, and are
marked **Requires legal/business review**.

Scope: the Express API (`Vylaura-backend`) and the Next.js client
(`Vylaura-frontend`). Supabase Auth, Supabase Postgres and Railway are third
parties whose own controls are outside this review.

Companion documents:

- `docs/runbooks.md` - five operational runbooks: backup and restore, retention
  and erasure, answering a customer's request about their data, security alerts
  and breach response, and break-glass recovery.
- `docs/data-protection.md` - the verified data-flow inventory, the fiduciary and
  processor position, the children analysis, and current-law findings with the
  date each source was checked.

Frameworks are cited at the versions current on 3 September 2026: **OWASP Top
10:2025** and **OWASP ASVS 5.0.0**. Both superseded the versions this document
previously used, and section 6 was reassessed rather than relabelled.

---

## 1. Security architecture

### 1.1 What Vylaura is, from a security point of view

A multi-tenant POS and CRM. One Postgres database holds every franchise. The
data that matters is customer personal data (name, phone, gender, visit and
spend history), staff records including pay rates, and the financial record of
every bill.

There is **no payment processing**. `payment_method` records how a customer
paid at the counter (`cash | upi | card`); no card number, CVV, token or
banking credential is ever transmitted or stored. This removes the largest
category of risk from the system entirely and is a deliberate design decision,
not an omission.

### 1.2 The isolation model

Tenant isolation is enforced **in the application**, not by the database.
Supabase's `service_role` has `BYPASSRLS`, so RLS policies never fire for this
backend. RLS is enabled deny-all on every table, which defends the public
`anon` key and nothing else.

Five layers, in the order a request meets them:

| # | Layer | Where | What it decides |
|---|---|---|---|
| 1 | Authentication | `middleware/auth.ts` | Is the JWT valid, and is this email in `app_user` and active |
| 2 | Rate limiting | `middleware/rate-limit.ts` | Is this caller asking too often |
| 3 | Branch verification | `middleware/branch-scope.ts` | Is the `branchId` they named one of **their** branches |
| 4 | RBAC | `middleware/rbac.ts` + service-layer assertions | May this role perform this action |
| 5 | Repository scoping | every `*.repo.ts` | Every query filtered by `franchiseId`, and `branchId` where relevant |

Layer 5 is the guarantee. An ESLint rule (`no-restricted-imports` on
`db/client`) makes it a build error to query the database outside a `*.repo.ts`
file, so the scoping cannot be bypassed by accident. `isolation.test.ts` seeds
two branches and asserts every list endpoint returns zero rows from the other.

### 1.3 Authentication

Google sign-in through Supabase. The backend verifies the JWT against
Supabase's **JWKS endpoint** - asymmetric, so there is no shared secret to leak
and key rotation does not break anything. `issuer` and `audience` are both
checked, which closes token-substitution from another Supabase project.

Access is **invite-only**: a valid Google login with no `app_user` row is
refused with `403 NOT_INVITED`. There is no sign-up, no password, and no
password-reset flow - so the entire class of password-storage and reset-token
vulnerabilities does not exist here. Deactivating a user takes effect on their
next request, because `isActive` is checked at authentication time rather than
being baked into the token.

---

## 2. Threat model

| Actor | Can already | Wants | Principal control |
|---|---|---|---|
| Anonymous internet | Reach `/health` and the Meta webhook | Read or write any salon data | Authentication on the whole `/api/v1` router; unknown paths are indistinguishable from real ones |
| A Staff user | Ring up a bill | See the invoice register, remove discounts, see other people's numbers | RBAC + service-layer assertions + leaderboard own-row filter |
| A Receptionist | Bill, manage customers | See cost prices, manage the team, export reports | Owner+ gates on inventory, users, reports |
| An Owner at branch A | Manage branch A | Reach branch B's staff, reviews, memberships, prices | Branch-scoped write predicates (section 4) |
| A Super Owner of franchise A | Everything in franchise A | Reach franchise B | `verifyBranchScope` + repo `franchiseId` filters |
| A curious authenticated user | Hold a valid token | Enumerate other tenants' records by id | Every lookup is scoped; a foreign id returns 404, not 403 |
| A compromised logo host | Serve bytes | Reach the internal network via the server | `lib/safe-fetch.ts` |
| Anyone who finds the webhook URL | POST to it | Forge delivery receipts | HMAC signature, fails closed |

**Highest-consequence scenario:** a bug that drops a `franchiseId` predicate in
a repository function, leaking one salon's customer list to another. That is
why the ESLint rule and `isolation.test.ts` exist, and why the branch check was
moved to middleware rather than left to each call site.

---

## 3. Findings

Severity uses the usual scale. "Exploitable by" states the minimum access
required, which is what actually determines real-world risk here.

### CRITICAL

None found.

### HIGH

| # | Finding | Exploitable by | Status |
|---|---|---|---|
| H1 | **A Super Owner's `branchId` was never verified against their franchise.** `resolveBranchScope()` pinned every other role to their own branch but returned a Super Owner's requested id unchecked. Reads mostly survived because repo queries also filter `franchiseId`, but write paths took it straight through: creating staff, recording a stock purchase, selling a membership, and `next_invoice_number(branchId)` - which increments **another franchise's** invoice counter. | An authenticated Super Owner | **Fixed** |
| H2 | **SSRF via the branch logo.** `branch.settings.logoUrl` is fetched server-side to draw on invoice PDFs. A plain `fetch()` accepted any URL, so `http://169.254.169.254/…` would retrieve cloud instance metadata and render the response into a PDF the same user could download. | An authenticated Owner | **Fixed** |
| H3 | **No rate limiting anywhere.** No limit on any endpoint. A single caller could exhaust the 10-connection pool and stop the salon billing, or walk ids at full speed. | Anyone with a token; partly anonymous | **Fixed** |
| H4 | **Backups had never run.** `jobs/backup.ts` was written, complete and correct - and was never registered with the queue. There was no recovery path at all beyond whatever Supabase's plan provides. | n/a (availability) | **Fixed** |
| H5 | **No audit trail.** Nothing recorded who voided a bill, changed a price, changed a commission rate, granted access, or exported customer data. | n/a (accountability) | **Fixed** |

### MEDIUM

| # | Finding | Exploitable by | Status |
|---|---|---|---|
| M1 | **Cross-branch writes inside a franchise.** `skipReply`, `membership.cancel`, `staff.update`, `staff.softDelete` and the catalogue mutations were scoped by franchise only. An Owner at branch A could change branch B's staff **commission rates**, cancel their customers' memberships, or edit their prices. | An authenticated Owner | **Fixed** |
| M2 | **The Meta webhook was an unauthenticated write.** `POST /api/v1/webhooks/whatsapp` sits outside the authenticated router by necessity and had no signature verification, so anyone who found the URL could post fabricated delivery statuses. | Anonymous | **Fixed** |
| M3 | **Unbounded request arrays.** `items[]` on quote/invoice had a minimum and no maximum. A single request with 100,000 lines becomes 100,000 catalogue lookups. | Anyone with a token | **Fixed** |
| M4 | **Customer phone numbers written to logs.** `whatsapp.client.ts` logged the full number on every skipped send. Logs are retained and shipped onward; this is personal data leaving its intended context. | n/a (privacy) | **Fixed** |
| M5 | **Vulnerable transitive dependencies.** `qs` (2 advisories), `uuid` via `exceljs`, `drizzle-orm`. | Depends | **Partly fixed** |

### Round two (3 September 2026)

| ID | Finding | Reachable by | Status |
|---|---|---|---|
| H5 | **The backup was not restorable, and nothing said so.** Two faults in `TABLES_IN_FK_ORDER`: three tables were absent entirely (`membership_redemption`, `whatsapp_campaign`, `audit_log`), so 21 of 24 tables were being saved; and `membership` was listed before `invoice` despite `membership.invoice_id` referencing it, so a restore died on a foreign key violation at the first membership ever sold on a bill, which is the normal path. The redemption ledger was the worse of the two: restoring without it would have handed every member their spent benefits back and broken the reversal a void depends on. The nightly job ran, the file was written, the log line said it worked | n/a (availability and integrity) | **Fixed**, and guarded by a test that compares the list against the live schema and against `pg_constraint` |
| M6 | **The identity binding was trust-on-first-use and never enforced again.** `authenticate` finds the account by email, links the Supabase `sub` on first sign-in, and then never compared it. A Google Workspace admin can delete a user and create a new one at the same address: different person, different `sub`, same email. That account would silently have inherited the departed employee's row, including a Super Owner's, with nothing logged | Anyone who can control an email address at the identity provider | **Fixed.** Fails closed on mismatch, reports to the security monitor, and re-linking is a break-glass procedure requiring database access rather than an API |
| M7 | **DNS rebinding against `safe-fetch`** (previously accepted as R4). The address was checked and then `fetch` resolved the name a second time. An Owner controlling DNS could answer with a public address for the check and 169.254.169.254 for the connection, and have cloud metadata rendered into an invoice PDF they then download | An Owner who controls a DNS server | **Fixed.** The connection now goes to the checked address |

### LOW / accepted

| # | Finding | Status |
|---|---|---|
| L1 | Rate limiting is per process, so two instances allow double the quota. | Accepted, documented (section 7, R3) |
| L2 | `safe-fetch` resolved DNS and then let `fetch` resolve again, so a hostile resolver could answer differently the second time (DNS rebinding). | **No longer accepted. Fixed in round two as M7**; see section 4.11 |
| L3 | No MFA for Super Owner accounts. | Open (section 7, R1) |
| L4 | Audit entries are written on a promise nobody awaits, so an entry can be lost if the process dies mid-request. | Accepted by design - an audit write must never fail a bill |

---

## 4. Controls implemented

### 4.1 Tenant boundary - `middleware/branch-scope.ts`

Every `branchId` arriving in a query string or request body is checked against
the caller's franchise before any handler runs. Malformed input is refused as
`VALIDATION_FAILED` before it reaches Postgres; a branch belonging to another
franchise is refused as `WRONG_BRANCH`, using the identical message a
wrong-branch request already gets so the response cannot be used to probe which
branch ids exist.

Positive results are cached for the process lifetime - a branch cannot move
between franchises, because no code path allows it. Negatives are never cached,
so a newly created branch works immediately.

### 4.2 Branch-scoped writes

`assertOwnBranchOrShared()` in `lib/context.ts` allows a franchise-wide
resource (`branchId === null`) and the caller's own branch, and refuses
anything else. Applied to service, combo and discount-rule mutations. Staff and
membership writes use a `writeScope` predicate that adds `branchId` to the
existing franchise filter.

### 4.3 SSRF prevention - `lib/safe-fetch.ts`

Applied to the only place the server fetches a user-supplied URL. `https` only;
credentials in the URL refused; redirects refused rather than followed;
hostname resolved and **every** returned address checked against loopback,
private, link-local (including `169.254.169.254`), CGNAT, multicast and the
IPv6 equivalents including IPv4-mapped forms; content-type restricted to
images; size capped at 2 MB by both the declared header and the actual body.
`logoUrl` is additionally constrained to `https://` at the schema.

### 4.4 Rate limiting - `middleware/rate-limit.ts`

Fixed-window, keyed on the authenticated user id where there is one and the
socket address otherwise. Three tiers: 600/min general, 60/min for billing,
reports and WhatsApp, 120/min for the unauthenticated surface. Standard
`RateLimit-*` and `Retry-After` headers so a well-behaved client can back off
before it is cut off. `trust proxy` is set to exactly one hop so a client
cannot forge `X-Forwarded-For` and choose its own bucket.

### 4.5 Webhook authenticity

`verifySignature()` computes HMAC-SHA256 over the **raw** request body - kept
by an `express.json` verify hook for webhook paths only, because a parsed and
re-serialised body will not reproduce Meta's bytes - and compares with
`timingSafeEqual`. **Fails closed:** with no `WHATSAPP_APP_SECRET` configured
nothing is accepted.

### 4.6 Audit logging - `audit_log` (migration 0015)

Append-only. Records actor (id, email and role copied at the time), action,
entity, tenant, IP and a small `details` object. Covers: access grants and
revocations, role and branch changes, invoice creation and voiding, price and
discount-rule changes, commission-rate changes, membership plan changes and
cancellations, stock purchases and level changes, campaign sends, public review
replies, branch settings changes, and **report exports** - the last because a
spreadsheet of customer names, numbers and spend leaving the system is a
data-access event.

`details` deliberately records *which fields changed* rather than their old and
new values for personal data. Passwords, tokens and payment credentials are
never written; none exist to write.

Writes never throw: a failed audit insert is logged and swallowed rather than
failing the action it was recording.

### 4.7 Security headers and transport

Helmet with an API-appropriate CSP (`default-src 'none'`, `frame-ancestors
'none'`, `base-uri 'none'`, `form-action 'none'`), `noSniff`, `no-referrer`,
HSTS, and `X-Powered-By` removed. CORS is a single configured origin with
credentials and only `Content-Disposition` exposed.

### 4.8 Business-logic integrity (pre-existing, verified)

These were already correct and the review confirms them:

- **Prices always come from the database.** A client cannot send a price. The
  one exception, `unitPrice` on a variable-price service, is rejected on a
  fixed-price service and floor-checked against the menu price.
- **Totals are recomputed server-side.** `expectedTotal` is a safety check: if
  the server disagrees it returns 422 with the new quote rather than charging a
  different amount.
- **Discount authority is enforced server-side**, not by hiding a button.
- **Only one rule discount per bill**, refused rather than silently stacked.
- **Membership benefits are chosen by the server.** The client asks; the server
  decides which benefit applies and what it covers from the service's own pool
  flags. A client cannot name the allowance.
- **The Royal ₹300 benefit** is once per membership, recorded in the redemption
  ledger, restored exactly on void.
- **Commission is frozen at billing time**, so a later rate change cannot
  rewrite what someone has already been paid.
- **Stock cannot go negative**: the deduction is a conditional `UPDATE … WHERE
  current_stock >= quantity` inside the invoice transaction.
- **Invoices are voided, never deleted**, and voiding reverses stock, counters
  and benefits in one transaction.
- **Role escalation is impossible through the API**: `user.policy.ts` prevents
  creating a Super Owner, editing your own account, or reaching another branch.

### 4.9 Injection

All SQL goes through Drizzle with parameter binding. Raw `sql` templates
interpolate **column references**, not user input; the two places that needed a
user value bind it explicitly with a cast. No string concatenation of user
input into SQL anywhere. No `eval`, no shell execution, no file uploads, no
path handling from user input.

The frontend renders through React (escaped by default), uses no
`dangerouslySetInnerHTML`, and never calls `supabase.from()` - all data goes
through the API.

### 4.10 Detection - `middleware/security-monitor.ts`

Counts four signals and writes one structured log line when a threshold is
crossed: rejected tokens, an account reaching past its role, sustained rate
limiting, and personal data leaving in bulk as files.

Mounted above `authenticate` so it sees the 401s that never reach a route, and
above the rate limiter so it sees the 429s. It listens on the response and
refuses nothing, so it cannot fail a request.

Alerts **once per window**, which is the property that decides whether anyone
still reads the channel in a month. It carries a count, a window and the
coarsest identifier that allows investigation, and deliberately carries no
tokens, headers, request bodies or customer data: a detection log that copies
what it protects is a second breach. Tested.

**Its limit is stated rather than glossed: nothing alerts anybody yet.** These
are log lines, and until a log drain matches on `SECURITY:` they are useful only
after somebody already suspects something. R6, Runbook 4.1.

### 4.11 Outbound requests pinned to a verified address

`safe-fetch` resolves the hostname, refuses every private and reserved range,
and then **connects to the address it just checked** rather than handing the URL
back to `fetch`, which would resolve it a second time.

The hostname travels as the `Host` header and as the TLS servername, so
certificate validation is unaffected: a pinned connection still has to present a
valid certificate for the name the Owner actually asked for. Written with
`node:https` rather than an undici agent, because adding a dependency to the
request path of a payments system is a supply-chain decision rather than a
convenience.

Closes M7 and R4.

### 4.12 Erasure that preserves the books

`anonymise()` in `customer.repo.ts` severs a customer's identity and leaves
every rupee where it was. The row is not deleted, because `invoice.customer_id`
references it and deleting would either orphan the bill or silently rewrite last
year's revenue.

Name, phone and the behavioural counters go. The replacement phone is
deliberately not a valid number, so nothing can dial it or mistake it for a
contact. `first_visit_at` and `last_visit_at` **stay**, and that is load-bearing:
two revenue reports join erased customers in without a `deleted_at` filter and
bucket on `first_visit_at`, so blanking it made their revenue count as neither
new nor returning and the split silently stopped adding up. A test asserts the
split still reconciles after an erasure.

Retention is a scheduled job that is **inert until configured**, then reports
before it acts, then caps how much one run may erase. See 8.2 for why no default
period ships.

### 4.13 Data principal rights

`GET /customers/:id/export` (Owner+, audited, counted as a bulk-export signal),
`PATCH /customers/:id` for correction, `POST /customers/:id/erase` (Owner+, and
the one place an audit write is awaited because the action cannot be undone),
and `POST /customers/:id/marketing-consent`.

The opt-out is honoured **unconditionally** by the campaign audience, including
against a hand-picked `customerIds` list, because naming a customer explicitly is
the real path by which somebody who asked to be left alone gets messaged again.

All staff-operated: customers have no login here, and building a customer-facing
authentication system would mean holding credentials for thousands of people who
currently give this business nothing but a phone number. Identity is therefore
verified off-system by a human, which is a boundary stated rather than
engineered around. Runbook 3.

---

## 5. NIST CSF 2.0 alignment

Reference framework only. Relevant subcategories, not a full mapping.

### GOVERN
| Objective | Implementation | Gap |
|---|---|---|
| Roles and responsibilities defined | Four roles with a documented access matrix; `permissions.ts` mirrored server-side | No named security owner. **Requires business review** |
| Policy documented | This document; `CLAUDE.md` records the locked business rules | No formal ISMS, no incident-response policy |
| Supply chain | Lockfile committed, `npm audit` run, `drizzle-orm` upgraded to clear a HIGH advisory | No SBOM, no digest pinning, no automated advisory monitoring. This is A03 in the 2025 Top 10 and the weakest area. **Open** |

### IDENTIFY
| Objective | Implementation | Gap |
|---|---|---|
| Asset inventory | Every table documented in schema with intent, and `backup.test.ts` now fails if the schema and the backup list disagree | No formal data-classification register |
| Data flows | `docs/api-contracts.md` for the API; `docs/data-protection.md` section 4 for the verified outbound inventory of what personal data reaches Supabase, Google, Meta, Anthropic and Railway | n/a |
| Risk assessment | Sections 3 and 7 of this document | Not periodic |

### PROTECT
| Objective | Implementation | Gap |
|---|---|---|
| Identity and access | Google SSO, invite-only, four roles, deactivation effective immediately, and the Supabase identity binding now verified on every request | **No MFA enforcement on the Google accounts (R1).** Not fixable from inside this codebase |
| Least privilege | Per-route RBAC; `/inventory/sellable` deliberately narrow so a receptionist never sees cost price | n/a |
| Data at rest | Supabase-managed encryption | Not independently verified |
| Data in transit | TLS at Railway; `https`-only outbound, pinned to a pre-verified address with the TLS servername preserved | n/a |
| Platform hardening | Helmet, CSP, rate limits, bounded payloads | n/a |
| Secrets | Zod-validated at boot; `.env` gitignored and never committed; no service-role key in the frontend | No secret rotation schedule |

### DETECT
| Objective | Implementation | Gap |
|---|---|---|
| Audit logging | `audit_log`, section 4.6, now also covering exports, erasures and consent changes | No alerting on the trail |
| Request logging | `pino-http` with an allow-list serializer (`lib/logger.ts`): method, path, query parameter NAMES without values, IP and user agent; no other headers. Errors drop query parameters and Postgres `detail`; business-error messages stay out of production logs. Tested in `logger.test.ts`, including that the real app is wired to it | No centralised log aggregation |
| Anomaly detection | `security-monitor.ts` counts rejected tokens, role probing, sustained rate limiting and bulk exports, and alerts once per window (section 4.10) | **Alerting is still absent.** The lines are written and nothing is configured to notice them. R6 |

### RESPOND
| Objective | Implementation | Gap |
|---|---|---|
| Incident handling | Deactivating an `app_user` revokes access at the next request. Runbook 4 documents triage, containment and the DPDP Rule 7 breach steps | No incident log; no breach notification template. **Requires business decision and legal input** |
| Forensics | Audit trail, immutable invoice history, and a documented evidence-preservation step before anything is rotated (Runbook 4.3) | **Log retention still undefined**, and IP addresses in logs are personal data. R11 |

### RECOVER
| Objective | Implementation | Gap |
|---|---|---|
| Backups | Nightly logical backup to a private Supabase Storage bucket at 03:00 salon time, before retention runs at 04:00 so a misconfigured erasure is recoverable. Coverage and foreign-key order now guarded by tests after both were found broken | **A live restore has still never been run.** Tooling and guards exist; a scratch database does not. R2 |
| Schema recovery | Migrations in version control; restore is: fresh database, migrate, import. `verify-restore` checks the function and CHECK constraints replayed, not just the tables | n/a |

---

## 6. OWASP assessment

### OWASP Top 10:2025

**Reassessed against the 2025 list**, which supersedes the 2021 one this
document previously cited. The 2025 edition is the 8th installment; it adds
Software Supply Chain Failures and Mishandling of Exceptional Conditions as
categories in their own right, and moves Security Misconfiguration to second.
Verified against https://owasp.org/Top10/2025/ on 3 September 2026.

| | Status | Notes |
|---|---|---|
| A01 Broken Access Control | **Addressed** | The main body of this review. H1 and M1 were real instances; both fixed and tested. Now also covers the identity binding (M6) |
| A02 Security Misconfiguration | **Addressed** | CSP, headers, `trust proxy` bounded to one hop, env validated at boot with the process refusing to start on a bad value |
| A03 Software Supply Chain Failures | **Partial** | **New category, and the weakest area.** Lockfile committed, dependencies deliberately few, and `drizzle-orm` was upgraded during this work to clear a HIGH advisory. But: no SBOM, no signed builds, no dependency pinning by digest, and no automated advisory monitoring. Nothing would notice a compromised transitive package |
| A04 Cryptographic Failures | **Low risk** | No passwords to store, no card data. Asymmetric JWT verification against a published JWKS, so there is no shared secret |
| A05 Injection | **Addressed** | Parameterised throughout; see 4.9. The two places building SQL from identifiers (`backup.ts`, `verify-restore.ts`) take them from a frozen list and from `information_schema`, never from input |
| A06 Insecure Design | **Addressed** | Server-authoritative pricing, idempotency keys, void-not-delete, erasure that severs identity while preserving the books |
| A07 Authentication Failures | **Addressed** | Delegated to Google and Supabase; rate limited; no account enumeration. The trust-on-first-use identity binding is now enforced on every sign-in (M6). **The residual risk is entirely outside this codebase: no MFA is enforced on the Google accounts (R1)** |
| A08 Software or Data Integrity Failures | **Partial** | Lockfile committed; webhook payloads HMAC-verified against raw bytes. No signed builds, no SBOM |
| A09 Security Logging and Alerting Failures | **Partial** | Audit trail exists, and detection now exists (`security-monitor.ts`, 4.10). **Alerting still does not.** The monitor writes log lines that nothing is configured to notice, so this cannot be called addressed |
| A10 Mishandling of Exceptional Conditions | **Addressed** | **New category.** The relevant question is what fails open. Reviewed: the WhatsApp webhook fails closed with no secret; `authenticate` fails closed on a binding mismatch; `safeFetch` refuses on any doubt and returns a reason rather than throwing; the restore guard refuses on an unparseable production URL. Two deliberate fail-opens are documented and bounded: audit writes never fail the action they record (R7), and the security monitor never fails a request |

**SSRF** was A10 in 2021 and is folded into A01 in 2025. It remains addressed,
and the DNS-rebinding gap that was previously accepted is now closed (4.11).

### OWASP ASVS 5.0.0

**Reassessed against ASVS 5.0.0** (May 2025), which supersedes the v4 this
document previously cited. 5.0 is the largest revision in the standard's
history and renumbers most chapters, so the mapping below is to 5.0's own
chapter names rather than v4's.

| Chapter | Assessment |
|---|---|
| V1 Encoding and Sanitization | Zod on every route body and query; `validate()` replaces the input with the parsed result, so a handler cannot see unvalidated data. Mass assignment is prevented because only whitelisted keys survive parsing |
| V2 Validation and Business Logic | Server-authoritative pricing, enforced single discount, idempotency on billing, void-not-delete. The business-rule suites are the test of this |
| V3 Web Frontend Security | API only; no HTML is rendered. CSP `default-src 'none'`, CORS pinned to one origin |
| V4 API and Web Service | Consistent envelope, rate limited, no verb tunnelling, documented contract |
| V6 Authentication | Delegated to Google. **No local credential store, so the whole password chapter is not applicable by design**, and that is the correct reading rather than an evasion: there is nothing to hash, rotate, or leak. The identity binding is now verified on every request |
| V7 Session Management | Supabase-managed JWT, short-lived with refresh. Deactivation is effective immediately because `is_active` is checked on every call. **Gap: no server-side revocation of an individual token before it expires** |
| V8 Authorization | Deny by default, enforced server-side at every layer; the `permissions[]` sent to the client is explicitly documented as UI-only |
| V9 Self-contained Tokens | Asymmetric verification against JWKS, with issuer and audience both pinned |
| V10 OAuth and OIDC | Google to Supabase. Not implemented here, so the requirements land on Supabase's configuration rather than on this code |
| V11 Cryptography | No secrets stored beyond environment variables; no home-grown cryptography anywhere |
| V12 Secure Communication | TLS in transit; `https`-only outbound; outbound requests pinned to a verified address with TLS servername preserved |
| V13 Configuration | Env validated at boot; the process refuses to start on a bad value; secrets never committed |
| V14 Data Protection | Data minimisation: no cost price to receptionists, no card data at all, no date of birth, phone numbers masked in logs. Erasure severs identity while preserving financial records |
| V16 Security Logging and Error Handling | Single error handler, no stack traces in production, sensitive headers dropped rather than masked. Detection added; **alerting outstanding** |
| V17 WebRTC | Not applicable |

---

## 7. Risk register

Updated 3 September 2026, after the second round of hardening.

| ID | Risk | Sev | Impact | Likelihood | Mitigation | Status |
|---|---|---|---|---|---|---|
| R1 | **No MFA on any Google account used for Vylaura** | High | Vylaura has no password system and no MFA of its own by design, so the strength of every account is exactly the strength of its Google account. A phished Google account is full franchise access | Medium | Enforce 2-Step Verification in Google Workspace admin, above all on the account owning the Supabase project. Runbook 5.5 | **Open - REQUIRES EXTERNAL CONFIGURATION. Highest-value control outstanding** |
| R2 | Backup restore never executed | High | A backup that cannot be restored is not a backup | Medium | Tooling now exists (`npm run db:verify-restore`) with production guards and 19 unit tests, and it already found two real faults (H5). **A live restore has still never been run**: no scratch database was available. Runbook 1 | **Open - REQUIRES EXTERNAL CONFIGURATION (a scratch database)** |
| R3 | Rate limits and detection counters are per process | Medium | Two instances each allow the full quota; a restart clears everything. A slow attack spread across restarts stays under every threshold | High if scaled | Move both stores to Redis or Postgres when this runs on more than one instance | **Accepted at current scale** |
| R4 | DNS rebinding against `safe-fetch` | Low | A hostile resolver could return a public address to the check and a private one to the connection, reaching cloud metadata | Low | **FIXED.** The connection is made to the address that was checked, with the hostname carried as Host and TLS servername. There is no second resolution to poison. See 4.11 | **Closed** |
| R5 | Dependency advisories | Medium | Depends on advisory | Low | `drizzle-orm` upgraded 0.36.4 to 0.45.2, clearing a HIGH advisory. `exceljs` to `uuid` remains and needs a breaking upgrade with a regression pass | **Open** |
| R6 | No alerting | Medium | An attack in progress would not be noticed, and DPDP Rule 7's 72-hour clock runs from **awareness**, which an organisation with no detection never reaches | Medium | Detection now exists (4.10). **Shipping the logs somewhere that alerts on `SECURITY:` does not.** Runbook 4.1 | **Open - REQUIRES EXTERNAL CONFIGURATION** |
| R7 | Audit entries can be lost on process death | Low | A gap in the trail | Low | Accepted deliberately: an audit write must never fail a customer's bill. The one exception is erasure, where the entry is awaited because the action cannot be undone | **Accepted** |
| R8 | No retention period set | Medium | Personal data kept indefinitely | High | Mechanism now implemented and inert by default: anonymisation preserving financial records, a scheduled job, a dry-run gate and a per-run cap. **No period is set, deliberately**, because the law supplies none for this business (8.2) | **Open - REQUIRES BUSINESS DECISION** |
| R9 | Third-party processors not contractually covered | Medium | Supabase, Railway, Meta and Anthropic all process personal data. s.8(2) requires a valid contract | High | Reviewed and documented factually in `docs/data-protection.md` section 5. No contract has been verified for any of the four | **Open - REQUIRES LEGAL REVIEW** |
| R10 | Single Super Owner account per franchise | Medium | Losing it locks the franchise out; there is no API path to mint another, and there must not be | Medium | **Break-glass procedure documented** (Runbook 5.1). Requires direct database access by design | **Mitigated - process documented** |
| R11 | `audit_log.ip` and request IPs have no retention policy | Low | IP addresses are personal data and are kept indefinitely, in the database and in Railway's logs | High | Needs the same retention decision as R8, extended to logs | **Open - REQUIRES BUSINESS DECISION** |
| R12 | Backups contain erased customers | Medium | A restore from before an erasure brings the person back, defeating it | Medium | Needs a backup expiry policy. None exists | **Open - REQUIRES BUSINESS DECISION** |

---

## 8. DPDP Act and Rules - technical considerations

**Superseded in detail by `docs/data-protection.md`**, which carries the verified
data-flow inventory, the fiduciary and processor analysis, and every source with
the date it was checked. This section is the summary.

Nothing here is a legal opinion and **no claim of compliance is made.**

### 8.1 The law is mostly not yet in force

The DPDP Act 2023 and the DPDP Rules 2025 commence in three phases. The
substantive obligations, meaning notice and consent, security safeguards,
retention and erasure, breach reporting, children's consent, Data Principal
rights and cross-border transfer, all fall in the final tranche, **which lands
around mid-May 2027.**

Sources disagree on whether the anchor date is 13 or 14 November 2025, and
therefore on the exact May 2027 date. Confirm against the gazette.

That is a deadline, not an exemption. It is under nine months away.

### 8.2 The law supplies no retention period for this business

Rule 8(1) and the Third Schedule set a fixed three-year period, but only for
e-commerce entities and social media intermediaries with 2 crore or more
registered Indian users, and online gaming intermediaries with 50 lakh or more.

**A salon franchise POS is none of these and is orders of magnitude below every
threshold.**

This is why `RETENTION_CUSTOMER_INACTIVE_MONTHS` ships unset. Adopting three
years by analogy would have been inventing a legal requirement and then erasing
real customer records on the strength of it.

### 8.3 Position on each requirement

| Requirement | Technical position | Assessment |
|---|---|---|
| Reasonable security safeguards | Five-layer access control, TLS, RLS deny-all, audit trail, rate limiting, detection, secrets never committed | **Substantially implemented.** Adequacy is a legal judgement, not ours |
| Access control and need-to-know | Four roles, deny-by-default, branch scoping, cost price withheld from receptionists | **Implemented** |
| Data minimisation | No card data, no CVV, **no date of birth**, no address, no photographs. Name, phone, gender and transaction history only | **Implemented and deliberate** |
| Purpose limitation | Billing, service history and salon-initiated messaging only | **Implemented in code.** Notice and consent: **requires legal review** |
| Consent and notice | No consent capture at customer creation and no privacy notice surface. Customers never see a Vylaura screen, so any notice has to be delivered by the salon | **Gap - REQUIRES BUSINESS DECISION and LEGAL REVIEW** |
| Right to access | `GET /customers/:id/export` returns profile, bills with line items, memberships and message history | **Implemented.** Staff-operated; identity verified off-system (Runbook 3) |
| Right to correction | `PATCH /customers/:id` | **Implemented** |
| Right to erasure | `POST /customers/:id/erase`. Severs identity, preserves every invoice, line item and commission | **Implemented.** This was the largest gap in the previous review |
| Consent withdrawal | `POST /customers/:id/marketing-consent`. Honoured unconditionally by the campaign audience, including against a hand-picked list | **Implemented** for marketing, which is the only consent-based processing here |
| Grievance redressal | Requires a named person and a published address. Not software | **Gap - REQUIRES BUSINESS DECISION** |
| Retention limitation | Mechanism implemented, inert by default, no period set | **REQUIRES BUSINESS DECISION - R8** |
| Breach notification | Detection now exists; alerting does not, so the 72-hour clock still could not reliably start | **Partial - R6.** The process **REQUIRES BUSINESS DECISION**; the report itself needs legal input |
| Children (s.9) | **The system stores no date of birth or age and cannot know a customer is a minor.** Building an age gate would mean collecting more personal data about children in order to protect them | **REQUIRES LEGAL REVIEW.** No technical control is possible or advisable. `docs/data-protection.md` section 3 |
| Processor obligations (s.8(2)) | Four processors; no contract verified for any | **REQUIRES LEGAL REVIEW - R9** |
| Logs free of unnecessary personal data | Authorization, cookie and password dropped by configuration; no credential value reaches a log, verified by inspection; audit `details` records the shape of an action, not the data it touched | **Implemented**, except IP addresses (R11) |
| Cross-border transfer | Anthropic and Meta are outside India. Supabase and Railway regions **not verified** | **REQUIRES LEGAL REVIEW** |

---

## 9. Security testing

`src/security.test.ts` (63 cases) plus the suites added in round two, alongside
`isolation.test.ts` (the tenant isolation suite) and the business-rule suites.

| Area | Covered |
|---|---|
| Tenant isolation | Every list endpoint returns zero rows from another branch (`isolation.test.ts`, 26 cases) |
| Branch boundary | Each role refused another branch; Super Owner refused a branch from a genuinely different franchise, created and torn down in the test |
| Branch-exclusive resources | Franchise-wide allowed, own branch allowed, other branch refused |
| SSRF | 14 blocked ranges asserted individually including cloud metadata and IPv4-mapped IPv6; 4 public addresses allowed; non-addresses refused |
| **DNS pinning** | The connection reaches the address it was given while the hostname cannot resolve, which proves pinning directly; a pinned connection still speaks TLS; a silent host times out; `safe-fetch` provably no longer calls `fetch` |
| Webhook | Missing, malformed, wrong-algorithm and forged signatures all refused; fails closed with no secret |
| Request bounds | Realistic basket accepted; 5,000-line basket refused; unbounded rule list refused; service line without a stylist still refused |
| Authorisation | Staff hold no invoice permission; staff cannot remove a discount; receptionist can; role permission sets pinned |
| **Identity binding** | The same identity is accepted; a different identity at the same email is refused; a refused mismatch does not quietly re-link; an unbound account still links on first use. Plus an assertion that the middleware still contains the check |
| Rate limiting | Refuses past the limit; counts users separately; headers correct |
| **Detection** | Silent below threshold; alerts on crossing; alerts once per window under a 20x burst; sources counted separately; signals do not bleed; an authenticated alert names the account not the IP; **no token, cookie, header or customer datum reaches an alert**; a broken request does not throw; and an end-to-end check that it is actually mounted in `app.ts` |
| **Backup integrity** | The backup list names every table in the live schema; the insert order satisfies every foreign key in `pg_constraint`; a backup round-trips through gzip with every count intact |
| **Restore guard** | Refuses the pooler URL, the direct URL, the same host and database on another port, another user on the same database, a database not named as disposable, an unparseable URL, and an unparseable production URL. Type coercion round-trips numerics, enums, jsonb and the one `int4[]` column |
| **Erasure** | The invoice and its lines are byte-for-byte identical before and after; the person is gone from the row; the replacement phone is not dialable; erasure cannot cross a franchise; the audit entry carries neither the erased name nor the erased phone; **the new-against-returning revenue split still reconciles afterwards** |
| **Retention gating** | With no period set nothing is examined even with enforcement on; with a period but enforcement off it reports and changes nothing; and the shipped configuration is asserted inert against the real environment |
| **Data principal rights** | An export returns bills, line items, memberships and messages rather than just the profile; it cannot read another franchise; withdrawing consent stops a campaign; **the opt-out beats a hand-picked audience**; consent can be restored; consent cannot be changed across a franchise |
| Privacy | Phone masking keeps correlation and drops contactability |
| **Platform boundary** | Provisioning produces a salon whose owner can actually sign in; no menu or staff is invented for them; one email cannot own two salons; a suspended franchise reaches `authenticate` as suspended; the last administrator cannot be deactivated; the bootstrap admin comes from a migration rather than an API; and **the platform route file is asserted to contain no reference to customers, invoices or revenue** |
| **Menu import** | Prices read exactly however typed (`Rs 250`, `₹ 300`, `2,499`, `499/-`); an unreadable price is left **blank and flagged, never guessed**, and blocks the commit; duplicates flagged; a non-spreadsheet refused |
| **Membership percentage** | Takes its cut; does **not** stack with a rule discount; ignores the one-time bill discount; allowances apply first; products untouched; zero leaves the allowance model unchanged |
| **Branch archive** | The branch and its people go down together; restore brings back only the rows it took, never somebody revoked beforehand; an archived branch that traded still reconciles in Branch Comparison; the last active branch cannot be archived; no delete route exists |
| **Token encryption** | A refresh token round-trips; the same secret encrypts differently each time; a tampered value does not decrypt; a forged or re-pointed OAuth `state` is refused |
| Wiring | Unauthenticated request refused; unverifiable token refused; route enumeration impossible; security headers present; unsigned webhook refused; rate limiter mounted; security monitor mounted |

Full suite: **372 tests, 372 passing.** Up from 234 at the end of round one.

Several of these were **mutation-tested**: the control was deliberately broken
and the suite confirmed to fail, then restored. That was done for the restore
guard, the array coercion, the marketing opt-out filter, the security monitor's
mounting, and the `first_visit_at` regression.

### Not tested

- Penetration testing by a third party.
- Load testing under a DoS.
- **A live restore** (R2). The tooling exists and its guards are tested; no
  scratch database was available to run it against.
- The JWT verification itself, which would need a real Supabase-signed token.
  The tests cover the decision that follows verification, which is where M6 was.
- Anything about Supabase's, Railway's, Meta's or Anthropic's own controls.

---

## 10. Operational recommendations

In priority order. **Items 1 to 4 are outside this codebase and need someone to
act; no amount of further engineering substitutes for them.**

1. **Enforce 2-Step Verification** on every Google account with Vylaura access,
   above all the one owning the Supabase project. Vylaura has no password system
   and no MFA of its own by design, so account strength is exactly Google account
   strength (R1, Runbook 5.5).
2. **Ship logs somewhere that alerts on `SECURITY:`.** Detection now exists and
   notifies nobody. This is also what makes DPDP Rule 7's 72-hour clock startable
   at all (R6, Runbook 4.1).
3. **Run a restore rehearsal.** Provision a scratch database and run
   `npm run db:verify-restore`. The last time this was attempted it found two
   faults that had been shipping silently (R2, Runbook 1).
4. **Decide a retention period** with a CA and a lawyer, then arm it in two
   steps: dry run first, read the number, then enforce (R8, Runbook 2.4).
5. **Get processor contracts reviewed** for Supabase, Railway, Meta and
   Anthropic before the May 2027 tranche commences (R9).
6. **Name a grievance contact** and decide where it is published, given that
   customers never see a Vylaura screen (8.3, Runbook 3.6).
7. **Set `WHATSAPP_APP_SECRET`** before WhatsApp goes live. The webhook fails
   closed without it.
8. **Decide a backup expiry policy.** Backups currently contain erased customers
   indefinitely, which partly defeats erasure (R12).
9. **Schedule the `exceljs` upgrade** with a regression pass (R5).

---

## 11. Change log

| Date | Change |
|---|---|
| 2026-09-03 | Initial security review. 5 HIGH and 5 MEDIUM findings; 9 fixed, 1 partly fixed. Added branch-scope middleware, `safe-fetch`, rate limiting, webhook signature verification, `audit_log` (migration 0015), nightly backup scheduling, branch-scoped write predicates, request bounds, phone masking in logs, and a 33-case security suite. |
| 2026-09-03 | Round two. **Findings:** H5, the backup was not restorable and three tables were missing from it; M6, the identity binding was never enforced after first sign-in; M7, DNS rebinding, previously accepted as R4. All three fixed and guarded by tests. **Added:** restore verification tooling with production guards, `db:backup`, detection (`security-monitor.ts`), customer anonymisation preserving financial records (migrations 0016 and 0017), an inert-by-default retention job, data principal rights routes including a marketing opt-out (migration 0018), and address-pinned outbound requests. **Documented:** `docs/runbooks.md` (five runbooks) and `docs/data-protection.md` (verified data flows, the fiduciary and processor position, and current-law findings). **Reassessed** against OWASP Top 10:2025 and ASVS 5.0.0, both of which superseded the versions previously cited. Suite grew from 234 to 299 tests. |
| 2026-09-04 | Round three, feature work with security consequences. **Added:** a platform administration surface in a separate router and a separate table (`platform_admin`), which provisions and counts but is asserted never to read a salon's data; franchise suspension enforced inside `authenticate`; per-salon Google OAuth with AES-256-GCM encrypted per-branch refresh tokens and a signed, expiring OAuth `state`; branch archive that takes its people with it and restores only those it took; WhatsApp opt-in records and automatic inbound STOP handling; menu import with a human confirmation gate; salon logo upload with magic-byte checking. **Changed:** membership plans may now carry a flat percentage as an opt-in alternative to allowances, documented in `CLAUDE.md` as a locked rule. **Fixed:** a flaky test caused by an unordered `limit(1)` picking another suite's fixture mid-run. Suite grew from 299 to 372 tests. **Also fixed:** the Team and access screen offered a Revoke button on your own row, which the server has always refused (`assertNotSelf`) and which the screen never surfaced the refusal for, so the click looked like a broken app; and a Vylaura administrator signing in with no salon account landed on the access-denied screen, which now returns `PLATFORM_ONLY` and routes them to `/platform` instead - covering all three refusal reasons, since an administrator who gave up a test salon account leaves a deactivated row rather than no row. **Also fixed:** `/api/v1/platform` was mounted after `/api/v1`, so Express matched the tenant router first and the entire platform area was unreachable by anyone without a salon account, which is every platform administrator. It appeared to work only while the one administrator also held an active `app_user` row. Now mounted first, with a test asserting the resolved routing rather than the source text. **Added:** a person's Google email is now editable, which moves access between Google accounts; the stored Supabase identity is cleared with it, and uniqueness moved from a franchise-scoped check to a platform-wide one to match the global unique index, with the conflict message naming the holder only inside the caller's own franchise. **Added:** the platform salon list is now searched, filtered and paged on the server, so an administrator managing hundreds of salons never receives more than 25 rows at a time and no salon list is assembled in the browser. Search reaches branch codes and owner emails, which stays inside the counts-not-contents rule because both are records Vylaura created when provisioning. **Fixed:** a flaky test of my own making, comparing two platform-wide counts across separate round trips while parallel suites created and deleted franchises; replaced rather than retried. **Added:** a menu can be imported during onboarding from the platform surface, past the same confirmation gate and through the same commit as the owner's own import. It writes configuration, never reads a salon's records, refuses a suspended salon, and is audited against that salon naming the administrator who did it. `commitMenuDraft` now takes an explicit franchise id rather than a tenant context, so neither caller has to fabricate one. **Also added:** the platform shell had no way to sign out and no screen for `/platform/admins`, so the accounts that can open salons and lift suspensions were listed only in the database and a session could only be ended by clearing browser storage. Both now exist, with the server's two refusals (no self-removal, never the last active administrator) reflected as disabled controls rather than clicks that can only fail. The pasted-menu path is now available on the platform surface too, behind the same confirmation gate. |
