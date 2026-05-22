# PostHog Setup Guide for Nimbus

## What is PostHog?

PostHog is a product analytics tool. It tells you how people actually use your app — which features they use, how often they record sessions, whether sync is working reliably, etc.

**How it's different from Sentry**: Sentry tells you when things *break*. PostHog tells you how things are *used*. Sentry catches errors; PostHog tracks intentional events like "user started a recording" or "user generated an MCP key".

**Why you need it**: Without analytics, you're guessing which features matter. PostHog shows you real data: are people actually using the task search? How long are recording sessions? Is sync failing silently for some users?

## How Nimbus Uses PostHog

Your app already has all the code written. Here's what it tracks:

### Events Tracked in the Main Process ([src/main/lib/analytics.ts](../../src/main/lib/analytics.ts))

| Event | When It Fires | What It Tells You |
|-------|--------------|-------------------|
| `app_launched` | App starts | How many daily active users, which OS/version |
| `recording_started` | User clicks Record | How often people record |
| `recording_stopped` | User stops recording | Session duration patterns |
| `ai_analysis_completed` | Gemini finishes analyzing | AI processing success rate and speed |
| `ai_session_end_completed` | Session summary generated | How well Prompt B works |
| `session_completed` | Full session lifecycle done | End-to-end success rate |
| `sync_batch_completed` | Cloud sync succeeds | Sync reliability |
| `sync_batch_failed` | Cloud sync fails | Sync problems to investigate |
| `mcp_key_generated` | User creates an API key | MCP adoption rate |
| `chat_message_sent` | User sends a chat message | Chat feature usage |

### Events Tracked in the UI ([src/renderer/hooks/useAnalytics.ts](../../src/renderer/hooks/useAnalytics.ts))

| Event | When It Fires | What It Tells You |
|-------|--------------|-------------------|
| `feature_used` | User navigates to a page | Which pages/features are popular |
| `search_performed` | User searches tasks | How often search is used |

### Privacy Protections Already Built In

- **Opt-in, not opt-out**: Analytics are OFF by default. Users must explicitly enable them in Settings.
- **No personal data**: User IDs are hashed (turned into random-looking strings) before being sent. No names, emails, screenshots, AI text, workflow names, app names, or URLs are ever included.
- **No automatic tracking**: PostHog can auto-track clicks, page views, and record sessions — all of that is turned off. Only the explicit events listed above are sent.
- **Memory-only storage**: PostHog doesn't persist cookies or localStorage in the app. When the app closes, the local PostHog state is gone.

**Currently disabled** because your `.env` file has no `POSTHOG_API_KEY`. Once you add it, events will start being tracked (only for users who opt in).

---

## Step-by-Step Setup

### Step 1: Create a PostHog Account

1. Go to [posthog.com](https://posthog.com) and click **"Get started - free"**
2. Sign up with your email or GitHub account
3. When asked about hosting region, choose **US** (your app is already configured to use `us.i.posthog.com`)

### Step 2: Create Your Project

1. After signing up, PostHog will ask you to set up your first project
2. Name it **`Nimbus Desktop`**
3. PostHog will show you an onboarding wizard with code snippets — you can skip all of this because the code is already written in your app

### Step 3: Get Your API Key

1. Click the **gear icon** (Settings) in the left sidebar
2. Go to **"Project settings"**
3. Look for **"Project API Key"** — it's a string that starts with `phc_`
4. Copy it

**What this key does**: It identifies which PostHog project to send events to. It's safe to have in your app — it can only *send* data, not read it. (It's similar to how Google Analytics has a public tracking ID.)

### Step 4: Add the API Key to Your App

Open your `.env` file and add at the bottom:

```
# ============================================================================
# POSTHOG (Product Analytics)
# ============================================================================

POSTHOG_API_KEY="your-posthog-project-key"
POSTHOG_HOST="https://us.i.posthog.com"
```

Restart the app (`npm run dev`) and you should see this in the console:

```
[Analytics] PostHog client initialized
```

### Step 5: Enable Analytics in the App

Remember: analytics are opt-in. Even with the API key configured, no events are sent until a user enables it.

1. Open the Nimbus app
2. Go to **Settings**
3. Find the analytics/telemetry toggle and turn it **on**
4. Now use the app normally — start a recording, navigate around, etc.

### Step 6: Verify Events Are Arriving

1. Go to your PostHog dashboard at [us.posthog.com](https://us.posthog.com)
2. Click **"Activity"** or **"Events"** in the left sidebar
3. You should see events appearing within a minute or two (PostHog batches events and sends them every 30 seconds)
4. Look for events like `app_launched` or `feature_used`

If you see events — PostHog is working.

---

## What You Can Do in the Dashboard

Once events start flowing, here are some useful things to set up:

### See Your Events (Events Tab)

Click **"Events"** in the sidebar. This shows a real-time feed of every event, who triggered it, and the properties attached to it. Good for verifying the integration works.

### Build a Dashboard

Click **"Dashboards"** > **"New dashboard"**. Some useful charts to create:

- **Daily Active Users**: Insight type "Trends", event `app_launched`, broken down by day
- **Recording Frequency**: Insight type "Trends", event `recording_started`, broken down by day
- **Feature Usage**: Insight type "Trends", event `feature_used`, broken down by `feature_name` property
- **Sync Reliability**: Insight type "Trends", compare `sync_batch_completed` vs `sync_batch_failed`
- **AI Success Rate**: Insight type "Trends", event `ai_analysis_completed`

### Create Funnels

Funnels show you where users drop off in a multi-step flow. Example:

`app_launched` → `recording_started` → `session_completed` → `mcp_key_generated`

This tells you: of people who launch the app, how many actually record? Of those, how many complete a session? Of those, how many set up MCP?

---

## Important Notes

- **Free tier**: PostHog's free plan includes 1 million events/month. With the limited set of events Nimbus tracks, you'd need thousands of very active users to approach this limit.
- **No action needed for the code**: All the PostHog integration code is already written and working. You only need to provide the API key.
- **EU hosting**: If you later need EU data residency, PostHog offers an EU region. You'd change `POSTHOG_HOST` to `https://eu.i.posthog.com` and create a new project on the EU instance.
- **The `POSTHOG_HOST` value**: This tells the PostHog SDK where to send data. `https://us.i.posthog.com` is PostHog's US ingestion endpoint. The `i` stands for "ingest". You should not need to change this.
- **Development**: In dev mode, if `POSTHOG_API_KEY` is empty, PostHog is completely disabled. No SDK is loaded, no network requests are made.
- **User identity**: The main process hashes the user's Supabase ID with SHA-256 before using it as the PostHog "distinct ID". This means you can see that "user abc123" did things, but you can't reverse it back to an email or name. This is intentional for privacy.
