# Order: 1
# Depends on: None
# Parallel group: CT-01-create-privacy-policy, CT-01-create-terms-of-service, CT-01-choose-and-add-license, CT-01-gdpr-ccpa-compliance, CT-01-data-processing-disclosure

## Summary
Inventory all third-party services that process user data, ensure Data Processing Agreements (DPAs) are in place with each, and document sub-processor relationships for legal compliance.

## Why This Matters
Under GDPR, the data controller (Nimbus) is responsible for ensuring all data processors have adequate protections. If a third-party processor mishandles user data, Nimbus is jointly liable. Without DPAs:

- **GDPR Art. 28**: Processing by a processor must be governed by a contract (DPA). Failure to have DPAs is a direct regulatory violation, regardless of whether a breach occurs.
- **Liability**: If xAI, AWS, or Supabase experiences a data breach affecting Nimbus user data, without a DPA Nimbus has no contractual recourse and bears full liability.
- **Enterprise customers**: Organizations evaluating Nimbus will require proof that DPAs are in place with all sub-processors. This is a standard procurement requirement.
- **Insurance**: Cyber insurance policies may require documented processor agreements.

## Current State
- **No DPA audit has been conducted.** It is unknown whether existing service agreements include adequate data processing terms.
- **No sub-processor list is published.** Users have no visibility into which companies process their data.
- The following services are in active use and process user data:

### Current Third-Party Data Processors

| Service | Provider | Data Processed | Data Type |
|---------|----------|---------------|-----------|
| **Supabase Auth** | Supabase Inc. | Email addresses, password hashes, auth tokens, session data | PII (authentication) |
| **Supabase PostgreSQL** | Supabase Inc. (hosted on AWS) | Workflow metadata, AI analysis text, task/step/platform data, user profiles, API keys (hashed) | PII + behavioral data |
| **AWS S3** | Amazon Web Services | Compressed screenshots (WebP images of user's entire screen) | Highly sensitive PII (visual content) |
| **xAI Grok API** | xAI Corp. | Full screenshots sent as base64-encoded images for AI analysis | Highly sensitive PII (visual content) |
| **Google Gemini API** | Google LLC | Full screenshots sent for AI analysis (if Gemini is selected as provider) | Highly sensitive PII (visual content) |
| **OpenAI API** | OpenAI Inc. | Task descriptions, platform descriptions, workflow summaries (text only, no images) | Behavioral metadata |
| **OpenSearch** | Amazon Web Services | Indexed text of analyses, task names, platform names (no screenshots) | Behavioral metadata |

### Notes on Data Sensitivity
- **Screenshots are the most sensitive data.** They may contain: passwords being typed, private messages, financial data, medical records, personal photos, confidential business documents, or any other content visible on screen.
- Screenshots are sent to xAI/Google in near-real-time during recording (every AI analysis cycle).
- Screenshots are stored persistently on S3 until retention period expires.
- Text data (analyses, task descriptions) is derived from screenshots and may contain sensitive details extracted by AI.

## Steps

1. **Create a comprehensive processor inventory:**
   - For each service, document:
     - Legal entity name and jurisdiction
     - What specific user data they process
     - Purpose of processing
     - Where data is stored (geographic region)
     - Their data retention policy
     - Their security certifications (SOC 2, ISO 27001, etc.)
     - Whether they use sub-processors (and who those are)

2. **Review each provider's existing DPA/terms:**

   **Supabase:**
   - Check if Supabase's standard Terms of Service include DPA provisions
   - Supabase publishes a DPA at https://supabase.com/legal/dpa -- review and execute if not already done
   - Verify Supabase's sub-processor list (they use AWS, Cloudflare, etc.)

   **AWS (S3 + OpenSearch):**
   - AWS offers a GDPR DPA as part of the AWS Customer Agreement
   - Review the AWS Data Processing Addendum: https://aws.amazon.com/compliance/gdpr-center/
   - Ensure the AWS account has accepted the DPA (available in AWS Artifact)
   - Note which AWS regions are used and ensure they align with data residency requirements

   **xAI:**
   - Review xAI's API Terms of Service for data processing provisions
   - Check xAI's published data retention policy for API inputs (do they retain screenshots?)
   - If xAI does not offer a standard DPA, request one or evaluate whether their terms provide adequate GDPR Art. 28 protections
   - This is the most critical DPA because xAI receives the most sensitive data (full screenshots)

   **Google (Gemini API):**
   - Review Google Cloud's Data Processing Terms
   - Google offers a DPA for Cloud/API services: https://cloud.google.com/terms/data-processing-addendum
   - Verify whether Gemini API inputs are used for model training (critical for user privacy)
   - Check Google's data retention policy for API inputs

   **OpenAI:**
   - Review OpenAI's API Data Usage Policy
   - OpenAI's API terms state they do not use API inputs for training (as of their current policy)
   - Check if OpenAI offers a formal DPA for API customers
   - Verify data retention period for API inputs

3. **Execute DPAs where needed:**
   - For providers with self-serve DPAs (AWS, Supabase, Google), accept/sign them
   - For providers without standard DPAs (potentially xAI, OpenAI), either:
     - Request a custom DPA
     - Document that their existing terms provide equivalent protections
     - Evaluate whether their terms are sufficient for GDPR compliance (legal counsel should advise)

4. **Assess each provider's data retention for API inputs:**
   - xAI: Do they store the screenshots after analysis? For how long?
   - Google Gemini: Are API inputs retained? Used for training?
   - OpenAI: How long are embedding API inputs retained?
   - Document these policies and include in the privacy policy

5. **Create a published sub-processor list:**
   - Required by GDPR for transparency
   - Include: provider name, purpose, data categories, location
   - Publish at a stable URL (e.g., `https://nimbus.app/sub-processors`)
   - Include a mechanism for users to be notified when sub-processors change

6. **Add sub-processor information to the privacy policy:**
   - Coordinate with CT-01-create-privacy-policy
   - List all processors and their purposes
   - Include links to each processor's privacy policy

7. **Establish a sub-processor change management process:**
   - When adding a new third-party service that processes user data:
     - Verify DPA is in place
     - Update sub-processor list
     - Update privacy policy
     - Notify users (GDPR may require advance notice)
   - When an existing processor changes their terms:
     - Review changes for compliance impact
     - Update documentation if needed

8. **Review AI provider training data policies:**
   - Confirm that xAI does NOT use Nimbus user screenshots to train Grok models
   - Confirm that Google does NOT use Nimbus user screenshots to train Gemini models
   - Confirm that OpenAI does NOT use Nimbus user text to train GPT models
   - If any provider DOES use API inputs for training, this must be prominently disclosed to users and may require additional consent

## Key Decisions Required
- Is xAI's current API terms sufficient as a DPA, or must a formal DPA be negotiated? (Legal counsel must evaluate.)
- If a provider (e.g., xAI) refuses to sign a DPA or their terms are inadequate, is the risk acceptable? What is the fallback? (Alternative AI provider, or accept and document the risk.)
- Should Nimbus commit to only using AI providers that do not train on API inputs? (Strong privacy stance, but limits provider options.)
- If providers change their data policies (e.g., start training on inputs), what is the response plan?
- Should the sub-processor list be published proactively, or only provided on request?
- Is a Data Processing Impact Assessment needed specifically for the xAI integration given it receives full screenshots? (Likely yes -- coordinate with CT-01-gdpr-ccpa-compliance DPIA.)

## Verification
- [ ] Complete inventory of all third-party data processors exists as a documented list
- [ ] DPA status verified for each processor:
  - [ ] Supabase: DPA executed or confirmed adequate
  - [ ] AWS: Data Processing Addendum accepted in AWS Artifact
  - [ ] xAI: DPA or equivalent terms reviewed and confirmed by legal counsel
  - [ ] Google: Data Processing Terms accepted (if Gemini is offered)
  - [ ] OpenAI: DPA or equivalent terms reviewed and confirmed
- [ ] Each provider's data retention policy for API inputs is documented
- [ ] Each provider's training data policy is confirmed (no training on Nimbus user data)
- [ ] Sub-processor list is published at a stable URL
- [ ] Privacy policy includes all processors and their purposes
- [ ] Sub-processor change management process is documented
- [ ] Legal counsel has reviewed the overall processor landscape and confirmed GDPR Art. 28 compliance

## Estimated Effort
2-3 weeks. Inventory and DPA review: 1 week. Executing DPAs (self-serve ones are quick; custom negotiations can take weeks): 1-2 weeks. Documentation and publication: 2-3 days. Legal counsel involvement throughout: 3-5 hours total. If custom DPA negotiation is needed with xAI or OpenAI, add 2-4 weeks for that process.
