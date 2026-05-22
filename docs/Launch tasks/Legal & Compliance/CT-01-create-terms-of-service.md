# Order: 1
# Depends on: None
# Parallel group: CT-01-create-privacy-policy, CT-01-choose-and-add-license, CT-01-gdpr-ccpa-compliance, CT-01-data-processing-disclosure, CT-01-third-party-data-processors

## Summary
Draft, publish, and integrate Terms of Service governing use of the Nimbus application and cloud services.

## Why This Matters
Without Terms of Service, there is no legal agreement defining acceptable use, liability limits, or dispute resolution between Nimbus and its users. For a screen recording application, this is especially critical because:
- Users could record third parties without consent and claim Nimbus enabled it.
- AI-generated analyses could be inaccurate, and without disclaimers, Nimbus could face liability for decisions made based on faulty AI output.
- Without account termination rights, abusive users cannot be removed.
- Without service availability disclaimers, any downtime could create breach-of-contract claims.
- App store distribution typically requires published ToS.

## Current State
- No Terms of Service exist anywhere in the project.
- No legal agreements are presented during signup or onboarding.
- The app allows recording of any visible screen content without restriction.
- AI analyses are presented without accuracy disclaimers.
- MCP API allows third-party AI agents to query user data with no usage terms.

## Steps

1. **Draft Terms of Service** covering these sections:

   **Acceptance of Terms**
   - Users must agree before using the app
   - Minimum age requirement (13+ or 16+ depending on jurisdiction)

   **Description of Service**
   - Screen recording, AI analysis, cloud sync, MCP API access
   - Service is provided "as-is" with no uptime guarantees

   **Acceptable Use**
   - Users are responsible for complying with local recording/surveillance laws
   - Users must not record others without their consent where required by law
   - Users must not use the service for illegal surveillance or monitoring
   - Users must not attempt to reverse-engineer AI processing
   - Users must not abuse API rate limits or attempt unauthorized access

   **User Data and Ownership**
   - Users retain ownership of their captured screenshots and data
   - Nimbus is granted a limited license to process data for providing the service
   - AI-generated analyses are derived works -- clarify ownership

   **AI-Generated Content Disclaimers**
   - AI analyses may be inaccurate, incomplete, or misleading
   - Users should not rely solely on AI output for critical decisions
   - Nimbus is not liable for actions taken based on AI analyses

   **Account Termination**
   - Nimbus reserves the right to terminate accounts violating terms
   - Users can delete their account and data at any time
   - Data deletion process and timeline

   **Liability Limitations**
   - Maximum liability capped (e.g., amount paid in last 12 months)
   - No liability for data loss, service interruption, or AI inaccuracies
   - No liability for user's violation of local recording laws

   **Intellectual Property**
   - Nimbus app and code ownership
   - Open-source component attributions (if applicable)

   **Service Modifications**
   - Nimbus may modify features, pricing, or terms with notice
   - Material changes require user re-acceptance

   **Dispute Resolution**
   - Governing law jurisdiction
   - Arbitration vs. court proceedings
   - Class action waiver (if applicable)

   **MCP API Terms**
   - API access is subject to rate limits
   - API keys are user's responsibility to secure
   - Third-party AI agents accessing data do so under user's authorization

2. **Have the ToS reviewed by legal counsel** -- same counsel reviewing the privacy policy ideally, for consistency.

3. **Host the ToS at a public URL** (e.g., `https://nimbus.app/terms`).

4. **Integrate into the app:**
   - Require explicit acceptance during signup (checkbox or "I agree" button)
   - Link in Settings page
   - Link in onboarding flow
   - Link in app footer / About section

5. **Implement a ToS acceptance tracking mechanism** -- store the date and version of ToS each user accepted (useful for proving agreement and for re-consent when terms change).

## Key Decisions Required
- Hire legal counsel or draft in-house? (Legal counsel strongly recommended.)
- What jurisdiction governs the terms? (Company incorporation state/country.)
- Arbitration or court litigation for disputes?
- Class action waiver -- include or not? (Enforceability varies by jurisdiction.)
- Minimum user age: 13 (COPPA threshold) or 16 (GDPR threshold for some EU countries)?
- Is the MCP API covered under the same ToS, or does it need a separate API agreement?
- Pricing/payment terms -- are there paid tiers to address, or is the service free at launch?
- Who owns AI-generated analyses -- the user, Nimbus, or shared?

## Verification
- [ ] Terms of Service document exists and is reviewed by legal counsel
- [ ] ToS is hosted at a publicly accessible URL
- [ ] Signup flow requires explicit ToS acceptance before account creation
- [ ] ToS acceptance date and version are stored per user
- [ ] ToS is linked from: settings page, onboarding flow, app store listing
- [ ] ToS covers: acceptable use, liability limits, AI disclaimers, termination, data ownership
- [ ] ToS addresses screen recording legality responsibilities
- [ ] ToS addresses MCP API usage terms
- [ ] ToS update process is documented (how to notify users, require re-acceptance)

## Estimated Effort
2-4 weeks (1-2 weeks drafting, 1 week legal review, 1 week integration)
