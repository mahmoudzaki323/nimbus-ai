# COMPLETE
# Order: 2
# Depends on: Privacy policy must exist (Legal & Compliance task group)
# Parallel group: None at this order level in Observability

## Summary

Add opt-in product analytics to track feature usage, performance metrics, and error rates so the team can make data-driven product decisions.

## Why This Matters

Without analytics, every product decision is guesswork. The team cannot answer basic questions like:

- How many users actively record workflows each day?
- What is the average recording session length?
- What percentage of users use the chat feature vs. the MCP API?
- What is the sync success rate in production?
- Which features are underused and could be removed or improved?
- What is the real-world AI processing latency distribution?

Analytics are also critical for detecting regressions -- a sudden drop in recording starts or a spike in sync failures indicates a problem even before bug reports arrive.

## Current State

- **No analytics service is configured.** No references to PostHog, Mixpanel, Amplitude, Segment, or any telemetry SDK exist in the codebase (verified via search of `src/`).
- The only analytics-adjacent code is in generated Prisma runtime files (`src/generated/prisma/`), which is unrelated.
- No opt-in/opt-out toggle exists in Settings.
- No privacy policy documents analytics data collection (this is a hard dependency).
- The app does not check the macOS "Ask app not to track" or "Limit Ad Tracking" settings.

### Key files

| File | Relevance |
|------|-----------|
| `src/main/index.ts` | App lifecycle events (launch, quit) |
| `src/main/recording-control.ts` | Recording start/stop events |
| `src/main/sync/service.ts` | Sync success/failure metrics |
| `src/main/ai/session-ai.ts` | AI processing time, token usage |
| `src/renderer/stores/settings-store.ts` | Settings state; analytics toggle lives here |
| `src/renderer/components/settings/PrivacySettings.tsx` | UI for analytics consent toggle |
| `src/main/storage/database.ts` | Settings storage for consent flag |

## Steps

1. **Choose analytics provider: PostHog (recommended)**
   - Self-hostable (EU data residency possible, important for GDPR).
   - Privacy-friendly: supports anonymous events, no cross-site tracking.
   - Open-source core.
   - SDKs for both Node.js (main process) and browser (renderer).
   - Feature flags built in (useful for gradual rollouts).
   - Free tier: 1M events/month.

2. **Install PostHog SDKs**
   ```bash
   npm install posthog-node posthog-js
   ```
   - `posthog-node` for the main process (Node.js SDK).
   - `posthog-js` for the renderer process (browser SDK).

3. **Create analytics service for main process**
   Create `src/main/lib/analytics.ts`:
   - Initialize PostHog client with API key from `POSTHOG_API_KEY` env var.
   - Set `host` to PostHog cloud or self-hosted instance URL.
   - Create a `track(event, properties)` function that:
     - Checks the user consent flag (`analytics_enabled` from settings) before sending.
     - Checks the macOS "Ask app not to track" setting via `systemPreferences.isInvertedColorScheme()` -- actually, use `app.isAccessibilitySupportEnabled()` is not right. Instead, respect the app-level consent toggle only (macOS does not expose a global analytics opt-out API for desktop apps).
     - Uses a hashed user ID (SHA-256 of Supabase user ID) as the distinct ID for anonymity.
     - Includes default properties: `app_version`, `os_version`, `electron_version`, `stage`.
   - Create a `shutdown()` function that flushes pending events.

4. **Create analytics hook for renderer**
   Create `src/renderer/hooks/useAnalytics.ts`:
   - Initialize `posthog-js` in the renderer with the same API key.
   - Disable autocapture, session recording, and heatmaps (privacy-first).
   - Only send explicitly tracked events.
   - Read consent state from the settings store.

5. **Add consent toggle to Settings**
   In `src/renderer/components/settings/PrivacySettings.tsx`:
   - Add a "Product Analytics" subsection.
   - Toggle: "Help improve Nimbus by sharing anonymous usage data".
   - Description below toggle: "We collect anonymous data about feature usage and performance. No screenshot content, AI analyses, or personal data is ever included. You can change this at any time."
   - Default: OFF (opt-in, not opt-out). User must actively enable.
   - Store as `analytics_enabled` boolean in settings.

6. **Add the settings field to the database**
   In `src/main/storage/database.ts`, add `analytics_enabled` to the settings table schema (default: `0` / false).

7. **Instrument key events**

   | Event Name | Trigger | Properties |
   |-----------|---------|------------|
   | `app_launched` | App ready | `version`, `os`, `is_first_launch` |
   | `recording_started` | User starts recording | `trigger` (manual/tray/shortcut) |
   | `recording_stopped` | User stops recording | `duration_seconds`, `capture_count` |
   | `session_completed` | Prompt B finishes | `task_count`, `platform_count`, `duration_seconds` |
   | `sync_batch_completed` | Sync batch succeeds | `capture_count`, `duration_ms` |
   | `sync_batch_failed` | Sync batch fails | `error_type`, `retry_count` |
   | `ai_analysis_completed` | Prompt A completes | `latency_ms`, `tokens_used`, `confidence` |
   | `ai_session_end_completed` | Prompt B completes | `latency_ms`, `task_count` |
   | `chat_message_sent` | User sends chat message | `has_workflow_context` (boolean) |
   | `mcp_key_generated` | User generates API key | (none) |
   | `feature_used` | Various UI interactions | `feature_name` (settings, privacy, chat, workflows, etc.) |
   | `search_performed` | User searches workflows | `result_count` |

   **NEVER include**: screenshot data, AI analysis text, workflow names, app names, URLs, or any content that could identify what the user was doing.

8. **Add PostHog project API key to environment**
   - Add `POSTHOG_API_KEY` and `POSTHOG_HOST` to `.env.example`.
   - Embed at build time via electron-vite define.
   - Use a separate PostHog project for dev vs. production.

9. **Test the integration**
   - Enable analytics in Settings.
   - Perform a recording session, check PostHog dashboard for events.
   - Disable analytics, perform another session, verify NO events appear.
   - Check that no PII or content data appears in any event properties.

## Verification

- [ ] `posthog-node` and `posthog-js` appear in `package.json`.
- [ ] Analytics toggle exists in Settings > Privacy.
- [ ] Default state is OFF (opt-in).
- [ ] Enabling the toggle starts sending events to PostHog.
- [ ] Disabling the toggle immediately stops all event sending.
- [ ] All 11+ key events appear in PostHog after a full recording cycle with analytics enabled.
- [ ] No event contains PII, screenshot data, AI text, workflow names, or URL content.
- [ ] Distinct ID is a hash, not the raw user ID or email.
- [ ] Events include `app_version` and `os_version` as default properties.
- [ ] PostHog dashboard shows real-time events within seconds of the action.
- [ ] App startup time is not noticeably affected by analytics initialization (< 100ms overhead).

## Estimated Effort

6-8 hours (SDK setup: 1h, consent UI: 1h, main process instrumentation: 2-3h, renderer instrumentation: 1-2h, testing + verification: 1h).

## Implementation Status

**Status: COMPLETE**

### What was done

1. **PostHog SDKs installed** (`posthog-node` ^4.14.0, `posthog-js` ^1.236.0) -- packages are in `node_modules`.

2. **Main process analytics service** -- `src/main/lib/analytics.ts`
   - Lazy-loads `posthog-node` to avoid startup cost
   - SHA-256 hashed Supabase user ID as distinct ID
   - Default properties: `app_version`, `os_version`, `electron_version`, `node_version`, `stage`
   - Consent check via `getSetting('analytics_enabled')` on every `trackEvent()` call
   - No-op when `POSTHOG_API_KEY` is missing
   - `initAnalytics()`, `trackEvent()`, `clearAnalyticsIdentity()`, `shutdownAnalytics()` exports

3. **Renderer analytics hook** -- `src/renderer/hooks/useAnalytics.ts`
   - Lazy-loads `posthog-js` with privacy-first config: `autocapture: false`, `disable_session_recording: true`, `enable_heatmaps: false`, `persistence: 'memory'`, `opt_out_capturing_by_default: true`
   - `useAnalytics()` hook returns `{ track }` that checks `analyticsEnabled` from settings store
   - Syncs opt-in/opt-out state with PostHog when toggle changes

4. **Consent toggle** -- `src/renderer/components/settings/PrivacySettings.tsx`
   - Switch in Diagnostics card: "Help improve Nimbus by sharing anonymous usage data"
   - Description explains what is collected and that no PII is included
   - Default OFF (opt-in)

5. **Settings storage** -- `analytics_enabled` boolean added to:
   - `src/main/storage/types.ts` (LocalSettings interface + DEFAULT_LOCAL_SETTINGS)
   - `src/main/storage/database.ts` (initDefaultSettings, getLocalSettings, updateLocalSettings)
   - `src/preload/index.d.ts` (LocalSettings interface)
   - `src/renderer/stores/settings-store.ts` (SettingsState, SettingsActions, usePrivacySettings)

6. **All 12 events instrumented**:

   | Event | File | Status |
   |-------|------|--------|
   | `app_launched` | `src/main/index.ts` | Done |
   | `recording_started` | `src/main/recording-control.ts` | Done |
   | `recording_stopped` | `src/main/recording-control.ts` | Done |
   | `session_completed` | `src/main/ai/session-ai.ts` | Done |
   | `sync_batch_completed` | `src/main/sync/service.ts` | Done |
   | `sync_batch_failed` | `src/main/sync/service.ts` | Done |
   | `ai_analysis_completed` | `src/main/ai/session-ai.ts` | Done |
   | `ai_session_end_completed` | `src/main/ai/session-ai.ts` | Done |
   | `chat_message_sent` | `src/main/chat/ipc.ts` | Done |
   | `mcp_key_generated` | `src/main/ipc-handlers.ts` | Done |
   | `feature_used` | `src/renderer/components/layout/AppSidebar.tsx` | Done -- tracks page navigation on route change |
   | `search_performed` | `src/renderer/components/tasks/TaskFilters.tsx` | Done -- debounced 1s, includes `result_count` |

7. **Environment variables** -- `POSTHOG_API_KEY` and `POSTHOG_HOST` added to:
   - `.env.example`
   - `electron.vite.config.ts` (renderer `define` section injects as `VITE_POSTHOG_API_KEY` / `VITE_POSTHOG_HOST`)

### Remaining to activate
- Create PostHog project and add API key to `.env` (operational, not code)
- Privacy policy must be published before enabling analytics toggle for users (dependency on Legal & Compliance task group)
