# Vylaura production deployment

Companion to `docs/runbooks.md`, which covers operating the system once it is
up. This document covers getting it up, once.

**Decisions this document assumes** (agreed 2026-09-04):

| | |
|---|---|
| Domain | `vylaura.com`, already bought |
| Frontend | Vercel, at `https://www.vylaura.com` |
| Backend API | Railway, single instance, at `https://api.vylaura.com` |
| Database / auth | A **new, empty** Supabase project, separate from development |
| Platform administrators | `gantiramapranav@gmail.com`, `sanjanarana1816@gmail.com` |
| Production data | Starts empty. Services re-imported, staff re-invited, zero customers, zero invoices. |

Work through the steps in order. Several depend on a value produced by an
earlier one, and the two most common ways to lose a day here are setting
`CORS_ORIGIN` before the frontend has a URL, and building the frontend before
its environment variables exist.

---

## 0. What was fixed to make this deployable

Recorded here because it changes how the backend is built, and anyone reading
`package.json` later will want to know why.

**The compiled backend did not run.** Both applications type-checked, linted
and tested cleanly, and the backend had only ever been started with `tsx`,
which resolves TypeScript-style imports. The output of `npm run build` had
never been executed. Two faults were hiding behind that:

1. `tsconfig.json` includes `drizzle.config.ts` alongside `src/`, which widened
   TypeScript's inferred `rootDir` to the package directory. Everything was
   emitted to `dist/src/`, so `npm start` — `node dist/server.js` — pointed at a
   file that did not exist.
2. The package is `"type": "module"` and Node's ESM loader requires a file
   extension on every relative import. All 527 relative specifiers in `src/` and
   `scripts/` were extensionless, so the first `import './app'` failed with
   `ERR_MODULE_NOT_FOUND`.

Both are fixed. Relative imports now carry `.js` — which is what the emitted
JavaScript is called, and both `moduleResolution: "Bundler"` and `tsx` accept
it, so development is unchanged. `tsconfig.build.json` pins `rootDir` to `src`
and excludes tests from the shipped output; `npm run build` uses that config.

Verified after the change: `npm run typecheck` clean, `npm run lint` clean,
**372/372 tests pass**, and a production-only install (`npm ci --omit=dev`,
`NODE_ENV=production`) boots and answers `/api/v1/health` with `200`.

---

## 1. Version control

**Two separate GitHub repositories already exist and both working copies are
already wired to them.** Keep it that way: the backend repository carries real
commit history, and Railway and Vercel each point cleanly at one repository
with no Root Directory gymnastics.

| Application | Remote |
|---|---|
| `Vylaura-backend/Vylaura-backend` | `https://github.com/Sanjana1816/Vylaura-backend.git` |
| `Vylaura-frontend/Vylaura-frontend` | `https://github.com/Sanjana1816/Vylaura-frontend.git` |

There is **no repository at `D:/Vylaura`**, and there should not be. Running
`git init` there would swallow both existing repositories as embedded repos,
and clones would come out empty. If it has been run by mistake, `rm -rf .git`
at that level is the whole fix.

**Both repositories should be private.** `.env.example` carries a real Supabase
project reference, and the codebase documents its security model in detail.

### Before every push, confirm no secret is staged

The `.gitignore` in each application already excludes `.env`, `.env.local`,
`node_modules`, `dist` and `.next`. Check rather than assume:

```bash
git status --porcelain | grep -iE "\.env|node_modules|/dist|\.next"
```

The only acceptable match is `.env.example`. Anything else — stop, and unstage
it before pushing. A secret committed to git history is there permanently, and
rewriting history after a push is far harder than not pushing it.

---

## 2. The production Supabase project

The project is created and empty. Two things to settle before putting real data
in it.

### 2.1 Free tier will pause it — this needs the Pro plan

Supabase has already emailed about pausing the project for inactivity. **Free
tier projects pause after 7 days without activity and, more importantly, get no
daily backups and no point-in-time recovery.**

This system is about to hold a real salon's customer records and money figures.
The nightly job in `src/jobs/backup.ts` writes a logical data dump to storage,
but its own header is explicit that it is a stopgap: it can lose everything
since the last nightly run, and it does not cover the schema.

**Upgrade this project to Pro (~$25/month) before the first real invoice is
raised.** That buys daily backups and point-in-time recovery, and stops the
pausing. It is the cheapest risk reduction available here.

### 2.2 Configure it

In the Supabase dashboard for the production project:

1. **Region** — confirm it is Mumbai / `ap-south-1`. This cannot be changed
   later without recreating the project, so check now rather than after the
   migrations have run.
2. **Authentication → Providers → Google** — enable it. This application has no
   passwords and no sign-up page by design. Access is invite-only and a row in
   `app_user` *is* the invitation; a valid Google login with no row gets 403.
3. **Authentication → URL Configuration**
   - Site URL: `https://www.vylaura.com`
   - Redirect URLs: `https://www.vylaura.com/auth/callback`
4. **Storage → create two buckets**, named exactly:
   - `backups` — **private**. The nightly backup writes here.
   - `branding` — **public**. Salon logo uploads.
5. **Settings → API** — copy out, for later steps:
   - Project URL
   - `anon` public key → frontend
   - `service_role` secret key → **backend only**

> **`service_role` bypasses every database protection.** It holds `BYPASSRLS`,
> so row level security never fires for it. It must never appear in a
> `NEXT_PUBLIC_*` variable, in the Vercel project's environment, or in any
> browser bundle. The frontend deliberately has no code path that can read it,
> and it must stay that way.

6. **The green `Connect` button at the top of the dashboard** — copy both pooler
   strings. (Supabase moved these out of Settings; there is no longer a
   Database entry in the settings sidebar.) Ignore "Direct connection", which
   is the IPv6-only host. You need both of these, and they are not
   interchangeable:

   | Variable | Port | Used by |
   |---|---|---|
   | `DATABASE_URL` | **6543** transaction pooler | the API at runtime |
   | `DIRECT_URL` | **5432** session pooler | migrations and pg-boss |

   The transaction pooler hands the connection back after every statement,
   which breaks both migrations and pg-boss's advisory locks. Swapping these
   produces intermittent, confusing failures rather than a clean error. Use the
   `...pooler.supabase.com` host for both — never `db.<ref>.supabase.co`, which
   is IPv6-only.

---

## 3. Run the migrations

From your machine, against production. Do this before deploying anything, so
the API starts against a schema that already exists.

Create a temporary `.env.production` in `Vylaura-backend/Vylaura-backend/`
holding the production `DATABASE_URL`, `DIRECT_URL`, `SUPABASE_URL`,
`SUPABASE_JWKS_URL` and `SUPABASE_SERVICE_ROLE_KEY`, then:

```bash
cd Vylaura-backend/Vylaura-backend
cp .env .env.development.backup
cp .env.production .env
npm run db:migrate
npm run db:verify
```

`db:verify` must report **25 tables with RLS enabled on all 25**. If it reports
fewer, stop — do not proceed to onboarding or deployment.

Then put your development environment back:

```bash
cp .env.development.backup .env
```

**Never edit a migration file that has already been applied.** Drizzle tracks
them by the timestamp in `drizzle/meta/_journal.json` and will not re-run a file
it has seen, so an edit appears to work locally and silently does nothing in
production. Add a new migration instead — which is exactly what `0027` is.

### The platform administrators

Migration `0025` inserts `gantiramapranav@gmail.com`. A new migration,
`0027_second_platform_admin.sql`, adds `sanjanarana1816@gmail.com`.

Two rather than one, because the platform administrator is the only account
that can provision a franchise and there is deliberately no API that can create
one — so a single administrator is a single point of lockout.

Both rows have a null `supabase_uid`, which binds to the Google identity on
first sign-in and is verified on every sign-in after that, so a different Google
account cannot later claim either address.

**Check the display name on the new row** (`'Sanjana Rana'`) is spelled the way
she wants before running the migration — it is shown in the platform admin UI.
It is editable afterwards, but this is the easy moment.

---

## 4. Deploy the backend to Railway

New project → Deploy from GitHub repo → select the repository.

**Leave Root Directory blank.** Each application is its own git repository, so
`Dockerfile`, `railway.json` and `package.json` sit at the top of the repo.
Setting a root directory here would point Railway at a path that does not exist.

Railway finds `railway.json` and `Dockerfile` at the root and uses them. The
Dockerfile is a two-stage build: `npm ci` and `tsc` in the first stage,
`npm ci --omit=dev` plus the compiled `dist/` in the second, running as the
unprivileged `node` user. The health check is already configured at
`/api/v1/health`.

### Environment variables

**Settings → Variables.** The process validates its entire environment at boot
with Zod and exits immediately with a readable message if anything is missing or
malformed. That is deliberate. If the container will not start, read the first
lines of the deploy log; the answer will be there.

```
NODE_ENV=production
CORS_ORIGIN=https://www.vylaura.com
DATABASE_URL=<transaction pooler, port 6543>
DIRECT_URL=<session pooler, port 5432>
SUPABASE_URL=https://<prod-ref>.supabase.co
SUPABASE_JWKS_URL=https://<prod-ref>.supabase.co/auth/v1/.well-known/jwks.json
SUPABASE_SERVICE_ROLE_KEY=<service_role secret>
```

Set `PORT=8080` as well, and give Railway the **same** number when it asks
"the port your app is listening on" while generating a domain.

Railway does not reliably inject `PORT` here - it prompts for the value
instead - and a mismatch between the port the app binds and the port the
domain targets gives you a 502 while the container looks perfectly healthy.
Setting it explicitly is deterministic either way, because a service variable
you define wins over anything the platform would supply. The app's own default
is 4000, so leaving this unset and telling Railway 8080 is exactly the
mismatch to avoid.

`SUPABASE_SERVICE_ROLE_KEY` is optional in the Zod schema but required in
practice: without it the nightly backup cannot upload and logo uploads fail.

Also set now, so the feature is ready the day a salon wants it:

```
TOKEN_ENCRYPTION_KEY=<64 hex characters>
```

Generate it once and keep it somewhere safe:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

It encrypts each salon's Google refresh token at rest. **Rotating it later makes
every stored token unreadable** and every salon has to reconnect.

Leave the WhatsApp, Google Business, Anthropic, Sentry and `RETENTION_*`
variables unset for now — see §8. Ignore `REDIS_URL`; nothing uses it.

### Scale

**One instance.** The pg-boss scheduler starts in every process. Its locking
makes duplicate execution unlikely, but this has never been tested with more
than one instance, and duplicate execution here means duplicate WhatsApp sends
and duplicate monthly reports. Treat multi-instance as separate work.

### Domain

**Settings → Networking → Custom Domain:** `api.vylaura.com`. Railway gives you
a `CNAME` target; add it at your DNS provider. TLS is issued automatically.

---

## 5. Deploy the frontend to Vercel

New project → import the same GitHub repository.

**Leave Root Directory blank** - same reason as the backend: the frontend is its
own repository and `package.json` is at its root. The framework preset detects
as Next.js; leave the build and output settings alone.

### Environment variables — set these BEFORE the first build

```
NEXT_PUBLIC_SUPABASE_URL=https://<prod-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon public key>
NEXT_PUBLIC_API_BASE_URL=https://api.vylaura.com/api/v1
```

Three, exactly. `NEXT_PUBLIC_*` values are **inlined into the browser bundle at
build time by static substitution**, not read at runtime. Changing one requires
a rebuild, not a restart.

Note the `/api/v1` suffix on `NEXT_PUBLIC_API_BASE_URL`. Without it every
request 404s.

### Domain

**Settings → Domains:** add `www.vylaura.com` and `vylaura.com`, with the apex
redirecting to `www`. Vercel offers that redirect when you add both — take it.

The canonical host must be **one** host, because `CORS_ORIGIN` on the backend is
a single origin, not a list. If someone reaches the app at the apex and it does
not redirect, every API call fails CORS.

---

## 6. Close the loop

The values that could only be filled in once both sides had URLs:

- [ ] Railway `CORS_ORIGIN` = `https://www.vylaura.com`, exactly. No trailing
      slash, right scheme, right subdomain.
- [ ] Vercel `NEXT_PUBLIC_API_BASE_URL` = `https://api.vylaura.com/api/v1`, and
      **redeploy the frontend** so the new value is inlined.
- [ ] Supabase → Authentication → URL Configuration → Redirect URLs contains
      `https://www.vylaura.com/auth/callback`.
- [ ] Google Cloud → the **login** OAuth client → Authorised redirect URIs
      contains the Supabase callback,
      `https://<prod-ref>.supabase.co/auth/v1/callback`.

---

## 7. Verify, in this order

1. `curl https://api.vylaura.com/api/v1/health` → `{"data":{"status":"ok"}}`
2. Open `https://www.vylaura.com` — the login page renders, no console errors.
3. Sign in as `gantiramapranav@gmail.com` → `/platform` loads. This one step
   proves Google auth, JWKS verification, CORS and the platform admin row.
4. Sign in as `sanjanarana1816@gmail.com` → `/platform` loads too.
5. Provision the salon from `/platform` — see §9.
6. Sign in as the Super Owner, **raise a test bill, then void it.** Do not try
   to delete it; nothing in this system is ever hard-deleted.
7. Upload a branch logo — proves the `branding` bucket and the service role key.
8. **The morning after go-live**, check the `backups` bucket holds a file from
   03:00 IST. If it does not, the service role key or the bucket name is wrong,
   and you have no backup.

---

## 8. Optional integrations

Every one of these is inert until configured, and the product runs normally
without them. Add them deliberately, one at a time, redeploying between each.

| Feature | Variables | Behaviour until then |
|---|---|---|
| Google Business reviews | `GOOGLE_BUSINESS_CLIENT_ID`, `GOOGLE_BUSINESS_CLIENT_SECRET`, `GOOGLE_BUSINESS_REDIRECT_URI` | Salons cannot connect their profile |
| WhatsApp | `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET` | Sends become logged no-ops |
| "Paste your menu" | `ANTHROPIC_API_KEY` | Switched off; spreadsheet import still works |
| Error reporting | `SENTRY_DSN` | No error reporting |

`GOOGLE_BUSINESS_REDIRECT_URI` is
`https://www.vylaura.com/settings/google/callback` — the **frontend** page, not
the API. A browser redirect carries no Authorization header, so the page
receives the code and hands it to the backend on a normal authenticated request.
Register that exact string on the OAuth client. Use the second Google Cloud
project (`vylaura-business-profile`), never the one handling staff login: adding
the sensitive `business.manage` scope to the login project would put staff
sign-in into verification limbo.

**Publish the Google OAuth consent screen** for the login project. While it sits
in "Testing", Google expires refresh tokens after 7 days and staff get logged
out weekly.

**When registering the WhatsApp webhook, subscribe it to the `messages` field**,
not only to statuses. Without `messages`, a customer replying STOP is silently
discarded — the pattern that gets a number restricted. The webhook fails closed
without `WHATSAPP_APP_SECRET`, which is correct: without it the endpoint would
be an unauthenticated write.

**Leave `RETENTION_*` unset.** The retention job then runs, finds no period,
logs that retention is off and changes nothing. That is the correct state until
the client and their accountant have chosen a period. Erasure is irreversible.
`docs/runbooks.md` Runbook 2 describes arming it safely, in two stages, with a
per-run cap.

---

## 9. Getting the real data in

Production starts empty. That is deliberate: the client's first real bill should
be invoice number 1.

**Do not delete the test rows out of the development database and promote it.**
The tables are interlinked by foreign keys and soft deletes, invoice numbers are
sequential per branch, and the customer counters (`total_visits`, `total_spent`,
`first_visit_at`, `last_visit_at`) are maintained incrementally. Deleting
invoices by hand leaves those counters wrong in a way that only surfaces later,
in reports — the new-versus-returning revenue split reads `first_visit_at`
directly.

Instead:

1. **Open the salon through `/platform`.** One transaction creates the
   franchise, its first branch, its first Super Owner and the three standard
   membership tiers, correctly.

   > **Branch codes are permanent.** The code becomes the invoice-number prefix
   > (`MUM01-000123`) and every bill that branch ever raises carries it. It is
   > deliberately not editable afterwards. Confirm the real codes with the
   > client *before* clicking create.

2. **Re-import the 130 services.** Export them from the development database
   into the spreadsheet template's five columns — `Category, Service, Price,
   For, From` — and upload through the menu import screen; or paste the price
   list into the paste box. Both land in a review table where every price is
   editable, and nothing is written until a person confirms. This menu is real
   and took work; check it lands complete.

3. **Re-invite the real staff and users** through Settings. Each is one row and
   takes seconds. This is also the moment to drop the test accounts, by simply
   not recreating them. Of the 7 development logins and 6 staff rows, only the
   real people should come across.

4. **Customers and invoices: none.** There is no customer import feature, and
   this is not the week to write one. Ask the client whether they genuinely need
   historical customers on day one — usually they do not, and customers get
   created naturally at the counter.

---

## 10. Still outstanding at go-live

Not blockers for deployment, but the client should be told rather than discover
them.

1. **The legal documents are drafted but unpublished.** Privacy Policy v2.1,
   Terms of Service v2.1, DPA v1.1 and the API Setup Guide v2.1 still contain
   placeholders: `[DATE]`, CIN, registered address, Grievance Officer name and
   contact, and the payment gateway name. **They need a lawyer's review and
   those blanks filled before the app is public.** Do not describe the product
   as certified, audited or compliant anywhere.
2. **The Google OAuth consent screen is unpublished** — weekly logouts until it
   is. See §8.
3. **Supabase is on the free tier** — no daily backups, no PITR, and it will
   pause. See §2.1.
4. **The frontend has no test runner.** Backend changes are well covered by 372
   tests; frontend changes are not. Verify UI changes by hand.
5. **Single backend instance**, and multi-instance is untested. See §4.

## Things that will bite whoever operates this

- **Nothing is ever hard-deleted.** Invoices are voided, branches archived,
  users revoked. The instinct to "just delete the bad row" is wrong here and
  will break reports.
- **Money is stored and passed as strings**, never JavaScript numbers. Do not
  "fix" this in deployment glue.
- **Tenant isolation is enforced in the repository layer, not by the database.**
  `service_role` has `BYPASSRLS`, so RLS never fires for the backend; RLS on all
  25 tables protects the public anon key only. The backend's own code is the
  security boundary. Be careful with anything touching `src/db/client.ts`.
- **`/api/v1/platform` must stay mounted before `/api/v1`.** Express matches
  mounts in order and `/api/v1` is a prefix. Mounted second, the whole platform
  area becomes unreachable. There is a test for this.
- **The platform admin surface counts salons but never reads their data.** A
  test asserts the route file contains no reference to customers, invoices or
  revenue, so that the Data Processing Addendum stays truthful. Do not add a
  "support view" that browses customer lists.
- **Read `docs/runbooks.md` before the first incident**, not during it.
