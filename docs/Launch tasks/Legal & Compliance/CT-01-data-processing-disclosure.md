# Order: 1
# Depends on: None
# Parallel group: CT-01-create-privacy-policy, CT-01-create-terms-of-service, CT-01-choose-and-add-license, CT-01-gdpr-ccpa-compliance, CT-01-third-party-data-processors

## Summary
Add clear, prominent disclosures throughout the app informing users that their screen content is sent to third-party AI services for processing, before any recording begins.

## Why This Matters
Nimbus sends full-screen screenshots to external AI providers (xAI Grok, optionally Google Gemini) and text descriptions to OpenAI for embeddings. Users may reasonably expect a "screen recorder" to store data locally or on Nimbus servers only -- not that their screen content is sent to AI companies for analysis. Failing to disclose this clearly creates:

- **Legal risk**: GDPR requires informed consent before processing. Sending screenshots to third-party AI without clear disclosure violates transparency principles (Art. 13). FTC has taken enforcement action against companies with inadequate AI data use disclosures.
- **Trust risk**: If users discover after the fact that their screens were sent to xAI/Google, it destroys trust and generates negative press. Screen recording apps are already viewed with suspicion.
- **Regulatory risk**: AI-specific regulations (EU AI Act, state-level US AI laws) increasingly require disclosure when AI processes personal data.
- **Competitive risk**: Transparent competitors will be preferred by privacy-conscious users and enterprises.

## Current State
- **No disclosure exists** before recording that screenshots are sent to AI providers.
- The app captures screenshots and sends them to xAI's Grok API (or Google Gemini) for analysis. This happens on the desktop process, but images leave the user's machine and travel to third-party servers.
- Text descriptions of tasks and platforms are sent to OpenAI's embedding API for vector search functionality.
- The settings page has an AI-related section but does not clearly state that data leaves the device.
- The onboarding flow does not mention AI processing of screen content.
- There is no way for users to see which AI provider is currently active or to disable AI processing while continuing to record.

## Steps

1. **Add disclosure to the onboarding flow:**
   - Before the user completes setup, show a dedicated screen explaining:
     - "Nimbus sends screenshots of your screen to AI services for analysis"
     - Name the specific providers: xAI (Grok), Google (Gemini), OpenAI (embeddings)
     - Explain what the AI does: "Analyzes your screen to understand what tasks you're performing"
     - Explain what data is sent: "Full screenshots of your active screen, compressed as images"
     - Link to the full privacy policy
   - Require explicit acknowledgment (button click, not just scrolling past)

2. **Add disclosure before the first recording:**
   - When the user clicks "Start Recording" for the first time, show a confirmation dialog:
     - "Screen captures will be analyzed by [current AI provider]. Your screen content will be sent to their servers."
     - "You can change AI settings or disable AI processing in Settings."
     - Checkbox: "I understand that my screen content will be sent to third-party AI services"
     - This only needs to appear once (store acknowledgment), but should reappear if the user switches AI providers

3. **Add disclosure in Settings (AI section):**
   - Clearly label the current AI provider and state: "Screenshots are sent to [provider name] for analysis"
   - Show the provider's privacy policy link (xAI, Google, OpenAI)
   - Add a brief explanation: "AI processing happens on your device's network connection. Images are sent to [provider] and are subject to their data retention policies."

4. **Consider adding an "AI off" recording mode:**
   - Allow users to record without AI processing (captures only, no analysis)
   - This addresses users who want the recording/playback but not the AI features
   - If implemented, clearly label the difference in the UI

5. **Add a visible AI processing indicator during recording:**
   - When a screenshot is being sent to the AI, show a subtle indicator in the floating recorder panel
   - This reinforces that data is leaving the device in real-time

6. **Document AI data flows for the privacy policy:**
   - Provide the privacy policy draft (CT-01-create-privacy-policy) with exact details:
     - xAI Grok API: receives full WebP screenshots, API endpoint `https://api.x.ai/v1`
     - Google Gemini: receives full screenshots if selected as provider
     - OpenAI: receives text descriptions only (task names, platform descriptions) for embedding generation, no screenshots
     - What each provider does with the data (reference their published data policies)

7. **Add in-app AI provider details page:**
   - Accessible from Settings
   - Lists each AI service used, what data is sent, and links to their privacy/data policies:
     - xAI: https://x.ai/legal/privacy-policy
     - Google AI: https://ai.google.dev/terms
     - OpenAI: https://openai.com/policies/privacy-policy

## Key Decisions Required
- Should AI processing be opt-in (user explicitly enables) or opt-out (enabled by default with disclosure)? Opt-in is safer legally but may reduce feature adoption.
- Should users be able to disable AI entirely while still recording? If so, what features are lost? (No task detection, no workflow summaries, no MCP queryable insights.)
- Should the disclosure name specific companies (xAI, Google, OpenAI) or use generic language ("third-party AI providers")? Specific names are more transparent but require updating when providers change.
- Should the first-recording disclosure be a blocking dialog or a dismissible banner? Blocking is safer for compliance.
- Should there be a per-session disclosure or is a one-time acknowledgment sufficient?

## Verification
- [ ] Onboarding flow includes a dedicated AI processing disclosure screen
- [ ] Disclosure names specific AI providers and explains what data is sent
- [ ] User must explicitly acknowledge the disclosure (not just scroll past)
- [ ] First recording shows confirmation dialog mentioning AI processing
- [ ] Settings page clearly shows current AI provider and states data leaves the device
- [ ] Links to each AI provider's privacy policy are present in settings
- [ ] Privacy policy includes detailed AI processing section (coordinate with CT-01-create-privacy-policy)
- [ ] Disclosure reappears if user switches AI providers
- [ ] (Optional) "AI off" recording mode is available or decision to not offer it is documented
- [ ] Legal counsel has reviewed all disclosure language

## Estimated Effort
1-2 weeks for disclosure UI implementation. Legal review of disclosure language: 2-3 days (can run in parallel with privacy policy review). Decision on "AI off" mode: 1 day discussion + 3-5 days implementation if approved.
