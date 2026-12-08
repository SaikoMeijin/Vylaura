# Vylaura operational runbooks

Procedures that are run rarely, under pressure, by someone who has not read the
code that morning. Each one is written to be followed literally.

Status of this document: the procedures below have been written and their
tooling type-checks and unit-tests, but **Runbook 1 has not yet been executed
end to end against a real scratch database.** See "What has and has not been
proven" at the end of Runbook 1. Do not treat the restore path as verified until
someone has run it and recorded the result.

---

## Runbook 1: Backup and restore

### 1.1 What exists

| Piece | Where | What it does |
| --- | --- | --- |
| Nightly backup job | `src/jobs/backup.ts`, `runNightlyBackup()` | Reads every application table, gzips one JSON file, uploads it to the private Supabase Storage bucket `backups` as `salon-YYYY-MM-DD.json.gz`. Throws if the upload fails, so the queue retries and the failure is visible. |
| Manual off-site pull | `npm run db:backup -- --out ./backup.json.gz` | The same file, written to disk. Read-only, safe against production. |
| Restore rehearsal | `npm run db:verify-restore -- --file ./backup.json.gz` | Restores a backup into a **scratch** database and checks it. Refuses to touch production. |
| Coverage guard | `src/jobs/backup.test.ts` | Fails the test suite if a table exists in the database but is missing from the backup, or if the insert order would violate a foreign key. |
| Guard unit tests | `src/jobs/restore-verify.test.ts` | 19 cases over the production guard and the type coercion. |

### 1.2 What the backup does and does not cover

It is a **data** backup. The schema is not in it.

A full restore is therefore two halves, and both are needed:

1. **Schema** from `drizzle/`, applied with `npm run db:migrate`. This is in
   version control. It carries more than tables: the `next_invoice_number()`
   function, the CHECK constraints, and the deny-all RLS policies all live in
   migration files, and a restore that skipped them would produce a database
   that looks correct and cannot issue an invoice.
2. **Data** from the backup file.

It does **not** cover:

- Supabase Auth users. Identity lives in Supabase, not in this database.
  `app_user` holds the authorisation row keyed by email; the Google identity
  behind it is Supabase's.
- Supabase Storage objects other than the backups themselves.
- Environment variables and secrets.
- The `drizzle.__drizzle_migrations` bookkeeping table, which
  `npm run db:migrate` rebuilds.

### 1.3 Known limitation

The nightly job is a stopgap. The most that can be lost is everything since the
last nightly run. Supabase Pro adds daily backups plus point-in-time recovery,
which can rewind to the minute before a bad migration. This cannot. Moving to a
plan with PITR is a business decision, not a code change.

### 1.4 Prerequisites for a rehearsal

You need a throwaway Postgres database. **This is the one thing that must be
configured before the rehearsal can run, and it is not configured today.**

Either a container:

```bash
docker run -d --name vylaura-restore -e POSTGRES_PASSWORD=CHOOSE_ONE -p 5433:5432 postgres:16
docker exec vylaura-restore createdb -U postgres vylaura_restore_test
```

or a database on any Postgres 16+ instance that is not the production server.

Then set, in your shell and **not** in `.env`:

```bash
export RESTORE_DATABASE_URL="postgresql://postgres:CHOOSE_ONE@localhost:5433/vylaura_restore_test"
```

Choose your own password. Do not reuse a production credential anywhere in this
procedure.

The database name must contain one of `scratch`, `restore`, `test`, `tmp`,
`temp`, `verify`, `staging`. This is deliberate: the rehearsal deletes every row
before importing, so it demands a name that announces the database is
disposable. There is no override flag, because the moment someone wants one is
the moment they should stop.

### 1.5 The rehearsal

```bash
# 1. Take a backup. Read-only; safe to run against production.
npm run db:backup -- --out ./backup.json.gz

# 2. Build the schema in the scratch database.
DATABASE_URL="$RESTORE_DATABASE_URL" DIRECT_URL="$RESTORE_DATABASE_URL" npm run db:migrate

# 3. Restore into it and check.
npm run db:verify-restore -- --file ./backup.json.gz
```

Step 3 verifies, in order:

1. The schema is present, `next_invoice_number()` exists, and all four CHECK
   constraints replayed.
2. Every table imports in foreign-key order inside one transaction. Postgres
   validates every foreign key on the way in, so a successful import is itself
   proof that the order in `TABLES_IN_FK_ORDER` is sound.
3. Per-table row counts match the counts recorded in the backup file.
4. No invoice line is missing its bill; no membership redemption is missing its
   membership.
5. Every completed bill still adds up: line totals sum to `total_amount` to the
   paise. A restore that silently dropped or duplicated lines fails here even
   when every foreign key is intact.
6. No invoice sits under a branch belonging to a different franchise.

Exit code 0 means every check passed. Any failure prints the check that failed
and exits 1.

### 1.6 Restoring for real

Only after the rehearsal above has passed.

1. **Stop the application** so nothing writes during the restore.
2. Provision a fresh database, or confirm the existing one is the one you mean
   to overwrite.
3. Apply the schema: `npm run db:migrate`.
4. Import the data. The rehearsal script refuses production by design, so the
   real import is a deliberate, manual act. Adapt the import block of
   `scripts/verify-restore.ts`, or restore via Supabase's own tooling if the
   plan provides it.
5. Re-run `npm run db:verify` against the restored database.
6. Confirm the invoice-number sequence. `next_invoice_number()` derives the next
   number from existing rows per branch, so a correct data restore restores the
   counter with it. Check one branch's latest invoice number before reopening.
7. Restart the application and issue one test bill in a non-customer-facing
   branch.

### 1.7 Handling the backup file

The file contains every customer name, phone number, membership and bill in the
system. It is the most sensitive artefact the project produces.

- Encrypted disk only.
- Never a shared drive, never email, never a git repository, never a chat
  attachment.
- Delete local copies when the rehearsal is done.

### 1.8 Schedule

- **Quarterly**, and after any migration that adds a table.
- `src/jobs/backup.test.ts` catches a newly added table that is missing from the
  backup list on every test run, so the quarterly rehearsal is for the faults
  nobody has thought of, not for that one.

### 1.9 What has and has not been proven

Honest status, so nobody reads more assurance into this than exists.

**Proven:**

- The backup list matches the live schema exactly, table for table. Tested.
- The insert order satisfies every foreign key in the database, checked against
  `pg_constraint` rather than against anyone's memory. Tested.
- A backup survives a gzip round trip with every table and count intact. Tested.
- The production guard refuses the pooler URL, the direct URL, the same host and
  database on a different port, a different user on the same database, a
  database not named as disposable, an unparseable URL, and an unparseable
  production URL. 19 unit tests.
- Values that have been through JSON coerce back to the right Postgres types,
  including the distinction between an `int4[]` column and a `jsonb` column
  holding a JSON array.

**Not proven:**

- **A live restore has never been executed.** No scratch database was available
  in the environment where this was written: Docker was installed but not
  running, and the local Postgres 17 service required a password that was not
  available and was not guessed. The import path is therefore reviewed and
  type-checked but not exercised.
- Restore time and file size at production data volumes are unmeasured.
- Recovery point and recovery time objectives have not been set. That is a
  business decision, not a code change.

Two real faults were found and fixed while building this, both of which had been
shipping silently:

- `membership_redemption`, `whatsapp_campaign` and `audit_log` were absent from
  the backup entirely, so 21 of 24 tables were being saved. The redemption
  ledger was the serious one: restoring without it would have handed every
  member their spent benefits back and broken the reversal a void depends on.
- `membership` was listed before `invoice` even though `membership.invoice_id`
  references it, so a restore would have failed on the first membership ever
  sold on a bill, which is the normal path. The file was not restorable, and
  nothing said so.

Neither was visible from the backup side. The job ran, the file was written, the
log line said it worked.

---

## Runbook 2: Data retention and erasure

### 2.1 The state today

**Retention is switched off.** The job is wired and runs nightly at 04:00 salon
time, but `RETENTION_CUSTOMER_INACTIVE_MONTHS` is unset, so it wakes up, logs
that retention is not configured, and changes nothing.

That is deliberate, and `src/jobs/retention.test.ts` asserts it: a test reads the
real environment and fails if the period has been set, so arming erasure cannot
happen quietly.

### 2.2 Why there is no default period

There is no number this codebase could ship that would be defensible. The right
period depends on:

- how long the business must retain books of account, which is a question for a
  CA and has nothing to do with data protection;
- what customers were told when their phone numbers were taken;
- what the business actually needs the history for.

A guessed default would erase real customer records on a schedule nobody chose,
and erasure cannot be undone. **Setting this period is a business decision that
requires input this codebase cannot supply.** It is listed as such in the final
report rather than resolved here.

### 2.3 What erasure does

Not deletion. `invoice.customer_id` references the customer row, and the bills
have to survive, so the row stays and the person does not.

| Field | After erasure |
| --- | --- |
| `name` | `Erased customer` |
| `phone` | `ANON-<the row's own uuid>` |
| `total_visits`, `total_spent` | zeroed |
| `first_visit_at`, `last_visit_at` | **unchanged** - the new-against-returning revenue split buckets on `first_visit_at`, and nulling it made that report stop adding up |
| `is_active`, `category` | reset |
| `anonymised_at` | set |
| `deleted_at` | set, so the row leaves every operational list |
| `gender` | **unchanged**, see below |
| `whatsapp_message.phone` (every message to them) | `ANON-<the customer's uuid>`, in the same transaction |
| `whatsapp_message.body` | null. Status, template and Meta's message id stay |

Untouched: every invoice, every line item, every commission figure, and every
report built on them. `retention.test.ts` asserts the invoice and its lines are
byte-for-byte identical before and after, and that the message log no longer
holds the number or the text.

The replacement phone is deliberately not a valid number. A 10-digit placeholder
would be indistinguishable from a real one and could collide with a real
person's number in another franchise, so migration 0017 widened the CHECK
constraint to admit an `ANON-` form instead. Nothing can dial it or message it.

**One way.** No column holds the original values and no code path restores them.

**`gender` is a known gap.** The column is NOT NULL and its enum has only `male`
and `female`, so it cannot be blanked without a schema change. One bit survives,
on a row whose every other identifying field is gone and which appears in no
list. Widening the enum with an `undisclosed` member is a small migration and is
worth doing if that bit is judged to matter.

### 2.4 Arming it

Three steps, in this order. Do not skip step 2.

```bash
# 1. Choose a period. This is the business decision above, not a technical one.
RETENTION_CUSTOMER_INACTIVE_MONTHS=<months>

# 2. Leave enforcement OFF and let one night pass. The job logs how many
#    customers it WOULD erase, per franchise, and changes nothing.
RETENTION_ENFORCE=false

# 3. Only once that number has been read and believed:
RETENTION_ENFORCE=true
```

`RETENTION_MAX_PER_RUN` (default 200) caps how many identities one run may
erase. It is a safety valve, not a legal period: a wrong month value takes out
200 records, which is small enough to spot in the audit log and stop, rather than
the whole customer base overnight.

The nightly backup runs at 03:00 and retention at 04:00. That order is
deliberate: the night's backup is taken **before** anything is erased, so a
retention run that turns out to have been misconfigured is recoverable from that
morning's file, provided Runbook 1 has been rehearsed.

### 2.5 Erasure on request

`eraseCustomer(ctx, customerId, reason)` in `src/jobs/retention.ts` erases one
customer immediately. It is **not** gated on `RETENTION_ENFORCE`, because it is a
deliberate act with a decision behind it rather than an automated sweep that
might be running on a wrong period. It is still confined to the caller's own
franchise.

The HTTP route is `POST /customers/:id/erase` (Owner or Super Owner, with a
required reason). There is no button for it in the dashboard yet.

### 2.6 Auditability

Every erasure writes an `audit_log` entry: which record, when, by what route
(`retention` or `request`), and under what period. The actor is recorded as
null with an email of `system:retention` when a job did it, rather than
attributing an automated erasure to whichever Super Owner happened to be on the
account.

The entry carries the customer **id** and not their details. An audit log that
copied the name and phone on the way past would quietly become the record that
defeats the erasure, and a test asserts it does not.

### 2.7 What is not covered

Honest scope. These are real gaps, not oversights being glossed:

- **Only the customer record.** `audit_log.ip` is personal data and has no
  retention policy. WhatsApp message history and review text are untouched.
- **No route for a data principal to request erasure themselves.** Today it
  requires someone with database or code access to call `eraseCustomer`.
- **Backups still contain the erased data** until they age out, and there is no
  backup expiry policy. A restore from before an erasure brings the person back.
  This needs a decision on how long backup files are kept.
- **No retention period has been set,** so nothing is being erased at all.

---

## Runbook 3: Answering a customer's request about their data

### 3.1 The boundary, stated plainly

**Vylaura provides the mechanisms. It does not and cannot verify who is
asking.**

Customers have no login here. The entire authentication model is invite-only
staff accounts against Google, and there is no customer-facing account system,
by deliberate design: building one would mean holding credentials for thousands
of people who currently give this business nothing but a phone number, which is
a far larger attack surface than the thing it would serve.

The consequence has to be stated rather than engineered around: **a human
verifies identity, off-system, before any of these operations is performed.**
Software cannot check this, and no amount of code in this repository changes it.

What that verification should consist of is a business decision. It is not
recorded here because inventing a standard would be worse than naming the gap.

### 3.2 Access: "what do you have about me?"

```
GET /api/v1/customers/:id/export
```

Owner or Super Owner. Returns the profile, every bill with its line items,
memberships, and WhatsApp message history, as JSON.

Audited as `customer.exported` with counts, not contents.

**Not covered by the export:** audit log entries naming this customer, and
Google review text they may have written under their own name on Google's
platform. Whether either belongs in an access response is a question for the
lawyer.

### 3.3 Correction: "that's wrong, fix it"

```
PATCH /api/v1/customers/:id     { "name": "...", "phone": "...", "gender": "..." }
```

Receptionist and above. This already existed and needed nothing new.

Corrections do **not** propagate to bills already issued. The name on an invoice
is a snapshot taken at billing time and stays as printed, which is the correct
behaviour for a financial record.

### 3.4 Erasure: "delete me"

```
POST /api/v1/customers/:id/erase     { "reason": "..." }
```

Owner or Super Owner. **Irreversible.** See Runbook 2, section 2.3 for exactly
what goes and what stays.

Before performing it, understand and if necessary explain that:

- Their bills are not deleted. They stop being linked to a named person, but the
  financial record remains, because books of account are retained under
  obligations that have nothing to do with data protection.
- Backups taken before the erasure still contain their data until those backups
  age out. There is no backup expiry policy today. This is a real gap.
- If they return as a customer afterwards, they are a new record with no
  history. The old one cannot be recovered and cannot be matched to them.

### 3.5 Consent withdrawal: "stop messaging me"

```
POST /api/v1/customers/:id/marketing-consent     { "optedOut": true }
```

Receptionist and above, deliberately: this gets said at the counter, and making
somebody find an owner to honour it is how it ends up not honoured.

Stops promotional campaigns, including when an operator hand-picks the audience.
Does **not** stop the bill message sent after a purchase, which is a receipt for
a transaction the customer just made rather than marketing.

**Open question for the business:** that bill message also carries a Google
review request. Whether a review request is marketing, and so whether it should
be covered by the opt-out, is a judgement call nobody has made yet.

### 3.6 Grievance redressal

**Not implemented, and not implementable here.**

Answering a grievance requires a named person, a published contact address, and
a commitment to respond, none of which are software. What this codebase can
offer once those exist is a place to publish them and a record of grievances
received; neither is worth building before the decision.

**This requires a business decision:** who is the contact for data questions,
what address is published, and where is it published, given that customers never
see a Vylaura screen at all.

### 3.7 What is deliberately absent

- **No customer self-service portal.** Explained in 3.1.
- **No automated identity verification.** Explained in 3.1.
- **No response-time tracking.** Nothing measures how long a request took to
  answer, because nothing yet records that a request was received. Requests are
  visible only as their outcome in the audit log.

---

## Runbook 4: Security alerts and breach response

### 4.1 What detection exists, and its honest limit

`src/middleware/security-monitor.ts` counts four signals and writes one
structured log line when a threshold is crossed:

| Signal | Meaning | Default threshold |
| --- | --- | --- |
| `auth_failure` | Rejected tokens from one source, or a changed identity binding | 10 in 5 min |
| `forbidden` | An account reaching past its role | 5 in 5 min |
| `rate_limited` | Sustained automated traffic | 20 in 5 min |
| `bulk_export` | A lot of personal data leaving as files | 10 in 10 min |

Each alert looks like:

```
WARN  SECURITY: forbidden   security=forbidden count=5 windowMinutes=5
      user=<uuid> franchiseId=<uuid> role=receptionist path=/api/v1/reports/franchise
```

It carries a count, a window and the coarsest identifier that still allows
investigation. It deliberately carries **no tokens, no headers, no request
bodies and no customer data**; a detection log that copies what it protects is a
second breach. A test asserts this.

**THE LIMIT, STATED PLAINLY: nothing alerts anybody yet.** These are log lines.
Until a log drain is configured to match on `SECURITY:` and notify a human, they
are only useful after somebody already suspects something and goes looking.

**REQUIRES EXTERNAL CONFIGURATION.** On Railway, add a log drain and alert on the
string `SECURITY:`. Nobody has done this. Until it is done, mean time to
detection is however long it takes for someone to notice by other means.

The thresholds are operational guesses chosen to sit above ordinary use. They
are not industry figures. Watch a week of real traffic and tune them: a channel
that cries wolf gets muted, and then the real alert arrives into a muted
channel.

### 4.2 If an alert fires

1. **Do not close it because the salon was busy.** Check the account named.
2. `forbidden` on an account that should never see 403s is the highest-signal of
   the four. The frontend only shows a role what it can reach, so a run of these
   means somebody is calling the API directly.
3. Read the audit trail for that account:

```sql
select created_at, action, entity, entity_id, ip
  from audit_log
 where actor_id = '<user uuid>'
 order by created_at desc
 limit 200;
```

4. To contain immediately, revoke the account. This is a normal admin action and
   takes effect on their next request, because `authenticate` checks `is_active`
   on every single call:

```sql
update app_user set is_active = false, updated_at = now()
 where id = '<user uuid>';
```

### 4.3 If a breach is confirmed

**Read this section before you need it. The clock is short.**

#### The legal position

From roughly mid-May 2027, Rule 7 of the DPDP Rules 2025 requires:

1. Intimation to affected Data Principals **without delay**, and
2. A detailed report to the Data Protection Board **within 72 hours** of
   becoming **aware** of the breach.

The 72 hours runs from awareness, not from suspicion, and it runs continuously:
weekends and holidays count. The Board may allow longer only on a written
request with justification.

**As of today those obligations are not yet in force.** See
`docs/data-protection.md` section 1. That is a deadline, not an exemption, and
the report itself is a legal document. **Involve the lawyer immediately.** This
runbook covers the technical steps only and is not a substitute for advice.

#### Technical steps

1. **Contain.** Revoke the compromised accounts (4.2). If a key is implicated,
   rotate it: `SUPABASE_SERVICE_ROLE_KEY`, `WHATSAPP_ACCESS_TOKEN`,
   `WHATSAPP_APP_SECRET`, `ANTHROPIC_API_KEY`,
   `GOOGLE_BUSINESS_REFRESH_TOKEN`. All live in Railway environment variables.
2. **Preserve evidence before anything else changes.** Take a backup
   immediately (`npm run db:backup`) and export the audit trail for the window
   in question. Railway logs rotate; pull them before they age out.
3. **Establish scope.** The audit log answers who did what. `report.exported`
   and `customer.exported` entries say what left as files. Bear in mind the
   known gap: audit writes are fire-and-forget, so an entry can be missing if
   the process died mid-request.
4. **Establish what data was involved.** `docs/data-protection.md` section 4 is
   the inventory of what exists and where it goes. Names, phone numbers, visit
   history and spend are the categories at risk. No passwords, because there are
   none. No payment credentials, because none are stored.
5. **Record the time of awareness.** Write down when, and from what, someone
   first knew. That timestamp is what the 72 hours runs from, and it will be
   asked for.

### 4.4 What is missing

Honest gaps, not glossed:

- **No alerting.** See 4.1. The single most valuable thing to fix, and it is
  configuration rather than code.
- **No breach notification template**, for the Board or for customers. Needs
  legal input.
- **No incident log.** Nothing records that an incident happened, was
  investigated, and was closed.
- **In-process counters.** The monitor's state lives in one process. Two Railway
  instances count separately and a restart clears everything, so a slow attack
  spread across restarts can stay under every threshold. Same limitation as the
  rate limiter, and it wants the same fix.

---

## Runbook 5: Break-glass recovery

**There is no backdoor, and this runbook does not create one.** Every procedure
here requires direct database credentials, which is the point: the ability to
mint an administrator must not be reachable from the internet. There is no API
that creates a Super Owner and none should ever be added.

Access needed: `DIRECT_URL`, or the Supabase dashboard SQL editor.

### 5.1 The sole Super Owner has lost their Google account

The symptom: nobody can administer the franchise, and there is no API path to
create another Super Owner. This is risk R10 in `docs/security.md`.

1. Create the Supabase Auth user for the new email through the Supabase
   dashboard, using Google sign-in as normal. **Do not invent a password.**
   Vylaura has no password system and this does not change that.
2. Insert the `app_user` row that authorises it. Leave `supabase_uid` NULL: the
   binding is made on first sign-in.

```sql
insert into app_user (franchise_id, branch_id, email, name, role, is_active)
values (
  '<franchise uuid>',
  null,                        -- Super Owner is not pinned to a branch
  'newowner@example.com',      -- must match the Google account exactly
  'New Owner',
  'super_owner',
  true
);
```

3. Sign in once as that account to bind it.
4. **Record why this was done.** The audit log cannot capture a direct database
   write, so it is invisible unless a human writes it down.

### 5.2 A legitimate user is locked out by the identity binding

The symptom: a known-good user gets "Your session has expired" repeatedly, signs
in successfully at Google, and still cannot get in. Alerts show `auth_failure`
for them.

The cause: `authenticate` refuses when the token's `sub` differs from the stored
`supabase_uid`. That is the control working. It fires legitimately when a Google
Workspace account is deleted and recreated under the same address, or when the
Supabase Auth user is recreated.

**Confirm out of band that the person is who they say they are before doing
this.** An attacker who has taken over the email address produces exactly the
same symptom, and this procedure hands them the account.

```sql
-- Look first. If supabase_uid is already null, the problem is something else.
select id, email, role, is_active, supabase_uid from app_user
 where email = 'user@example.com';

-- Clear the binding so the next sign-in re-links it.
update app_user set supabase_uid = null, updated_at = now()
 where email = 'user@example.com';
```

The next successful sign-in binds the new identity. Nothing else is reset.

### 5.3 An account must be revoked immediately

Takes effect on the account's very next request: `authenticate` checks
`is_active` on every call, so there is no session to expire.

```sql
update app_user set is_active = false, updated_at = now()
 where id = '<user uuid>';
```

### 5.4 What none of this covers

- **Losing the Supabase project itself.** Identity lives there, not here.
  Restoring the database does not restore anyone's ability to sign in.
- **Losing the database credentials.** Recovery is through the Supabase
  dashboard, which is protected by whatever protects that Google account. Which
  is exactly why the next section is not optional.

### 5.5 The prerequisite nobody has done yet

**Enforce 2-Step Verification on every Google account used for Vylaura, and
above all on the account that owns the Supabase project.**

`REQUIRES EXTERNAL CONFIGURATION`, and it is the single highest-value control
still outstanding.

Vylaura has no password system and no MFA of its own, by design: authentication
is Google to Supabase to JWT verification. The consequence is that **the
strength of every Vylaura account is exactly the strength of its Google account
and nothing else.** A phished Google account is full access to that franchise,
and no code in this repository can prevent it.

This cannot be enforced from inside Vylaura. It is done in Google Workspace
admin, or per account in Google Account security settings.
