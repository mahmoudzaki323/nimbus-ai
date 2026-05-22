# Order: 1
# Depends on: None
# Parallel group: CT-01-setup-production-environment, CT-01-setup-database-backups

## Summary

CT (Creator Task) -- Configure Google OAuth authentication through Supabase. Requires access to the Google Cloud Console and Supabase Dashboard. The code changes (Google sign-in button, IPC handlers, OAuth callback) are already implemented — this task covers the external service configuration needed to make it work.

## Why This Matters

Google sign-in is a major friction reducer for onboarding. Many users expect OAuth and will abandon a product that only offers email/password. The code is wired up and ready — it just needs the Google + Supabase configuration to start working.

## Current State

- `signInWithGoogle()` is implemented in `src/main/auth/supabase-service.ts` — calls `supabase.auth.signInWithOAuth({ provider: 'google' })` with `skipBrowserRedirect: true`
- Deep link handler for `nimbus://auth/callback` is registered and working in `src/main/auth/oauth-handler.ts`
- The `nimbus://` protocol is registered as default protocol client in both dev and production
- IPC handler `auth:sign-in-with-google` is registered in `src/main/auth/ipc-handlers.ts`
- "Continue with Google" button is present on: Login page, Register page, and Onboarding account step
- The OAuth error channel (`auth:oauth-error`) broadcasts to all renderer windows if the callback fails
- **Missing**: No Google OAuth Client ID exists, and the Google provider is not enabled in Supabase

### Key files

| File | Relevance |
|------|-----------|
| `src/main/auth/supabase-service.ts` | `signInWithGoogle()` and `handleOAuthCallback()` implementations |
| `src/main/auth/oauth-handler.ts` | Deep link handler, protocol registration, browser OAuth flow |
| `src/main/auth/ipc-handlers.ts` | IPC handler for `auth:sign-in-with-google` |
| `src/shared/config/auth.ts` | `authConfig.redirectUrl` — the deep link URL used for OAuth callback |
| `src/renderer/components/auth/GoogleSignInButton.tsx` | The UI button component |

## Steps

### Part A: Create Google OAuth Credentials

1. **Go to the Google Cloud Console**
   - Open [https://console.cloud.google.com/](https://console.cloud.google.com/)
   - Select your project (or create a new one for Nimbus)

2. **Configure the OAuth Consent Screen**
   - Navigate to **APIs & Services > OAuth consent screen**
   - Choose **External** user type (unless you only want Google Workspace users)
   - Fill in the required fields:
     - **App name**: `Nimbus`
     - **User support email**: your support email (e.g., `support@nimbusai.cloud`)
     - **App logo**: upload the Nimbus logo (optional but recommended)
     - **App domain**: your website URL (e.g., `https://nimbusai.cloud`)
     - **Authorized domains**: add `nimbusai.cloud` and `supabase.co`
     - **Developer contact email**: your email
   - Click **Save and Continue**
   - On the **Scopes** page, add these scopes:
     - `email`
     - `profile`
     - `openid`
   - Click **Save and Continue**
   - On the **Test users** page — skip this for now (you'll publish the app later)
   - Click **Save and Continue**, then **Back to Dashboard**

3. **Create an OAuth 2.0 Client ID**
   - Navigate to **APIs & Services > Credentials**
   - Click **+ CREATE CREDENTIALS > OAuth client ID**
   - Application type: **Web application**
   - Name: `Nimbus Supabase Auth` (or any descriptive name)
   - **Authorized JavaScript origins**: leave blank (not needed for server-side flow)
   - **Authorized redirect URIs**: add exactly this URL:
     ```
     https://[PROJECT-REF].supabase.co/auth/v1/callback
     ```
     This is your Supabase project URL + `/auth/v1/callback`. Supabase acts as the OAuth intermediary — Google redirects to Supabase first, then Supabase redirects to your app's `nimbus://auth/callback` deep link.
   - Click **Create**

4. **Copy the credentials**
   - A dialog will show your **Client ID** and **Client Secret**
   - Copy both — you'll need them in the next step
   - The Client ID looks like: `123456789-abcdef.apps.googleusercontent.com`
   - The Client Secret looks like: `GOCSPX-abcdef123456`

### Part B: Enable Google Provider in Supabase

5. **Open the Supabase Dashboard**
   - Go to [https://supabase.com/dashboard](https://supabase.com/dashboard)
   - Select your Nimbus project

6. **Enable the Google provider**
   - Navigate to **Authentication > Providers**
   - Find **Google** in the list of providers
   - Toggle it **ON** (enabled)
   - Paste the **Client ID** from step 4 into the "Client ID" field
   - Paste the **Client Secret** from step 4 into the "Client Secret" field
   - Click **Save**

### Part C: Add the Deep Link Redirect URL

7. **Configure the redirect URL**
   - In the Supabase Dashboard, navigate to **Authentication > URL Configuration**
   - Under **Redirect URLs**, click **Add URL**
   - Add this exact URL:
     ```
     nimbus://auth/callback
     ```
     This is the deep link that Supabase will redirect to after Google authentication completes. Electron's protocol handler catches this URL and extracts the access/refresh tokens from the URL fragment.
   - Click **Save**

8. **Verify the Site URL is set**
   - On the same **URL Configuration** page, check the **Site URL** field
   - This should be set to your app's landing page or a placeholder (e.g., `https://nimbusai.cloud`)
   - The Site URL is used as the default redirect if no `redirectTo` is specified — your code always specifies `nimbus://auth/callback`, so this is just a safety net

### Part D: Publish the OAuth App (for production)

9. **Publish the OAuth consent screen** (required for public access)
   - Go back to **Google Cloud Console > APIs & Services > OAuth consent screen**
   - Your app is in **Testing** mode by default — only test users you manually add can sign in
   - To allow any Google user to sign in, click **PUBLISH APP**
   - Google may require a review if you're requesting sensitive scopes — the basic `email`, `profile`, `openid` scopes typically don't require review and are approved instantly
   - After publishing, the status should change to **In production**

   > **Note**: You can skip this step during development. In Testing mode, you can add up to 100 test users by email on the OAuth consent screen page. This is useful for QA before going public.

## How the Flow Works (for reference)

Once configured, this is what happens when a user clicks "Continue with Google":

1. Renderer calls `window.api.auth.signInWithGoogle()`
2. Main process calls `supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: 'nimbus://auth/callback', skipBrowserRedirect: true } })`
3. Supabase returns an OAuth URL (e.g., `https://[PROJECT-REF].supabase.co/auth/v1/authorize?provider=google&redirect_to=nimbus://auth/callback`)
4. Main process opens this URL in the system browser via `shell.openExternal()`
5. User sees the Google consent screen, selects their account, and approves
6. Google redirects to Supabase's callback URL (`https://[PROJECT-REF].supabase.co/auth/v1/callback`)
7. Supabase creates/finds the user, generates access + refresh tokens
8. Supabase redirects to `nimbus://auth/callback#access_token=XXX&refresh_token=YYY`
9. macOS catches the `nimbus://` URL via `app.on('open-url')` (Windows/Linux via `app.on('second-instance')`)
10. `handleDeepLink()` in `oauth-handler.ts` extracts tokens from the URL hash
11. `handleOAuthCallback()` calls `supabase.auth.setSession()` with the tokens
12. Session is stored via `storeSession()` (encrypted with safeStorage)
13. `auth:state-changed` is broadcast to all renderer windows
14. The auth store picks up the event, calls `checkAuth()`, and the user is logged in

## Verification

- [ ] Google OAuth consent screen is configured with app name, support email, and scopes (email, profile, openid)
- [ ] OAuth 2.0 Client ID exists with the correct Supabase callback URL as an authorized redirect URI
- [ ] Google provider is enabled in Supabase with the correct Client ID and Client Secret
- [ ] `nimbus://auth/callback` is listed in Supabase's redirect URLs
- [ ] Clicking "Continue with Google" in the app opens the system browser to the Google consent screen
- [ ] After granting consent, the browser redirects back to the app and the user is authenticated
- [ ] The user's email appears in the Supabase Auth > Users table
- [ ] Signing out and signing back in with Google works without re-prompting for consent (unless `prompt: 'consent'` is added)
- [ ] OAuth consent screen is published (for production) or test users are added (for development)

## Estimated Effort

1-2 hours (Google Cloud Console setup: 30min, Supabase configuration: 15min, testing the full flow: 30-60min).
