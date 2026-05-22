# Order: 1
# Depends on: None
# Parallel group: CT-01-create-terms-of-service, CT-01-choose-and-add-license, CT-01-gdpr-ccpa-compliance, CT-01-data-processing-disclosure, CT-01-third-party-data-processors

## Summary
Draft, publish, and integrate a comprehensive privacy policy covering screen capture, AI processing, cloud sync, and MCP API data access.

## Why This Matters
Launching without a privacy policy violates GDPR (fines up to 4% of annual revenue or EUR 20M), CCPA, and app store requirements. Screen recording apps face heightened scrutiny because captures may contain passwords, financial data, private messages, and other sensitive PII. Users must understand exactly what happens with their data before granting screen recording permission. Without a published policy, the app is also ineligible for distribution on most platforms.

## Current State
- No privacy policy exists anywhere in the project (no file, no hosted URL, no in-app link).
- The app currently captures full-screen screenshots, sends them to xAI Grok API, syncs compressed WebP images to AWS S3, stores metadata in PostgreSQL via Supabase, and exposes all data through MCP API endpoints.
- A privacy filter exists (blocks password managers, banking URLs, private browsing) but is not documented for users.
- Data retention is configurable (30-365 days) but users are not informed of defaults.

## Steps

1. **Inventory all data collection** -- Document every piece of data the app collects:
   - Screen captures (PNG converted to WebP, stored locally then synced to S3)
   - Window titles, app bundle IDs, URLs of active browser tabs
   - Mouse click and keypress events (event type and timestamp, not keystrokes)
   - AI-generated analyses (understanding text, confidence scores, task breakdowns)
   - Text embeddings of task and platform descriptions (sent to OpenAI)
   - User account data (email, auth tokens via Supabase)
   - Device info (OS version, screen resolution)
   - MCP API query logs

2. **Document all third-party services that touch user data:**
   - **Supabase** -- Auth (email, password hashes) + PostgreSQL (metadata, AI analyses)
   - **AWS S3** -- Compressed screenshot storage (us-east region)
   - **xAI (Grok API)** -- Screen captures sent for AI image analysis
   - **Google (Gemini API)** -- Screen captures sent if Gemini is selected as AI provider
   - **OpenAI** -- Task/platform text descriptions sent for embedding generation
   - **OpenSearch** (AWS) -- Full-text search indexing of metadata

3. **Draft the privacy policy** covering:
   - What data is collected and why (screen captures, metadata, AI analyses)
   - How data is processed (local capture, AI analysis via third-party API, cloud sync)
   - Where data is stored (local SQLite, AWS S3, Supabase PostgreSQL)
   - Who has access (user only, via authenticated API; no employee access without explicit policy)
   - Data retention periods (default 30 days local cleanup, configurable 30-365 days cloud)
   - User rights: access, correction, deletion, data export, opt-out of AI processing
   - AI processing disclosure: screenshots leave the device and are sent to xAI/Google
   - Privacy filter: what is auto-blocked and what users can customize
   - MCP API: how AI agents can access user data (only with user-generated API keys)
   - Children's privacy (COPPA -- app is not intended for under-13)
   - Cookie/tracking policy (none currently, but document this)
   - Policy change notification process

4. **Have the policy reviewed by legal counsel** familiar with:
   - GDPR (EU data protection)
   - CCPA (California consumer privacy)
   - Screen recording / surveillance software regulations
   - AI data processing requirements

5. **Host the privacy policy at a public URL** (e.g., `https://nimbus.app/privacy` or equivalent).

6. **Integrate into the app:**
   - Link in onboarding flow (before first recording)
   - Link in Settings page
   - Link in signup/login flow
   - Link in "About" section
   - Include in app store listing metadata

7. **Set up a process for updating the policy** when features change, and notifying existing users of material changes.

## Key Decisions Required
- Hire legal counsel or draft in-house? (Legal counsel strongly recommended for screen recording apps.)
- What is the legal basis for processing under GDPR? (Likely "legitimate interest" or "consent" -- counsel should advise.)
- Should users be required to explicitly consent to the privacy policy, or is "by using the app you agree" sufficient? (GDPR may require explicit consent for screen capture.)
- What is the minimum data retention period to offer? (Currently 30 days.)
- Should there be a separate policy for the MCP API / developer access?
- Where will the policy be hosted? (Own domain, GitHub Pages, legal hosting service?)

## Verification
- [ ] Privacy policy document exists and is reviewed by legal counsel
- [ ] Policy is hosted at a publicly accessible URL
- [ ] Policy URL is linked from: onboarding flow, settings page, signup flow, app store listing
- [ ] Policy accurately describes all data collection, processing, storage, and third-party sharing
- [ ] Policy covers GDPR rights (access, rectification, erasure, portability, objection)
- [ ] Policy covers CCPA rights (know, delete, opt-out)
- [ ] Policy discloses AI processing of screenshots by third-party providers
- [ ] Policy update process is documented

## Estimated Effort
2-4 weeks (1-2 weeks drafting, 1 week legal review, 1 week integration and hosting)
