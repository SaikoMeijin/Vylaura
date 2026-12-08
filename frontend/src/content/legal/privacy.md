# Privacy Policy

**Rama Bhargav Industries Private Limited - Vylaura**

**Version 2**
**Last Updated: 01-10-2026**
**Effective Date: 01-10-2026**

---

## 1. Introduction

This Privacy Policy explains how **Rama Bhargav Industries Private Limited** (CIN: U15201TS2025PTC207028) ("Vylaura", "we", "us", "our"), operating the Vylaura platform at **https://www.vylaura.com**, collects, uses, stores, shares and protects personal data.

Vylaura is a business-to-business Software-as-a-Service platform for salons, barbershops and beauty businesses. It provides point-of-sale billing, customer records, staff performance tracking, attendance, inventory, memberships, reporting, and - where a salon enables and we have configured them - WhatsApp messaging and Google Business Profile review management.

**Version 2 corrects this policy so that it describes the software exactly as it works today.** It does not introduce any new collection of personal data or any new purpose. Section 18 lists what changed.

This policy is written **with reference to** the following. We describe what we do and the obligations we understand to apply; we do not claim to have been certified or audited against any of them.

- The **Digital Personal Data Protection Act, 2023** ("DPDP Act") and the **DPDP Rules, 2025**
- The **Information Technology Act, 2000** and the **Information Technology (Reasonable Security Practices and Procedures and Sensitive Personal Data or Information) Rules, 2011** ("SPDI Rules")
- The **CERT-In Directions dated 28 April 2022**
- The **Google API Services User Data Policy**, including its Limited Use requirements
- The **Meta WhatsApp Business Messaging Policy**

### 1.1 Which law applies right now

The DPDP framework commences in phases. **The substantive obligations under the DPDP Act and DPDP Rules - notice and consent, security safeguards, retention and erasure, breach reporting, children's data, Data Principal rights and cross-border transfer - are notified but are not expected to bind until around mid-May 2027.** Published sources differ on whether the anchor date is 13 or 14 November 2025, and therefore on the precise 2027 date.

Until then, **Section 43A of the IT Act and the SPDI Rules continue to apply.** They are expected to be repealed when Section 44(2) of the DPDP Act takes effect.

We describe our position under both regimes below. Where a DPDP obligation is not yet in force, we say so rather than implying we are already bound by it or already meeting it.

---

## 2. Our Two Roles - Read This First

Vylaura handles two different kinds of personal data, and our legal role is different for each. This distinction matters and is not a technicality.

### Role A - We are the Data Fiduciary

For personal data about **the salon business and its people** - owner and staff names, email addresses, phone numbers, roles, login identities, attendance, commission and tips - Vylaura decides why and how the data is processed. Under the DPDP Act we are the **Data Fiduciary** for this data.

### Role B - We are the Data Processor

For personal data about **the salon's own customers** - customer names, phone numbers, gender, visit history and billing records - the **salon business is the Data Fiduciary** and Vylaura is the **Data Processor**. We process this data only on the salon's documented instructions, under our Terms of Service.

**Customer records belong to the salon business as a whole.** Where a business has more than one branch, a customer added at one branch is visible to staff at its other branches.

**What this means for a salon customer:** if you are a customer of a salon that uses Vylaura and you want your data corrected or deleted, your request goes to the salon. The salon instructs us and we act. You may also contact us directly at the address in Section 15 and we will route your request to the salon and assist in fulfilling it.

**The salon is responsible for** obtaining lawful consent from its customers, giving them the notice the law requires, and responding to their rights requests. Vylaura provides the tools; the salon carries the Data Fiduciary obligation.

---

## 3. Personal Data We Collect

### 3.1 Salon business and staff data (we are the Data Fiduciary)

| Data | Source | Why we need it |
|---|---|---|
| Business name, GSTIN, address and phone number | Provided by the salon | Contracting, invoicing, tax compliance |
| Branch name, code, address and phone number; the branch's Google review link; opening hours, revenue goals and other branch settings | Provided by the salon | Running each branch and printing its bills |
| Branch logo | Uploaded by the salon | Shown in the app and printed on bills. **Logos are stored so that anyone with the link can view them**, so a logo should never contain personal data |
| Name, email address, optional mobile number, role and branch of each person with a login | Entered by the salon owner who invites them, or by Vylaura when opening the account | Invite-only access control, permissions and support |
| Name, optional mobile number, branch and commission rate of staff who have no login | Entered by the salon | Recording who performed each service, and commission |
| An identifier issued by our authentication provider when a person first signs in with Google | Created at first sign-in | Confirming on every sign-in that it is the same Google account. See Section 6.1 |
| Commission on each bill line, tips received, and monthly figures for each staff member: service revenue, product sales, clients served, commission, tips and leaderboard rank | Generated by the platform | Commission calculation, the leaderboard and reporting |
| Attendance: the date, whether present, absent or on leave, check-in and check-out times, any note, and who marked it | Entered by an owner or receptionist | The salon's attendance records |
| Who created or voided each bill and the reason given for a void; for a bill entered for an earlier date, when it was actually entered; who recorded stock movements and who approved review replies | Generated by the platform | Accountability within the salon |
| Audit records: who performed a sensitive action, their role, when, on which record, details of the change, and the IP address for actions made through the app | Generated by the platform | Accountability and incident investigation. See Section 10 |
| Acceptance of our Terms and this policy: the name and email of the person who accepted, the versions accepted, the time, their IP address and browser identification | Recorded when a salon's Super Owner accepts | Evidence of what was accepted, by whom and when |
| Server logs: IP address, browser identification, the path of each request and the names (never the values) of any search parameters, timestamps, and the type of any error | Automatically on use | Security, abuse prevention and debugging. See Section 10 |
| For Vylaura's own administrators: name, email address, sign-in identifier and when they last used the administration area | Vylaura | Running the administration area. See Section 10.1 |

**We do not store passwords.** Vylaura has no password login. Authentication is performed entirely through Google Sign-In, and no password, password hash or password reset mechanism exists in our systems.

**No subscription payment is processed through the platform at present.** There is no payment gateway (see Section 8).

### 3.2 Salon customer data (we are the Data Processor)

This is the complete list of customer data the platform holds.

| Data | Source | Purpose, as instructed by the salon |
|---|---|---|
| Customer name | Entered by salon staff | Billing, receipts, service history |
| Customer mobile number | Entered by salon staff | Identifying the customer at billing, and WhatsApp bills and offers where that module is active |
| **Customer gender** (male or female) | Entered by salon staff | Filtering the service menu, which is organised by men's, women's and unisex services |
| Purchase history: the services and products bought, prices, discounts and membership benefits applied, amounts paid, the payment method (and, for a split payment, the amount paid by each method), any tip given, dates, and the staff member who served them | Generated at billing | Invoicing, customer history, membership benefits and commission |
| Customer category (**new** or **regular**) and active status | Calculated by the platform after each bill and by a nightly job. "Regular" means two or more visits in the last three months; a customer with no visit in three months is shown as inactive | Segmentation and offers |
| Visit and spend counters, first and last visit dates | Derived from billing | Segmentation, reporting |
| Marketing consent: whether the customer is currently opted in or out, when, and how it was recorded | Recorded by salon staff when the customer agrees or refuses, or by the customer replying STOP. See Section 5.3 | Deciding whether a promotional message may be sent |
| Memberships: the plan, its validity, each use of a membership benefit, and any renewal reminder sent | Generated at purchase and at each use | Membership entitlement and validity |
| Erasure marker and the time identity was removed | Set when a record is erased | Proving an erasure was carried out. See Section 12 |
| WhatsApp message records: the number a message was sent to, the message content and its delivery status | Written by the platform when it sends a message; delivery status reported by Meta | Delivery confirmation and dispute resolution |

**We do not collect a date of birth or age.** The platform has no such field. This is relevant to Section 14.

**Billing a walk-in customer anonymously is supported** for any bill except one that sells a membership, which must be attached to a customer record. Where no customer is entered, no customer personal data is collected for that transaction and the invoice is stored without a customer.

### 3.3 Data we do not collect

We do not collect financial account numbers, card numbers, UPI IDs, Aadhaar, individual PAN, biometric data, health data, caste, religion, sexual orientation, date of birth, postal addresses of customers, or photographs of customers.

Payments are recorded only as a method - cash, UPI or card - and, where a bill is split, the amount paid by each method. **No card number, UPI handle or payment credential is ever transmitted to or stored by Vylaura.**

We do not use cookies or any other technology for advertising, profiling across sites, or cross-site tracking. See Section 16.

---

## 4. Lawful Basis for Processing

- **Salon business and staff data** is processed to perform the contract between the salon and Vylaura, and on the basis of consent given at account creation.
- **Salon customer data** is processed on the basis of the **consent obtained by the salon from its customer**. Vylaura relies on the salon's confirmation that valid consent exists; we have no direct relationship with the salon's customers and no means of verifying it ourselves.
- **Bill messages**, where the WhatsApp module is active, are sent to the number the customer gave when their bill was raised. They are transactional and are sent whether or not the customer has opted in to offers.
- **Marketing messages**, where the module is active, are sent **only to customers whose record shows an opt-in**, and never to a customer who has opted out. How an opt-in comes to be recorded is described in Section 5.3.

Consent may be withdrawn at any time (Section 13).

---

## 5. WhatsApp Messaging

### 5.1 Current status

**The WhatsApp module is not active.** Meta business verification is not complete, no WhatsApp credentials are configured, and **no WhatsApp message has been or can currently be sent through the platform.** Message sending is an inert, logged no-op until credentials are configured.

The rest of this section describes how the module behaves once it is enabled, so that salons and their customers know in advance. We will update the "Last Updated" date when it goes live.

### 5.2 How it will work

Vylaura uses the **Meta WhatsApp Business Cloud API**. **All messages are sent from Vylaura's own verified WhatsApp Business number**, shown to customers as "Vylaura". Salons do not have their own number on the platform. There are two kinds of message:

- **Bill messages (utility).** Sent automatically when a bill is raised for a named customer. A bill message contains the customer's name, the salon business's name, the bill number and amount, and **a link to the branch's Google review page** where the salon has added one. No bill message is sent for an anonymous walk-in bill, for a bill entered for an earlier date, or for a bill voided before the message goes out. A bill message is sent whether or not the customer has opted in to offers.
- **Promotional messages (marketing).** Sent when a salon owner starts a campaign. The message contains the customer's name and the text the owner writes. A campaign goes to the opted-in customers of the salon business - across all of its branches - who match the selection the owner makes, and never to more customers than the owner approved.

Each branch has a **monthly limit on promotional messages** (300 by default, set by Vylaura), counted per calendar month in Indian time. Messages already promised to campaigns that have not finished count against it, and it is checked both when a campaign is started and again before it is sent. A campaign that no longer fits is not sent at all, rather than sent to only some of its audience. Bill messages do not count towards the limit.

### 5.3 Consent, and what the platform actually records

**A customer is not opted in to WhatsApp offers until salon staff record that they agreed.** Adding a customer records no consent, and a customer who has not been asked receives no promotional message. Staff ask, and if the customer agrees, record it on the billing screen. Our Terms of Service require the salon to tell the customer that they will receive offers from the business on WhatsApp, naming the business, and to record an opt-in only if the customer agrees.

**Customers added before this version took effect** were recorded as opted in automatically: those added at the counter were marked as such, and those already on the platform before consent was recorded at all were marked as imported, dated to when they were first added. Those records have been kept as they are. Any of these customers can opt out at any time, as below.

**A promotional message is sent only to a customer whose record shows an opt-in, and never to one who has opted out.** Both checks are applied when a campaign audience is built and again when it is sent, and **neither can be bypassed by an operator selecting a customer individually**. Automated tests verify this.

**Opting out.** A customer can opt out at any time:

- by replying **STOP**, **STOP PROMOTIONS**, **UNSUBSCRIBE**, **OPT OUT** or **CANCEL** to any message, or by tapping a "Stop promotions" button where a message carries one; or
- by asking the salon, which records it.

An opt-out by reply applies to the salon business whose message the customer replied to, across all of its branches. Where the reply does not say which message it answers, it applies to every salon business that has messaged the customer from our number - and never to one that has not. **An opt-out stops promotional messages. It does not stop bill messages.**

**Opting in again.** The platform keeps the customer's current choice. If a customer who opted out later asks the salon to send them offers again, the salon can record that, and the most recent choice applies. Every change made after a customer is added is kept in the audit log.

**Incoming messages can only ever remove consent.** Nothing a customer sends us can opt them in.

### 5.4 What is shared with Meta

To deliver a message, we transmit the customer's mobile number with the country code, and the message contents: for a bill message, the customer's name, the salon's name, the bill number, the amount and the review link; for a promotional message, the customer's name and the owner's text. Meta reports back delivery statuses and any replies. Meta processes this under its own terms: https://www.whatsapp.com/legal/privacy-policy and https://business.whatsapp.com/policy. We share nothing with Meta beyond what is required to deliver the message.

---

## 6. Google User Data - Scopes, Use, and Limited Use Commitment

Vylaura uses Google APIs for two separate and independent purposes.

### 6.1 Google Sign-In (staff authentication) - **active**

**Scopes requested:** the standard sign-in scopes for your email address and basic profile - `openid`, `https://www.googleapis.com/auth/userinfo.email`, `https://www.googleapis.com/auth/userinfo.profile`

**How the flow works:** authentication is handled by **Supabase Auth** acting as the OAuth client. Your browser authenticates with Google; Supabase issues a signed token; our backend verifies that token against Supabase's published keys. **Vylaura's backend never receives or holds your Google password or any Google credential.**

**What Google provides:** your Google account identifier, email address, name and profile picture. These are received and held by our authentication provider, Supabase, as part of signing you in.

**What we do with it:** we match the email address against the list of people your salon has invited. **If there is no match, access is denied and nothing is stored in Vylaura's database.** Our authentication provider may keep its own record of the sign-in attempt.

**What Vylaura's database stores:** the identifier our authentication provider issues for your sign-in. It is bound to your Vylaura record on first sign-in and checked on every subsequent sign-in, so that a different Google identity cannot later assume your access using the same email address. **Your name and email address in Vylaura are the ones entered by whoever invited you; they are not copied from Google.** No profile picture is stored. If your sign-in email is changed - by your salon's owner, or by Vylaura at the salon's request - the binding is cleared so that the new Google account can sign in.

**We do not** read your Gmail, Google Drive, Contacts, Calendar or any other Google service.

### 6.2 Google Business Profile - review management

**Scope:** `https://www.googleapis.com/auth/business.manage`

**Current status: this module is not active.** No Google Business Profile credentials are configured, no reviews are being read, and no replies are being posted.

**How the connection works:**

- **Each branch connects separately, using the salon's own Google account.** An Owner can connect their own branch and a Super Owner can connect any branch of their business. The connection is approved on Google's own consent screen. Vylaura is never added as a manager of a listing.
- **The refresh token is stored encrypted against that branch**, using AES-256-GCM. The key that decrypts it is held as a server environment variable, never in the database, so the token can only be decrypted on our servers.
- **Disconnecting asks Google to revoke the token** and deletes our copy of it, together with the email address of the Google account and the connection time. If Google cannot be reached, our copy is deleted anyway. A salon can also revoke access at any time at https://myaccount.google.com/permissions, and should then also press Disconnect in Vylaura so that our copy is deleted.
- If Google stops accepting the stored connection - because access was revoked, the password changed or it expired - Vylaura stops reading reviews for that branch and asks the salon, in Settings, to reconnect.
- **The review link printed on bills is typed in by the salon owner** in Branch settings. It is not read from the Google API. Where it is set, it is printed on PDF bills and included in WhatsApp bill messages.

**What the module does when it runs:** every hour, it reads the most recent reviews on each connected branch's location, displays them in the dashboard, and posts replies (Section 7.2). When a salon chooses which location a branch should use, it also reads the name and street address of each location the connected Google account manages, to show them as a list; only the chosen location's identifier is stored. It **never** writes business information, hours, address, photos, posts or Q&A, and never manages users or verifies locations.

**Honest disclosure.** We make no claim that we access "only public data". `business.manage` is an account-level management permission, and holding it confers the technical ability to act as a manager of a profile. We voluntarily limit ourselves to the read-and-reply operations above.

**What Google data we store when the module runs:**

- the encrypted refresh token for the connected branch;
- the email address of the Google account that authorised the connection, where Google provides it. This is also written to the salon's audit log when the branch connects;
- the branch's Google location identifier, which the salon chooses from that list;
- for each review retrieved: Google's identifier for the review, the reviewer's display name as shown publicly on Google, the star rating, the review text and time, a positive, neutral or negative label derived from the rating, and the reply drafted or posted, with who approved it and when it was posted.

Owners are notified when a review needs their approval; the notification includes the reviewer's name and rating. **Reviews and replies are kept for the life of the salon's account, including after a branch disconnects**, so the dashboard can show history and the same review is never replied to twice.

**Revoking access.** A Google account holder can revoke third-party access at any time at https://myaccount.google.com/permissions.

### 6.3 Limited Use Commitment

**Vylaura's use and transfer of information received from Google APIs to any other app will adhere to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements.**

Specifically, and without limitation:

- We use Google user data only to provide and improve the user-facing features described in Section 6.
- We do not transfer Google user data to third parties except as necessary to provide those features, to comply with applicable law, or as part of a merger or acquisition with user notice and consent.
- We do not use Google user data for serving advertisements of any kind.
- We do not sell Google user data.
- We do not allow humans to read Google user data unless we have your affirmative agreement for specific messages, it is necessary for security purposes such as investigating abuse, to comply with applicable law, or the data is aggregated and anonymised for internal operations.
- **Google user data is not used to train, fine-tune or improve any generalised or non-personalised artificial intelligence or machine learning model.** Review text is sent to our AI sub-processor solely to draft a reply to that specific review, under terms that prohibit training on that data. See Section 7.

---

## 7. Artificial Intelligence Processing

Vylaura uses a large language model for **two** separate purposes: drafting replies to Google reviews, and reading a pasted price list into a structured menu.

**Provider:** Anthropic PBC (the Claude API), processing in the United States. Model: `claude-haiku-4-5`.

**Current status.** The review reply feature is **not active**; no Google review text has been sent to any AI provider. The menu reader is active **only if an AI provider key is configured on the server**, which the salon's administrator can confirm: where it is not, the paste box is replaced by a note saying so and only the spreadsheet import is offered.

### 7.1 Reading a pasted price list

A salon owner, or Vylaura during onboarding at the salon's request, may paste a price list so it can be read into service names, categories and prices instead of being typed row by row.

**What is sent:** only the text pasted into that box, which is expected to be a menu of service names and prices.

**What is never sent:** no customer record, no invoice, no staff or commission data, and nothing else from the database. The pasted text is the entire input.

**No personal data should be pasted into this box.** It is for a price list. Anything pasted there is sent to the model, so do not paste customer lists, staff records or anything containing personal data.

**Nothing is written from the model's output.** The rows it produces are shown in a review table where every price is editable, and the catalogue is only created after a person confirms them. This matters: a model that misreads a price does not produce an error, it produces a plausible menu that would overcharge customers. The confirmation step is the safeguard, not the model's accuracy.

### 7.2 Drafting a reply to a Google review

**Current status: not active.** No review text has been sent to any AI provider.

**What is sent to the model:**
- The text of the review, as publicly posted on Google
- The star rating, and a positive, neutral or negative label derived from it
- **The reviewer's public display name, as it appears on Google** (or "Anonymous" where Google shows none)
- The salon's business name and branch name
- A fixed instruction on tone

**What is never sent to the model:**
- Any customer record from the Vylaura database
- Customer phone numbers, gender, addresses or email addresses
- Billing amounts, invoice contents or any financial data
- Staff names, staff performance data or commission data
- Inventory, membership or any other internal business data

**A correction to an earlier version of this policy.** An earlier version stated that reviewer display names are replaced with a placeholder before being sent to the model. **That is not what the software does.** The reviewer's display name is included in the prompt so the reply can address the reviewer naturally. That name is already published publicly by the reviewer on Google alongside the review, and the reply is itself published publicly.

**Review text is untrusted input.** It is written by members of the public. **Whether a reply is posted automatically is decided by our own code, from the star rating and the salon's own setting alone**, so nothing written inside a review can change that decision.

**Training.** Our agreement with Anthropic provides that data submitted through the API is not used to train its models.

**Human oversight.** Replies to reviews of **3 stars or fewer are never posted automatically**. They are held in the dashboard as drafts, the salon's owners are notified, and a reply is published only after a person at the salon approves it. **Replies to 4- and 5-star reviews are posted automatically as soon as they are drafted, unless the salon switches this off for the branch in Settings**, in which case they too wait for approval. Automatic posting is on until a salon switches it off.

**Cross-border transfer.** Review text is transmitted to and processed in the United States. See Section 9.

---

## 8. Sub-Processors and Third Parties

We do not sell, rent or trade personal data. We do not share personal data for any third party's own marketing purposes.

| Sub-processor | Function | Data processed | Location | Status |
|---|---|---|---|---|
| Supabase (on Amazon Web Services) | Primary database, authentication, and file storage for nightly backups and branch logos | All platform data | **Mumbai, India (`ap-south-1`)** | **Active** |
| Railway | Application server hosting, including server logs | All platform data, in transit and in memory | Singapore | **Active** |
| Vercel | Website and web application hosting and content delivery, including its own request logs | Request metadata, IP addresses | Global edge network | **Active** |
| Payment gateway | None at present | None | Not applicable | **Not in use** |
| Meta Platforms | WhatsApp message delivery | Customer mobile number and name; salon name, bill number, amount and review link; promotional message text | Global | **Not yet active** |
| Google LLC | Google Sign-In | Google account identifier, email address, name and profile picture, received by our authentication provider | Global | **Active** (Sign-In only) |
| Google LLC | Google Business Profile review access | Review data for connected branches; the replies we post | Global | **Not yet active** |
| Anthropic PBC | AI drafting of review replies; reading a pasted price list into a structured menu | Google review text, rating, reviewer public display name, salon and branch name; pasted menu text (service names and prices, no personal data) | United States | Review replies **not yet active**. Menu reading active only where an AI key is configured |

"Not yet active" means the integration is built but no credentials are configured, so **no data is currently flowing to that provider.** We will update this table and notify salon administrators before any of them begins processing.

**We do not use Redis or any third-party queue provider.** Background jobs run inside our own PostgreSQL database. A previous version of this policy listed a Redis provider as a sub-processor; that was incorrect and has been removed.

**We do not use any error-tracking, analytics or email-sending service.** Bills, PDF files and spreadsheet exports are generated on our own servers. Where a salon sets its logo by web address rather than uploading it, our server fetches the image from that address when it prints a bill; that site sees only our server's address.

We will publish an updated list before engaging any new sub-processor that handles personal data, and will give salon clients at least **30 days' notice** by email of any addition.

We may also disclose personal data where required by a lawful order of a court, tribunal or government authority in India, or to establish, exercise or defend legal claims.

---

## 9. Cross-Border Transfers

The primary database holding all salon and customer personal data is located in **Mumbai, India**.

Personal data is nevertheless transferred outside India as follows:

- **Singapore** - the application server that reads and writes the database is hosted in Singapore. Personal data passes through and is processed in memory there, and our server logs are held there. **This applies to all platform data today.**
- **United States** - when the review module is enabled, Google review text, ratings and reviewer display names are sent to Anthropic. Where the menu reader is configured, pasted price-list text is also sent to Anthropic; that text is service names and prices, and no personal data is sent with it.
- **Global** - Vercel serves the website and web application from a global network. When enabled, Meta and Google operate global infrastructure and process data in multiple jurisdictions under their own terms. Google Sign-In is active today.

Section 16 of the DPDP Act permits transfer of personal data outside India except to countries the Central Government restricts by notification. **That provision is part of the tranche not yet in force.** We monitor those notifications and will change our infrastructure if a country we rely on is restricted.

---

## 10. Security

We describe the measures we actually operate. We do not claim certification against any standard, and none has been sought.

**Encryption and transport**
- All data in transit is encrypted using TLS.
- Data at rest in our database and storage is encrypted by our infrastructure provider under its own managed encryption. We rely on that provider's controls and have not independently audited them.
- Third-party API keys are held as server-side environment variables and are never sent to a browser. Each branch's Google connection token is stored encrypted in the database, is never sent to a browser, and the key that decrypts it exists only on our servers.

**Access control**
- Access is **invite-only and federated**. No passwords are issued, stored or resettable by Vylaura, so there is no password database to breach.
- Role-based access control (Super Owner / Owner / Receptionist / Staff) enforced server-side on every request.
- Deactivating a user takes effect on their **very next request**; there is no session to wait out.
- A user's Google identity is bound to their record on first sign-in and verified on every subsequent sign-in (Section 6.1).

**Tenant isolation**
- Every data access is limited to the signed-in person's salon business and, unless they are a Super Owner, to their own branch for branch data. Customer records are shared across the branches of the same business (Section 2).
- Automated tests seed two separate salon businesses and check that neither can see the other's invoices, services, customers or dashboard figures; further tests cover attendance, customer rights, WhatsApp campaigns and other areas. **They do not yet cover every part of the platform, and they are run by our engineers rather than by an automated pipeline that blocks a release.**
- Database row-level security is enabled on every table, with all access removed from the publicly distributed keys, as an additional barrier against direct access using those keys.

**Data integrity**
- Invoices are voided, never deleted. Voiding is limited to Owners and Super Owners and records who voided the bill, when, and why. It restores stock, reverses the customer's visit and spend counters and any membership benefit used, and cancels a membership sold on that bill. Staff figures for the current month leave voided bills out automatically; figures for a month already closed are not changed by a later void.
- Creating a bill is protected against duplicate submission.
- **Backups:** every night at 03:00 Indian time, every application table is backed up to a private storage bucket in the same Supabase project as the database. Backups are compressed but not separately encrypted by us beyond our provider's storage encryption, and **they are never deleted automatically**. They do not include the sign-in records held by our authentication provider, or branch logos. Our engineers can also take a full copy manually to their own computer, for example before maintenance. **Point-in-time recovery is not currently in place**; the maximum data loss in a total-failure scenario is everything since the last nightly backup.

**Logging and monitoring**
- Request logs record the IP address, browser identification, the path of each request and the names of any search parameters - **never their values, so a phone number or name typed into a search is not logged.** No other request headers are logged. When a database query fails, the error is logged with the query but without the values it was writing; when the system refuses a request in the ordinary way (for example, a duplicate phone number), the wording shown to the user, which can name a customer, is not logged.
- An audit trail records sensitive actions, including: bills and voids; users and branches; services, prices and discount rules; membership plans and cancellations; staff and attendance; stock purchases; WhatsApp campaigns; review replies; report and customer data exports; erasure and marketing consent; acceptance of our terms; and actions by Vylaura's administrators. It also records the creation of customer records and corrections to them - naming which fields changed, never the values - and changes to products and combos. It records who, what and when, and **the IP address for actions made through the app, including those of Vylaura's administrators; automatic system actions carry none.** It does not record sign-ins.
- The application never changes or deletes audit entries, but **this is not enforced by the database**, and an audit entry that fails to save does not stop the action itself.
- The platform detects and records unusual patterns - repeated rejected credentials, an account reaching beyond its role, sustained automated traffic, and bulk export of personal data. **These produce log entries. Automated alerting to a human is not yet configured**, which means detection today supports investigation after the fact rather than immediate response. The counters behind these checks reset when the server restarts.

**On the CERT-In Directions.** The CERT-In Directions of 28 April 2022 require, among other things, retention of logs for 180 days within India and synchronisation to specified time sources. **We do not currently operate a 180-day Indian log retention configuration**, because our logs are held by our hosting providers - Railway for the application server, and Vercel and Supabase for their own services - outside our control and largely outside India, on those providers' own rotation. A previous version of this policy stated that we did. That statement was incorrect and has been removed. Bringing log retention into line is an open item.

**No system is perfectly secure.** We do not promise that our security measures cannot be defeated. We commit to the measures above and to the breach response in Section 11.

---

### 10.1 What Vylaura's own staff can see and do

Vylaura's administrators use a separate area of the platform to open salons and appoint each salon's Super Owner, change an owner's sign-in email, correct a salon's business details, import a price list on request (which may use AI, see Section 7.1), set a branch's monthly WhatsApp promotional limit, suspend or restore an account for non-payment, and manage other administrator accounts.

**That area shows counts, never contents:** how many branches, staff, services and customers a salon has, and when it last raised a bill, together with the business's GSTIN, phone number and address and the names and email addresses of its Super Owners. It has no screen that lists a salon's customers, opens an invoice, or shows revenue. An automated test checks the administration area's routes for any reference to customers, invoices or revenue; like our other tests, it is run by our engineers and does not block a release.

Administrator accounts are held in a separate table from salon logins, and an administrator account by itself opens no salon's data. An administrator can appoint a Super Owner for a salon, or change an existing owner's sign-in email, and whoever holds that email address then has access to the salon. **The platform refuses to give that access to the address of any Vylaura administrator**, so our staff cannot use these tools to let themselves in: they join a salon only when its own owner invites them. We use these tools only to open an account or at the salon's request, and both are recorded in the salon's audit log with the administrator's IP address. Creating or deactivating administrator accounts is not yet recorded in the audit log.

**Access to the underlying database** is a different matter and is not covered by that boundary. A small number of Vylaura engineers hold credentials that can read and change any record directly, which is unavoidable for a service that must be repaired and restored. **Direct database access is not recorded in the application's audit log.**

## 11. Personal Data Breach

If we become aware of a personal data breach affecting personal data we hold:

1. Where the incident falls within the categories set out in the **CERT-In Directions of 28 April 2022** - which are in force today - we will report it to **CERT-In within 6 hours** of becoming aware of it.
2. Where Vylaura is the **Data Fiduciary**, we will notify affected individuals and, once those provisions are in force, the **Data Protection Board of India** in the form and within the timeframe the DPDP Rules require. The DPDP Rules provide for intimation to affected Data Principals without delay and a detailed report to the Board within **72 hours** of becoming aware. **Those provisions are not yet in force**; we will comply from the date they are.
3. Where Vylaura is the **Data Processor** - that is, where the breach affects a salon's customer data - we will notify the affected **salon without undue delay and in any event within 24 hours** of becoming aware, and provide the information the salon needs to make its own notifications. The salon, as Data Fiduciary, makes those notifications.
4. We will co-operate with and provide reasonable information to affected salons throughout.

Report a suspected breach to **rama@vylaura.com** with the subject line **"DATA PRIVACY - URGENT"**.

---

## 12. Data Retention and Deletion

| Data | Retention | Basis |
|---|---|---|
| Active salon account and platform data | For the life of the account | Contract performance |
| Invoices, financial and accounting records | **8 financial years** from the end of the relevant financial year | Section 128(5), Companies Act 2013 |
| GST records | **72 months** from the due date of the relevant annual return | Section 36, CGST Act 2017 |
| Customer records (name, phone, gender, visit history) | **Retained for the life of the salon's account, or until the salon requests erasure.** No automatic time-based deletion is in effect - see the note below | Contract performance |
| Marketing consent | The current choice is kept on the customer record for the life of the account; every later change is kept in the audit log | Evidence of what was agreed, which Meta requires the sender to hold, and that a suppression request was honoured |
| WhatsApp message records | Retained for the life of the account. When a customer is erased, the number and the message text are removed from their records - see below | Delivery confirmation and dispute resolution |
| Google review and reply records | Retained for the life of the account, **including after a branch disconnects** | Avoiding duplicate replies; dashboard history |
| Staff attendance | Retained for the life of the account. A mark that is cleared is deleted | The salon's attendance records |
| Records of people who leave a salon, with or without a login | Deactivated, not deleted, and retained for the life of the account | Past bills and commission continue to show who did the work |
| Audit records, including IP addresses | **Currently retained indefinitely** - see the note below | Accountability and incident investigation |
| Records of acceptance of our Terms and this policy | Retained indefinitely. The database prevents them from being changed or deleted | Evidence of what was accepted |
| Backups | **No expiry is currently applied** - see below | Recovery |
| Server and application logs | Per our hosting providers' rotation | Security and debugging |
| Salon account data after termination | Available for export for **30 days**, then deleted from live systems within a further 30 days, except invoices, financial and GST records. **The platform has no automated account deletion; this is carried out by our engineers** | Contract |

### A note on retention periods, stated plainly

**Vylaura does not currently apply an automatic retention period to customer records.** The platform includes a retention mechanism, but it is deliberately switched off and no period is configured.

That is a considered decision, not an oversight. The DPDP Rules prescribe a fixed retention period only for specified large platforms - e-commerce entities and social media intermediaries with two crore or more registered users, and online gaming intermediaries with fifty lakh or more. **A salon business is not within any of those classes, and the law therefore prescribes no period for this kind of business.** Choosing a period requires advice on how long books of account must be kept and what each salon told its customers, and we will not encode a guess that would irreversibly erase real records.

Salons can erase any individual customer record at any time on request, and we act on erasure instructions as described in Section 13.

**These are known gaps we are not going to hide:** audit records including IP addresses have no expiry; logs follow our hosting providers' rotation rather than a policy we set; backups have no expiry; and Google reviews are kept after a branch disconnects. Each needs a retention decision.

### How erasure works

Erasing a customer **removes their identity and preserves the financial record**. Their name is replaced with "Erased customer", their phone number is overwritten, their visit and spend counters are reset, and they are removed from the customer list and from search. In the same step, the phone number and text of every WhatsApp message sent to them are removed; the record that a message was sent, and its delivery status, remain. The invoices, line items, tips and commission figures are left exactly as they were, because books of account must be retained under law that has nothing to do with data protection.

**What erasure does not yet remove:**

- the customer's gender, first and last visit dates, and the dates of their marketing consent, which stay on the erased record;
- membership records, which then show the customer as "Erased customer";
- the reason for the erasure and who requested it, which are kept in the audit log.

The fields that erasure overwrites cannot be restored from the platform. Only an older backup still holds them (see below).

**Nothing in the platform deletes a salon account.** An account can be suspended, and a branch can be archived and later restored, but neither deletes any data. Deletion after termination is carried out by our engineers, and invoices, financial and GST records are retained for the statutory periods above. A request to erase personal data is honoured to the extent it does not conflict with a statutory retention obligation.

**Backups.** Data deleted from live systems persists in backups taken before the deletion. **We do not currently operate a defined backup expiry policy**, which means a restore from an older backup could reinstate an erased record. This is a known limitation and an open item.

---

## 13. Your Rights

Under the DPDP Act, a Data Principal has the right to:

1. **Access** - obtain a summary of the personal data being processed and the processing activities undertaken.
2. **Correction, completion and updating** - have inaccurate or incomplete personal data corrected.
3. **Erasure** - have personal data erased, unless retention is required by law.
4. **Grievance redressal** - a readily available means of raising a grievance.
5. **Nomination** - nominate another individual to exercise these rights in the event of death or incapacity.

**These statutory rights are part of the tranche not yet in force.** We have built the mechanisms to honour them now rather than waiting.

**What exists today.** The platform provides:

- a **data export** for an individual customer - their profile, every bill with its line items, their memberships and their WhatsApp message history - to the salon's Owners and Super Owners. It does not yet include every field: tips, split-payment amounts, the staff who served them, and the date and source of a marketing opt-in are left out;
- **correction** of a customer's name, phone number and gender, by a Super Owner, Owner or Receptionist;
- **erasure**, as described in Section 12, by an Owner or Super Owner, who must give a reason;
- recording **consent to marketing, or its withdrawal**, by a Super Owner, Owner or Receptionist. The campaign system honours it unconditionally.

**Recording an opt-out is available in the dashboard, on the billing screen. Export, correction and erasure are currently available through our API but are not yet buttons in the dashboard.** A salon that needs one performed should contact us and we will carry it out on the salon's written instruction.

**How to exercise them.**

- **If you are a salon owner, manager or member of staff**, write to the Grievance Officer in Section 15. We will acknowledge within **7 days** and respond substantively within **30 days**.
- **If you are a customer of a salon that uses Vylaura**, your Data Fiduciary is the salon. Contact the salon directly. You may also write to us; we will forward your request to the salon within 3 working days and assist them in acting on it. **We will not act on a request about a salon's customer data without that salon's instruction**, because we are not entitled to and cannot verify your identity.

**If you are not satisfied with our response**, you may complain to the **Data Protection Board of India**, once its complaint mechanism is operational.

**Language.** This policy is published in English. We will provide it in **Hindi, Telugu, or any other language in the Eighth Schedule to the Constitution of India** on request to the Grievance Officer, at no cost.

---

## 14. Children's Data

This section describes a real limitation. Please read it rather than assuming it does not apply.

Vylaura is a business platform, and our direct users - salon owners, managers and staff - must be **18 or older**. We do not knowingly create accounts for anyone under 18.

Salons, however, serve customers of all ages, including children. Section 9 of the DPDP Act treats anyone under 18 as a child, requires **verifiable consent from a parent or lawful guardian** before processing a child's personal data, and **prohibits tracking, behavioural monitoring and advertising targeted at children**. Those provisions are not yet in force.

**What the platform can and cannot do, stated accurately:**

- **Vylaura collects no date of birth and no age, and has no field marking a customer as a minor.** The platform therefore **cannot identify** whether a customer is under 18, and **cannot automatically exclude minors from marketing.** An earlier version of this policy stated that customers flagged as minors are excluded from marketing and that the exclusion cannot be overridden. **No such flag exists.**
- **Anonymous billing is supported and is the appropriate route for a minor.** A bill can be generated with no customer record at all - except a bill that sells a membership, which must be attached to a customer record - and salons are instructed to use it where guardian consent has not been obtained.
- **A customer is not opted in to offers until staff record it (Section 5.3), so staff must not record an opt-in for a child unless a parent or guardian has agreed.** For a child added before this version took effect, who may have been recorded as opted in automatically, staff should record an opt-out unless a parent or guardian agreed. A parent or guardian can also withdraw consent at any time, in person or by replying STOP. These are controls a person exercises; **they are not an age check and we do not present them as one.**
- If we become aware that a child's personal data has been entered without valid guardian consent, we will notify the salon and, on instruction or after a reasonable period, erase it.

**Whether a salon serving a child - with the parent present, the parent's phone number on the record and the parent paying - is processing the child's personal data or the parent's is a question of law we are not qualified to answer.** Salons should take their own advice. Our contractual position is set out in the Terms of Service.

---

## 15. Grievance Officer and Contact

In accordance with Sections 8(9), 8(10) and 13 of the DPDP Act, and with the SPDI Rules while they remain in force:

**Grievance Officer**
Name: **Rama Pranav**
Designation: **CEO**
Email: **rama@vylaura.com**

Acknowledgement within **7 days**. Substantive response within **30 days**.

**General privacy enquiries:** contact@vylaura.com
**Company:** Rama Bhargav Industries Private Limited, CIN U15201TS2025PTC207028, registered office Flat 203, Mayukha Residency, Nagaram, Hyderabad-500083, Telangana, India.

---

## 16. Cookies and Browser Storage

The Vylaura web application uses **strictly necessary cookies only**: the session cookies that keep a signed-in user signed in, including a short-lived one used while signing in. They are set on vylaura.com by our sign-in system, which is provided by Supabase. These cannot be disabled without breaking the application.

The web application also keeps one item in your browser's local storage: which branch a Super Owner last selected, so the dashboard reopens on it.

**Our public website sets no cookies and loads no third-party scripts.** Its fonts are served from our own site, and it has no forms. Choosing "Open in Gmail" on a contact button opens Gmail only when you click it.

We do **not** use advertising cookies, analytics cookies, third-party tracking cookies, or cross-site tracking of any kind. If we introduce analytics in future, we will update this policy and obtain consent before setting any such cookie.

---

## 17. Changes to This Policy

We may update this policy. When we do:

- We will update the "Last Updated" date above.
- For **material changes** - a new category of personal data, a new purpose, a new sub-processor beginning to process personal data, **a currently inactive module becoming active**, or a change to your rights - we will notify salon account administrators by email at least **30 days** before the change takes effect.
- Previous versions are available on request from the Grievance Officer in Section 15.

Continued use after the effective date constitutes acceptance, except where applicable law requires fresh consent, in which case we will ask for it.

---

## 18. What Changed in Version 2

Version 2 corrects this policy to match how the software actually works. It adds no new collection and no new purpose. The main corrections:

- **WhatsApp** (not yet active): messages are sent from Vylaura's own number, not the salon's; bill messages include a Google review link where the branch has one, and are sent regardless of marketing choices; promotional campaigns reach the whole salon business; a new customer is not opted in until staff record that they agreed, while customers added earlier keep the opt-in recorded for them then; the most recent consent choice applies.
- **Data we hold**, now listed in full: staff attendance, tips, branch details and logos, who created or voided bills, records of terms acceptance, and Vylaura administrator accounts. Records that were described but do not exist - incorporation details and payment-gateway records - have been removed.
- **Google**: what Vylaura stores from Google Sign-In; Business Profile reviews are kept after disconnecting; replies to 4- and 5-star reviews are posted automatically unless the salon switches that off; how a branch's location is chosen.
- **Security and logs**: exactly what our logs record; the scope of the audit trail; how backups are stored; what Vylaura's administrators can and cannot do; and that direct database access is not audited.
- **Erasure and rights**: exactly which fields erasure removes, including from WhatsApp message records, and which it does not; who can use each rights tool, and what the customer export contains.
- **Browser storage**: the one local-storage item, and that our public website sets no cookies.

---

*This Privacy Policy is governed by the laws of India. It describes our practices and does not constitute a representation that Vylaura has been certified or audited against any standard or law.*
