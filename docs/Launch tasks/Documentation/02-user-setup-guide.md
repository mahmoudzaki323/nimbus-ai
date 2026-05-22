# Order: 2
# Depends on: Build & Distribution tasks completed (signed DMG exists), CT-01-setup-apple-developer-account
# Parallel group: 02-mcp-setup-documentation, 02-troubleshooting-guide

## Summary
Create a user-facing setup guide that walks non-technical users from download to first recording to MCP integration.

## Why This Matters
No user-facing setup guide exists. The app requires two macOS system permissions (Screen Recording and Accessibility) that must be granted manually in System Settings, plus account creation, and optionally MCP configuration. Without clear documentation, users will get stuck at permissions (the most common drop-off point for screen capture apps on macOS), never complete setup, and never see value from the product.

## Current State

**Onboarding flow exists in-app:**
- `src/renderer/components/onboarding/OnboardingDialog.tsx` -- orchestrates the flow
- `src/renderer/components/onboarding/WelcomeStep.tsx` -- welcome screen
- `src/renderer/components/onboarding/PermissionsStep.tsx` -- requests Screen Recording + Accessibility
- `src/renderer/components/onboarding/PrivacyStep.tsx` -- explains privacy controls
- `src/renderer/components/onboarding/PrivacyQuestionsStep.tsx` -- privacy preferences
- `src/renderer/components/onboarding/AccountStep.tsx` -- account creation (email + Google OAuth)
- `src/renderer/components/onboarding/ReadyStep.tsx` -- final "you're ready" screen
- `src/renderer/components/onboarding/PermissionCard.tsx` -- individual permission card UI

**Permissions required:**
- Screen Recording: captures screen content
- Accessibility: detects clicks, keypresses, window switches

**No external documentation:**
- No `docs/SETUP-GUIDE.md`
- No website setup page
- No FAQ

## Steps

1. **Create `/Users/mahmoudabouzeid/Desktop/Nimbus/docs/SETUP-GUIDE.md`** targeting non-technical users.

2. **Download & Install** section:
   - System requirements: macOS 13 (Ventura) or later, Apple Silicon or Intel Mac
   - Download the DMG from [placeholder URL]
   - Open the DMG, drag Nimbus to Applications
   - First launch: if macOS shows "Nimbus can't be opened because Apple cannot check it for malicious software" (Gatekeeper), explain the workaround: right-click -> Open -> Open. Note: this only applies if notarization is not yet complete.
   - Include expected screenshots or describe what the user should see at each step

3. **Grant Permissions** section (the critical step):
   - **Screen Recording permission:**
     - Nimbus will prompt you to grant Screen Recording access
     - Click "Open System Settings" (or manually: System Settings -> Privacy & Security -> Screen Recording)
     - Toggle Nimbus ON
     - You may need to restart Nimbus after granting this permission
   - **Accessibility permission:**
     - Nimbus will prompt you to grant Accessibility access
     - Click "Open System Settings" (or manually: System Settings -> Privacy & Security -> Accessibility)
     - Toggle Nimbus ON
   - Explain WHY each permission is needed in plain language:
     - Screen Recording: "So Nimbus can see what's on your screen and capture screenshots"
     - Accessibility: "So Nimbus can detect when you click, type, or switch between apps to capture at the right moments"
   - Note: If you skip these, the app cannot record. You can grant them later in System Settings.

4. **Create Your Account** section:
   - On first launch, the onboarding wizard will guide you through account creation
   - Option 1: Sign up with email and password
   - Option 2: Sign in with Google
   - Your account syncs recordings across sessions and enables MCP access for AI agents

5. **Privacy Settings** section:
   - During onboarding, you can configure privacy preferences
   - You can always change these later in Settings -> Privacy
   - Blocked apps: apps that are never captured (password managers are auto-blocked)
   - Blocked URLs: URL patterns that are never captured (banking, healthcare sites are auto-blocked)
   - Private browsing: never captured automatically

6. **Your First Recording** section:
   - Click the "Start Recording" button on the Dashboard, or press Cmd+Shift+R
   - Do some work for at least 30 seconds (so AI analysis can run)
   - Notice the floating recorder panel in the bottom-right corner showing recording status
   - After 30 seconds, the AI will start analyzing what you're doing (visible in the floating panel)
   - When done, click "Stop Recording" or press Cmd+Shift+R again
   - Nimbus will process your session and extract tasks, platforms, and steps
   - View your results on the Dashboard or Workflows page

7. **Viewing Your Data** section:
   - Dashboard: overview of recent recordings and tasks
   - Workflows: list of all recording sessions with details
   - Chat: ask questions about your recorded workflows using natural language

8. **Setting Up MCP for Claude Desktop** section:
   - Brief explanation: MCP lets Claude Desktop access your Nimbus task memory
   - Link to `docs/MCP-SETUP.md` for full instructions
   - Quick summary: generate API key in Settings -> Account, configure Claude Desktop config, restart Claude

9. **Getting Help** section:
   - Link to `docs/TROUBLESHOOTING.md`
   - Support email: support@nimbusai.cloud
   - Common first-time issues: permissions not granted, black screen capture, app won't start

## Verification
1. `/Users/mahmoudabouzeid/Desktop/Nimbus/docs/SETUP-GUIDE.md` exists and renders correctly.
2. A non-technical user can follow the guide from download to first completed recording without external help.
3. Permission grant instructions match the actual macOS UI (test on macOS 13+ and macOS 26 if available).
4. All links to other docs are valid.
5. No jargon or developer-only terms without explanation.

## Estimated Effort
2-3 hours (including testing each step on a clean macOS user account, capturing or describing screenshots).
