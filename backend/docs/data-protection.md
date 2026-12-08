# Vylaura data protection: facts, flows and boundaries

**This is an engineering document, not legal advice, and nothing in it
establishes compliance with anything.** It records what the system actually does
with personal data, verified against the code rather than against anyone's
recollection, so that whoever does give legal advice is working from facts.

Law checked 3 September 2026. Sources are listed at the end with what each one
supports. Where sources disagree, that is recorded rather than resolved.

---

## 1. Where the law currently stands

India's Digital Personal Data Protection Act 2023 and the DPDP Rules 2025
commence in three phases. **Sources disagree on whether the anchor date is 13 or
14 November 2025**, and therefore on whether the final tranche lands on 13 or 14
May 2027. The exact date must be read off the gazette notification; it is not
settled here.

| Phase | Approx. date | What commences |
| --- | --- | --- |
| 1 | Nov 2025 | Commencement provisions; the Data Protection Board is established |
| 2 | Nov 2026 | Rule 4: Consent Manager registration, and the Board's penalty powers over it |
| 3 | May 2027 | Rules 3, 5 to 16, 22, 23: notice and consent, security safeguards, retention and erasure, breach reporting, children's consent verification, Significant Data Fiduciary obligations, Data Principal rights, cross-border transfer, and repeal of s.43A of the IT Act 2000 |

### What this means for Vylaura

As of today, **the substantive obligations are notified but not yet in force.**
They bind from around mid-May 2027.

That is a deadline, not an exemption. It is under nine months away, and the work
it implies is mostly not code: a privacy notice, a named contact for grievances,
a decided retention period, and processor contracts. None of those can be
written here.

---

## 2. Retention: the law supplies no period for this business

Rule 8(1) and the Third Schedule set a fixed three-year retention period, but
only for three classes of Data Fiduciary:

| Class | Threshold |
| --- | --- |
| E-commerce entity | 2 crore or more registered users in India |
| Social media intermediary | 2 crore or more registered users in India |
| Online gaming intermediary | 50 lakh or more registered users |

**A salon franchise POS is none of these, and is orders of magnitude below every
threshold.** The Third Schedule does not apply, and neither does its 48-hour
pre-erasure notice requirement.

This is why `RETENTION_CUSTOMER_INACTIVE_MONTHS` ships unset. There is no legal
period to encode. Adopting three years by analogy with e-commerce would have
been inventing a legal requirement and then erasing real customer records on the
strength of it.

The general Rule 8 principle, that personal data is erased once its purpose is
served unless retention is otherwise legally required, still binds from May 2027.
It yields a business determination, not a number this codebase can supply. See
`docs/runbooks.md`, Runbook 2.

---

## 3. Children: what the system can and cannot know

### 3.1 What the law says

- The DPDP Act defines a **child as anyone under 18**, broader than COPPA's 13.
- **s.9(1):** a child's personal data may be processed only after verifiable
  consent from a parent or lawful guardian.
- **s.9(3):** no tracking, no behavioural monitoring, and **no targeted
  advertising directed at children**.
- **Rule 10** prescribes the verification methods, including DigiLocker.
- The **Fourth Schedule** exempts certain classes of Data Fiduciary (Part A) and
  certain purposes (Part B) from s.9(1) and s.9(3). Reported to cover
  healthcare, education, and child and infant care, together with service
  providers engaged by them. A salon is not obviously any of these.

### 3.2 What Vylaura actually holds: verified

**The system stores no date of birth, no age, and no field of any kind from
which age could be derived.** Verified by searching the schema and the customer
module for every variant of `dob`, `date_of_birth`, `birth`, `age`, `minor` and
`child`: there are no matches.

The complete customer record is: name, phone, gender, a segmentation category, an
active flag, visit and spend counters, first and last visit timestamps, the
erasure marker (`anonymised_at`), and the marketing consent state
(`marketing_opt_in_at`, `marketing_opt_in_source`, `marketing_opt_out_at`).

### 3.3 The conclusion, and it is not the comfortable one

**No technical control is possible here, and building one would make things
worse.**

The system cannot know a customer is a minor, because it does not collect the
data that would tell it. The only way to build an age gate would be to start
collecting dates of birth, which means **collecting more personal data about
children in order to protect them.** That is the wrong direction, it creates the
exact category of sensitive record the Act is most concerned with, and it would
be done on the strength of an obligation nobody has yet established applies.

So this is classified **REQUIRES LEGAL REVIEW**, not "implement now".

### 3.4 The specific question for counsel

A salon cuts a child's hair with the parent standing there. The phone number on
the record is the parent's. The bill is paid by the parent.

Is the salon processing a child's personal data at all, or the parent's? Nothing
in this codebase can answer that, and the answer determines whether s.9 is
engaged in the first place.

### 3.5 One thing that is worth a specific look

**s.9(3) prohibits targeted advertising directed at children.** WhatsApp
campaigns are targeted advertising.

If a minor's own phone number ever became the customer record, a campaign would
reach them. Today nothing prevents that, and nothing can detect it, for the
reason in 3.3.

The partial mitigation now in place is the marketing opt-out
(`POST /customers/:id/marketing-consent`), which a parent can ask for at the
counter and which the campaign audience honours unconditionally. That is a
control a human can exercise; it is not an age gate and should not be described
as one.

---

## 4. Data flow inventory: verified against the code

Every outbound network call in the codebase was located and read. There are
five destinations. This is what each one actually receives.

### 4.1 Supabase (Postgres, Auth, Storage)

| | |
| --- | --- |
| Purpose | The database, identity, and the backup bucket |
| Personal data | **Everything.** Every customer name, phone, gender, bill, membership and message |
| Also | Staff email addresses and names; audit log entries including request IP addresses |
| Backups | `src/jobs/backup.ts` uploads a gzipped JSON copy of every table to the private `backups` bucket nightly |
| Storage | A second bucket, `branding`, holds salon logos and is **public on purpose** - the invoice PDF is rendered server-side and a customer's receipt has to be able to show it. It is the only public bucket, and holds no personal data |
| Location | **Mumbai, `ap-south-1`. Verified** from the pooler hostname in the connection string (`aws-0-ap-south-1.pooler.supabase.com`) on 3 September 2026 |

### 4.2 Google (OAuth, Business Profile)

| | |
| --- | --- |
| Purpose | Staff sign-in, and reading and replying to Google reviews |
| Connection model | **Per salon.** Each branch authorises under its own Google account and can revoke from either side; the refresh token is stored encrypted against that branch (`lib/crypto.ts`, AES-256-GCM). This replaced a single platform-wide credential |
| Sent for auth | Nothing outbound. The backend verifies a JWT against Supabase's JWKS endpoint. Staff authenticate to Google directly |
| Received | Review id, **reviewer display name**, star rating, review comment. All already public on Google |
| Sent | The reply text, published publicly under the business's own listing |
| Customer records | **None.** Reviews come from Google, not from the customer table. A reviewer may or may not be a customer, and nothing links them |

### 4.3 Meta (WhatsApp Cloud API)

| | |
| --- | --- |
| Purpose | Bill messages and marketing campaigns |
| Sent, bill message | Phone number with `91` prefix, customer name, franchise name, invoice number, total amount, review URL |
| Sent, campaign | Phone number with `91` prefix, customer name, campaign message |
| Received | A message id, and delivery status webhooks |
| Status | Inert until Meta business verification completes. `isConfigured()` returns false and sends become logged no-ops |

This is the largest routine outbound flow of customer personal data.

### 4.4 Anthropic (review reply drafting)

| | |
| --- | --- |
| Purpose | Drafting a reply to a Google review |
| Sent | Franchise name, branch name, **reviewer display name**, star rating, review text. Verified by reading `ai-reply.ts` |
| **Not sent** | No phone number, no customer record, no bill, no staff data. The prompt is constructed from review fields only |
| Note | The reviewer name is a Google display name and is already public. It is still personal data |

### 4.5 Railway (hosting)

| | |
| --- | --- |
| Purpose | Runs the API |
| Personal data | All of it, in transit and in process memory |
| Logs | Application logs. See section 6 for what is deliberately kept out of them |

### 4.6 What leaves the system in a file

`GET /customers/:id/export` and the report exports (`?format=pdf|xlsx`) both
produce files containing personal data that then travel by whatever means the
operator chooses. Both are recorded in the audit log. **Once a file is
downloaded, this system has no further control over it,** and no technical
measure here can change that.

---

## 5. Fiduciary and processor boundary

### 5.1 What the Act says

- **Data Fiduciary** (s.2): any person who, alone or with others, determines the
  purpose and means of processing personal data.
- **Data Processor**: a person who processes personal data on behalf of a Data
  Fiduciary.
- **s.8(1):** the Data Fiduciary remains responsible for compliance for any
  processing done by it **or on its behalf**, regardless of any agreement to the
  contrary. Responsibility cannot be contracted away.
- **s.8(2):** a Data Fiduciary may engage a Data Processor **only under a valid
  contract**.

### 5.2 The factual position

Stated as facts, because the legal characterisation is not ours to make:

- **The salon business decides** why customer data is collected and what is done
  with it. It sets prices, runs campaigns, and chooses what to keep.
- **Vylaura, as software, decides nothing.** It executes what the business
  configures.
- **Supabase, Railway, Meta and Anthropic** each process data because Vylaura
  sends it to them on the business's behalf. None of them determines why.

On the face of s.2 and s.8, that reads as: the salon business is the Data
Fiduciary, and the four vendors are Data Processors. **This is stated as a
reading, not a conclusion.** Whoever operates Vylaura commercially, and on what
terms, affects the answer, and that is not a question this document can settle.

### 5.3 What follows, and it is not code

If that reading holds, **s.8(2) requires a valid contract with each processor**
before the obligation commences in May 2027. Standard terms of service may or
may not satisfy it.

| Vendor | Contract status |
| --- | --- |
| Supabase | **Not verified.** Requires review |
| Railway | **Not verified.** Requires review |
| Meta | **Not verified.** Requires review |
| Anthropic | **Not verified.** Requires review |

**This is a legal task, not an engineering one.** No code change affects it, and
nothing in this repository should be read as evidence that it has been done.

### 5.4 Cross-border transfer

Rules on cross-border transfer commence in the May 2027 tranche. At least
Anthropic and Meta are outside India, and Supabase and Railway regions have not
been verified.

**Requires legal review.** Nothing here has assessed it.

---

## 6. What is deliberately kept out of logs

Verified two ways: by reading the logger configuration, and by searching every
`logger.*` call site for a credential value.

**Enforced by configuration** (`src/lib/logger.ts`), with `remove: true` so the
key is dropped rather than masked:

- `req.headers.authorization`
- `req.headers.cookie`
- `*.password`

**Verified absent by inspection:**

- No passwords. **There are none to log** - Vylaura stores no passwords at all,
  and authentication is Google to Supabase to JWT verification.
- No access tokens, refresh tokens, service role keys, app secrets or webhook
  signatures reach a log. Where a credential is relevant, the log line records
  its **absence or a status code**, never its value: `'no service role key;
  backup not uploaded'`, `{ status } 'Google token refresh failed'`.
- No payment credentials. The system records that a bill was paid by cash, UPI or
  card; it never touches a card number or a UPI handle.
- Audit `details` records the **shape** of an action, not a copy of the data it
  touched. A customer export logs the counts of what was exported, never the
  contents. A test asserts an erasure entry contains neither the erased name nor
  the erased phone number.

### Two honest exceptions

**`audit_log.ip` is personal data and has no retention policy.** It is kept
indefinitely today. That is a real gap.

**Request IP addresses reach application logs.** `pino-http` logs requests, and a
rejected WhatsApp webhook logs `req.ip` explicitly. An IP is personal data, so
Railway's log retention is a data retention question that nobody has looked at.
Also a real gap.

---

## 7. What must not be claimed

To be explicit, because these claims are easy to drift into:

- Vylaura is **not** certified against anything. No audit has been performed by
  anyone.
- Vylaura is **not** "DPDP compliant". The substantive obligations are not yet
  in force, so the claim is not even well-formed today, and no lawyer has
  reviewed any of this.
- No ISO 27001, SOC 2, or equivalent certification exists or has been sought.
- Alignment with NIST CSF 2.0, OWASP ASVS 5.0.0 or the OWASP Top 10:2025 is a
  self-assessment. None of those bodies has assessed this software.
- No Data Protection Impact Assessment has been carried out.
- Nothing here confers legal immunity of any kind.

---

## Sources

Checked 3 September 2026.

| Source | Supports |
| --- | --- |
| https://owasp.org/Top10/2025/0x00_2025-Introduction/ | OWASP Top 10:2025 category list (fetched directly) |
| https://github.com/OWASP/ASVS/tree/v5.0.0 | ASVS 5.0.0 is current, dated May 2025 |
| https://www.amsshardul.com/insight/enforcement-of-the-dpdp-act-and-notification-of-the-dpdp-rules/ | Three-phase commencement; the 13 vs 14 November discrepancy |
| https://www.dpdpa.com/dpdparules/rule7.html | Rule 7 breach intimation, two stages, 72 hours |
| https://www.dpdpa.com/dpdparules/rule10.html | Rule 10 verifiable parental consent |
| https://www.dpdpa.com/dpdpa2023/chapter-2/section8.html | s.8(1) non-delegable responsibility, s.8(2) valid contract |
| https://www.medianama.com/2025/11/223-dpdp-rules-2025-data-fiduciary-obligations/ | Third Schedule classes and thresholds |
| https://protectcomply.com/blog/dpdp-rules-2025-timeline | Commencement timeline, secondary corroboration |

Every DPDP source above except the bare section and rule texts is **secondary**.
Confirm against the gazette before relying on any date.
