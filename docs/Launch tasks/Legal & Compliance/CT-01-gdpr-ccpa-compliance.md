# Order: 1
# Depends on: None
# Parallel group: CT-01-create-privacy-policy, CT-01-create-terms-of-service, CT-01-choose-and-add-license, CT-01-data-processing-disclosure, CT-01-third-party-data-processors

## Summary
Review and ensure compliance with GDPR (EU) and CCPA (California) data protection regulations across all data flows in Nimbus.

## Why This Matters
Nimbus captures screenshots of everything on a user's screen, processes them through third-party AI APIs, and stores them on US-based cloud infrastructure. This creates significant regulatory exposure:

- **GDPR**: Fines up to EUR 20 million or 4% of global annual revenue (whichever is higher). Screen captures almost certainly contain personal data (names, emails, messages, photos of people). Transferring this data from EU to US requires specific legal mechanisms (SCCs, adequacy decisions).
- **CCPA**: Fines up to $7,500 per intentional violation. California residents have the right to know what data is collected, request deletion, and opt out of data "sale." Sharing data with AI providers could be construed as "sale" under broad CCPA definitions.
- **App store rejection**: Both Apple and Google require privacy compliance disclosures. Non-compliance can result in removal.
- **User trust**: Screen recording apps are inherently sensitive. Demonstrable compliance is a competitive advantage.

## Current State

**What exists:**
- Account deletion endpoint exists in the backend (`DELETE /users/{id}`) -- but completeness across all services is unverified
- Data retention is configurable (30-365 days) in settings
- Local-only toggle exists (can disable cloud sync)
- Privacy filter blocks password managers, banking URLs, private browsing
- Captures table has `sync_status` tracking

**What is missing or unverified:**
- No consent mechanism for data collection (recording starts without explicit GDPR consent)
- No data export feature (GDPR right to portability)
- No verification that account deletion removes data from ALL services (S3 objects, PostgreSQL rows, OpenSearch indices, Supabase auth records, local SQLite)
- No cross-border data transfer mechanism documented (EU users' screenshots going to US-based S3/xAI)
- No Data Protection Impact Assessment (DPIA)
- No data processing records (GDPR Art. 30)
- No data breach notification process
- No DPO (Data Protection Officer) designation
- No cookie consent (if web properties exist)
- No CCPA "Do Not Sell" mechanism

## Steps

### GDPR Compliance

1. **Determine legal basis for processing (Art. 6):**
   - Screen capture + AI analysis: Likely requires explicit consent (Art. 6(1)(a)) given the sensitivity
   - Account data: Contractual necessity (Art. 6(1)(b))
   - Analytics (if any): Legitimate interest (Art. 6(1)(f))
   - Consult legal counsel on which basis applies to each data category

2. **Implement consent mechanism:**
   - Add a clear, granular consent dialog before first recording
   - Consent must be: freely given, specific, informed, unambiguous (Art. 7)
   - Users must be able to withdraw consent as easily as they gave it
   - Record consent: timestamp, version of terms consented to, specific consents given

3. **Review transparency requirements (Art. 13/14):**
   - Users must be told: who the controller is, purposes of processing, recipients/categories of recipients, transfer to third countries, retention period, their rights
   - This information should be in the privacy policy AND summarized in-app

4. **Implement Right of Access (Art. 15):**
   - Users must be able to request all data held about them
   - Response within 30 days
   - Consider: in-app "Download my data" feature

5. **Implement Right to Erasure (Art. 17):**
   - Verify existing account deletion removes data from ALL stores:
     - Local SQLite database (captures, workflows, analyses, questions, sync_queue, settings, task_sessions)
     - AWS S3 (all screenshot objects for the user)
     - PostgreSQL via Supabase (all rows across all tables: User, Workflow, Capture, Analysis, Task, TaskExecution, Step, Platform, Question, ApiKey)
     - OpenSearch indices (all indexed documents for the user)
     - Supabase Auth (user record)
   - Deletion must be complete within 30 days
   - Consider a "deletion confirmation" email/notification

6. **Implement Right to Data Portability (Art. 20):**
   - Users must be able to export their data in a machine-readable format (JSON, CSV)
   - Should include: captures metadata, AI analyses, tasks, workflows, platform data
   - Screenshots should be exportable (zip of WebP files)

7. **Address cross-border transfers:**
   - User data flows: EU user's device --> xAI API (US) --> AWS S3 (US) --> Supabase/PostgreSQL (US)
   - Need Standard Contractual Clauses (SCCs) with each processor, OR
   - Rely on EU-US Data Privacy Framework (if xAI, AWS, Supabase are certified)
   - Document the legal mechanism used for each transfer
   - Consider offering EU-region data storage option

8. **Conduct Data Protection Impact Assessment (DPIA) (Art. 35):**
   - Required when processing is "likely to result in a high risk" -- screen recording qualifies
   - Document: processing description, necessity assessment, risk assessment, mitigation measures
   - Legal counsel or a DPA consultant should assist

9. **Create Records of Processing Activities (Art. 30):**
   - Document all processing activities, categories of data, purposes, recipients, transfers, retention periods
   - Must be available to supervisory authority on request

10. **Establish data breach notification process (Art. 33/34):**
    - Notify supervisory authority within 72 hours of becoming aware of a breach
    - Notify affected users "without undue delay" if high risk
    - Document the process, assign responsibility, create templates

### CCPA Compliance

11. **Implement "Right to Know" (CCPA 1798.100):**
    - Users can request categories and specific pieces of personal information collected
    - Must disclose: categories collected, sources, business purpose, third parties shared with
    - Response within 45 days

12. **Verify "Right to Delete" (CCPA 1798.105):**
    - Same as GDPR erasure -- ensure completeness across all services (see step 5)

13. **Assess "Do Not Sell" requirements (CCPA 1798.120):**
    - Determine if sharing data with xAI/OpenAI constitutes "sale" under CCPA's broad definition
    - If yes: add "Do Not Sell My Personal Information" link
    - If data sharing is only for "business purposes" with processors: document this, ensure contracts are in place

14. **Add required CCPA disclosures:**
    - "At collection" notice: what categories are collected and purposes
    - Right to opt out of sale (if applicable)
    - Financial incentive notice (if offering different service tiers)

### General

15. **Appoint responsibility for privacy compliance:**
    - Determine if a DPO is required (GDPR Art. 37 -- likely yes for large-scale monitoring)
    - At minimum, designate an internal privacy lead
    - Set up a privacy contact email (e.g., privacy@nimbus.app)

16. **Create an internal data handling policy:**
    - Who can access production data and under what circumstances
    - Logging of data access
    - Employee training on data handling

## Key Decisions Required
- What is the legal basis for processing screen captures under GDPR? (Consent vs. legitimate interest -- counsel must advise.)
- Is a DPO required? If so, internal or external?
- Will EU-region data storage be offered, or will all data be stored in US with SCCs?
- Does sharing screenshots with xAI/Google/OpenAI constitute "sale" under CCPA?
- Should the app require explicit opt-in consent before ANY recording (stricter but safer), or is a notice-and-continue model acceptable?
- What machine-readable format for data export? (JSON recommended for structured data, ZIP of images for screenshots.)
- Is a DPIA conducted internally or by an external consultant?

## Verification
- [ ] Legal basis for each category of data processing is documented and approved by counsel
- [ ] Consent mechanism implemented: granular, withdrawable, recorded with timestamps
- [ ] Right to Access: users can request and receive all their data within 30 days
- [ ] Right to Erasure: account deletion verified to remove data from ALL services (SQLite, S3, PostgreSQL, OpenSearch, Supabase Auth)
- [ ] Right to Portability: data export feature exists producing machine-readable output
- [ ] Cross-border transfers: legal mechanism documented for each EU-to-US data flow (SCCs or DPF)
- [ ] DPIA completed and documented
- [ ] Records of Processing Activities (Art. 30) created
- [ ] Data breach notification process documented with templates and assigned responsibilities
- [ ] CCPA "Right to Know" process documented
- [ ] CCPA "Do Not Sell" assessment completed; mechanism added if required
- [ ] Privacy lead or DPO designated
- [ ] Internal data handling policy created

## Estimated Effort
4-8 weeks total. DPIA alone: 1-2 weeks. Consent UI implementation: 1 week. Data export feature: 1-2 weeks. Deletion verification and fixes: 1 week. Legal counsel review: ongoing throughout. This is the highest-effort legal task and should start immediately.
