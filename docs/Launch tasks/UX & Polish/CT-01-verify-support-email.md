# Order: 1
# Depends on: None (but must be done before launch)
# Parallel group: 01-verify-onboarding-permissions-flow, 01-loading-empty-states-audit, 01-keyboard-shortcut-discoverability, 01-password-strength-indicator

## Summary
CT -- Verify ownership of the nimbusai.cloud domain, set up functional email inboxes for support@nimbusai.cloud and security@nimbusai.cloud, and update the app if using a different domain.

## Why This Matters
The app currently hardcodes `support@nimbusai.cloud` in the Account Settings UI (`src/renderer/components/settings/AccountSettings.tsx:288`). The MCP server package.json also references `support@nimbusai.cloud` (`packages/mcp-server/package.json:5`). If this email does not exist, user support requests disappear into a void. Additionally, `SECURITY.md` (from Documentation task `01-create-security-md.md`) will reference `security@nimbusai.cloud` for vulnerability reports. Both addresses must be functional before launch.

## Current State

**Email references in codebase:**
- `src/renderer/components/settings/AccountSettings.tsx:288` -- displays `support@nimbusai.cloud` as a clickable link in the About section
- `packages/mcp-server/package.json:5` -- `"author": "Nimbus <support@nimbusai.cloud>"`
- `packages/mcp-server/package.json:14` -- `"bugs": { "url": "https://github.com/nimbus-app/nimbus/issues" }`
- `packages/mcp-server/package.json:12` -- `"homepage": "https://nimbusai.cloud/docs/mcp"`

**Domain references:**
- `nimbusai.cloud` is referenced as the domain in multiple places
- `https://github.com/nimbus-app/nimbus` is referenced as the repository URL

**Unknown:**
- Whether `nimbusai.cloud` domain is owned/registered
- Whether email infrastructure (MX records, mailbox, forwarding) is configured
- Whether the GitHub org `nimbus-app` exists

## Steps

1. **Verify domain ownership:**
   - Confirm `nimbusai.cloud` is registered and owned by the project team.
   - If NOT owned, decide on an alternative domain (e.g., `getnimbusai.cloud`, `nimbus-app.com`) and update ALL references in the codebase.
   - Search the codebase for all instances: `grep -r "nimbusai.cloud" --include="*.ts" --include="*.tsx" --include="*.json" --include="*.md"` (excluding node_modules).

2. **Set up email addresses:**
   - Configure MX records for the domain if not already done.
   - Create or configure two inboxes:
     - `support@nimbusai.cloud` -- for user support requests
     - `security@nimbusai.cloud` -- for security vulnerability reports (referenced by SECURITY.md)
   - Options: full mailbox (e.g., Google Workspace, Fastmail), email forwarding to a personal/team inbox, or a service like HelpScout/Freshdesk.

3. **Set up auto-reply for support:**
   - Configure an auto-reply for `support@nimbusai.cloud` acknowledging receipt: "Thanks for contacting Nimbus support. We'll get back to you within 48 hours."
   - This prevents users from thinking their email was lost.

4. **Test email delivery:**
   - Send a test email to `support@nimbusai.cloud` from an external account (Gmail, etc.).
   - Verify it arrives in the target inbox.
   - Send a test email to `security@nimbusai.cloud` and verify receipt.
   - Verify the auto-reply is received by the sender.

5. **Verify the app's support link works:**
   - In the running app, go to Settings -> Account -> About section.
   - Click the `support@nimbusai.cloud` link (line 288 of AccountSettings.tsx).
   - Verify: it either opens the default email client with a pre-filled "To" field, or copies the email to clipboard with a toast notification.
   - Note: Currently the button has no `onClick` handler or `href` -- this may need to be wired up as `<a href="mailto:support@nimbusai.cloud">` or equivalent.

6. **If the domain is different from nimbusai.cloud, update all references:**
   - `src/renderer/components/settings/AccountSettings.tsx:288`
   - `packages/mcp-server/package.json:5,12`
   - `SECURITY.md` (once created)
   - `README.md` (once created)
   - Any other files found in step 1

## Verification
1. Sending an email to `support@nimbusai.cloud` results in delivery to a monitored inbox.
2. Sending an email to `security@nimbusai.cloud` results in delivery to a monitored inbox.
3. Auto-reply is received within seconds of sending to `support@nimbusai.cloud`.
4. The support email link in the app's Account Settings is functional (opens mail client or copies email).
5. All domain/email references in the codebase are consistent and point to the correct domain.

## Estimated Effort
1-2 hours (domain/DNS verification: 30 min, email setup: 30-60 min, testing: 30 min, codebase updates if needed: 30 min).
