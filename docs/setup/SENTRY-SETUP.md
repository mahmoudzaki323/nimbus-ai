# Sentry Setup Guide for Nimbus

## What is Sentry?

Sentry is a crash reporting service. When your app crashes or hits an unexpected error — whether on your machine or a user's — Sentry catches it and sends you a report with the exact error message, stack trace (which line of code broke), and environment details (OS version, app version, etc.).

**Why you need it**: Without Sentry, if a user's app crashes, you'd have no idea it happened unless they manually tell you. Sentry makes crashes visible so you can fix them before more users are affected.

## How Nimbus Uses Sentry

Your app already has all the code written. Here's what it does:

1. **Main process** ([src/main/sentry.ts](../../src/main/sentry.ts)): Catches any crash in the Electron backend (capture engine, AI service, sync, etc.)
2. **Renderer process** ([src/renderer/main.tsx](../../src/renderer/main.tsx)): Catches any crash in the React UI. Shows users a "Something went wrong" screen with a reload button instead of a white screen.
3. **Source maps** ([electron.vite.config.ts](../../electron.vite.config.ts)): During production builds, uploads "source maps" to Sentry so that error stack traces show your original TypeScript code instead of minified gibberish.

**Privacy protections already built in**:
- File paths are stripped (so `/Users/john/Desktop/Nimbus/src/main/foo.ts` becomes `src/main/foo.ts`)
- Users can opt out via the `error_reporting_enabled` setting in the app
- No crash data is sent if the user turns this off

**Currently disabled** because your `.env` file has no `SENTRY_DSN` value. Once you add it, crashes will start being reported automatically.

---

## Step-by-Step Setup

### Step 1: Create a Sentry Account

1. Go to [sentry.io](https://sentry.io) and click **"Start for Free"**
2. Sign up with your email or GitHub account
3. You'll be asked to create an **organization** — this is just a container for your projects. Use something like `nimbus-app` or your company name.

### Step 2: Create an Electron Project

1. After signing up, Sentry will ask you to create your first project
2. Choose **"Electron"** as the platform (search for it if needed)
3. Name the project **`nimbus-desktop`**
4. Set the **alert frequency** to whatever you prefer (the default "Alert me on every new issue" is fine to start)
5. Click **"Create Project"**

### Step 3: Get Your DSN

A DSN (Data Source Name) is essentially the address where your app sends crash reports. It's a URL that looks like `https://abc123@o456.ingest.us.sentry.io/789`.

1. After creating the project, Sentry shows you a setup page with a DSN
2. Copy the DSN value
3. If you missed it, go to: **Settings** (gear icon) > **Projects** > **nimbus-desktop** > **Client Keys (DSN)** in the left sidebar

### Step 4: Add the DSN to Your App

Open your `.env` file and add at the bottom:

```
# ============================================================================
# SENTRY (Crash Reporting)
# ============================================================================

SENTRY_DSN="https://your-dsn-here@o123.ingest.us.sentry.io/456"
```

That's it for basic crash reporting. Restart the app (`npm run dev`) and you should see this in the console:

```
[Sentry] Crash reporting initialized
```

### Step 5: Test That It Works

1. Run the app with `npm run dev`
2. Open the Electron DevTools (View > Toggle Developer Tools, or Cmd+Option+I)
3. In the console, type: `throw new Error("Test Sentry error")`
4. Wait about 30 seconds, then check your Sentry dashboard at [sentry.io](https://sentry.io)
5. You should see a new issue titled "Test Sentry error"

If you see it — Sentry is working.

### Step 6: Set Up Source Maps (For Production Builds Only)

Source maps let Sentry show you the original TypeScript code in error reports instead of the compiled JavaScript. This step is only needed for production/distribution builds, not during development.

1. Go to **Settings** > **Auth Tokens** at [sentry.io/settings/auth-tokens/](https://sentry.io/settings/auth-tokens/)
2. Click **"Create New Token"**
3. Give it a name like `nimbus-ci-builds`
4. Under scopes, make sure **`project:releases`** and **`org:read`** are checked
5. Click **"Create Token"** and copy it

Now add these to your `.env` file (or your CI/CD environment variables):

```
SENTRY_AUTH_TOKEN="your-sentry-auth-token"
SENTRY_ORG="your-org-slug"
SENTRY_PROJECT="nimbus-desktop"
```

**Where to find your org slug**: It's in the URL when you're on the Sentry dashboard. If the URL is `https://nimbus-app.sentry.io/`, your org slug is `nimbus-app`.

When you now run `npm run build`, source maps will be automatically uploaded to Sentry and then deleted from your build output (so users don't get them).

---

## What You'll See in the Dashboard

Once set up, Sentry will show you:

- **Issues**: Each unique error grouped together, with how many times it happened and how many users it affected
- **Stack traces**: The exact line of code that caused the error, in your original TypeScript (if source maps are uploaded)
- **Environment info**: App version, OS, Electron version
- **Timeline**: When the error first appeared and when it was last seen

## Important Notes

- **Free tier**: Sentry's free plan includes 5,000 errors/month, which is plenty for early-stage apps
- **No action needed for the code**: All the Sentry integration code is already written and working. You only need to provide the DSN.
- **User consent**: Users can disable crash reporting in the app settings. When disabled, the `beforeSend` hook in `sentry.ts` returns `null`, which tells Sentry to drop the event.
- **Development**: In dev mode, if `SENTRY_DSN` is empty, Sentry is completely disabled and you won't see any Sentry-related noise in the console.
