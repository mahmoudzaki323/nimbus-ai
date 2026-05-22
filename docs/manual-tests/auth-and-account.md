# Auth & Account — Manual Tests

> When to use: After changes to `src/main/auth/`, `src/renderer/components/auth/`,
> `src/renderer/stores/auth-store.ts`, `src/renderer/stores/subscription-store.ts`,
> `src/renderer/components/settings/AccountSettings.tsx`,
> `src/renderer/components/settings/IntegrationsSettings.tsx`,
> `src/renderer/components/settings/ApiKeyDisplay.tsx`,
> `backend/src/handlers/api-keys/`, `backend/src/handlers/subscriptions/`,
> or `backend/src/handlers/users/`.

## Sign Up & Verification

- [ ] **Sign up with a new email and password** — Verify a verification email is sent and the UI prompts for the code.
- [ ] **Enter the verification code** — Verify the account is confirmed and you are signed in.
- [ ] **Try signing up with an already-registered email** — Verify an error message is shown.
- [ ] **Try signing up with a weak password** — Verify the requirements checklist shows unmet items and submission is blocked.

## Sign In

- [ ] **Sign in with valid email and password** — Verify you are taken to the Dashboard and your email appears in Settings > Account.
- [ ] **Sign in with incorrect password** — Verify an error message is shown.
- [ ] **Sign in with Google** — Click Google sign-in, complete the OAuth flow, and verify you are signed in when the deep link returns to the app.

## Password & Email Management

- [ ] **Change password via Settings > Account** — Enter current password and new password. Verify success and that signing out/in works with the new password.
- [ ] **Use Forgot Password from the sign-in screen** — Enter email, verify a reset code is sent, enter the code and new password, and verify you can sign in.
- [ ] **Change email via Settings > Account** — Enter current password and new email. Verify the change flow completes.

## Sign Out

- [ ] **Sign out via Settings > Account** — Click sign out and verify you are returned to the sign-in screen with no retained session data.

## API Key Management

- [ ] **Go to Settings > Integrations** — Verify the MCP section is shown.
- [ ] **Generate a new API key** — Click generate and verify a key is displayed. Copy it and verify it copies to clipboard.
- [ ] **Use the API key to make an MCP request** — Configure it in Claude Desktop or call the API directly. Verify the request succeeds.
- [ ] **Revoke an API key** — Click revoke and verify the key no longer works for MCP requests.

## Subscription

- [ ] **Check subscription status in Settings > Account** — Verify your current plan (free/pro) and usage are displayed.
- [ ] **Upgrade to Pro (if testing billing)** — Click upgrade, complete Stripe checkout, and verify the plan status updates.
- [ ] **Open billing portal** — Click the billing link and verify it opens Stripe's portal in the browser.
