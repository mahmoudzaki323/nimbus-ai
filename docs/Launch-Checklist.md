# Nimbus Launch Checklist

> Full codebase audit — 2026-02-16. Updated: 2026-02-16. Scope: friends-only launch.
> The core product works. Production environment is live. What remains is code signing and polish.

---

## Critical Blockers

These must be resolved before any public release. Shipping without any one of these creates legal, financial, or distribution risk that cannot be worked around post-launch.

### ~~1. Legal Documents~~ DEFERRED

**Status: DEFERRED — friends-only launch, not public release**

Proprietary LICENSE file at repo root (copyright 2024-2026, all rights reserved). Legal documents (Privacy Policy, ToS, AI disclosure) needed before any public/App Store release but not required for private distribution to friends.

---

### ~~2. Backend Build~~ FIXED

**Status: FIXED (2026-02-16)**

Removed stale `export * from './config.js'` from `backend/src/handlers/index.ts` (referenced deleted file) and resolved `stripe` type resolution (stale `node_modules`). `npm run build`, `npm run typecheck`, and all 180 tests pass.

---

### ~~3. Production Environment~~ DONE

**Status: FULLY CONFIGURED (verified 2026-02-16)**

- Custom domain `api.nimbusai.cloud` live and resolving to API Gateway endpoint
- ACM SSL certificate issued (valid until March 2027), in use
- `https://api.nimbusai.cloud/health` returns 200
- CloudFront CDN deployed and active at `d[distribution-id].cloudfront.net` with OAC for S3, lifecycle rules, gzip+brotli compression
- `CLOUDFRONT_URL` set in `.env.production` pointing to the live distribution
- SSM Parameter Store values confirmed in `/nimbus/prod/`: `gemini-api-key`, `grok-api-key`, `openai-embeddings-api-key`, `stripe-secret-key`, `stripe-webhook-secret`
- Lambda IAM policy grants `ssm:GetParameter` on `/nimbus/{stage}/*`
- S3 bucket `nimbus-captures-[environment-id]` configured with versioning, encryption, lifecycle rules (30d → STANDARD_IA, 90d → GLACIER_IR)
- Terraform modules defined for VPC, S3, CloudFront, RDS, SQS, Lambda, API Gateway, Cognito, Secrets Manager (in `infrastructure/terraform/`)
- CI/CD (`backend-deploy.yml`) uses separate GitHub secrets per environment (`STAGING_*`, `PROD_*`)

**Note:** Dev and prod share the same Supabase project — acceptable for friends-only launch.

---

### 4. Code Signing & Notarization

**Status: INTENTIONALLY DEFERRED (scaffolding ready, workaround documented)**

**What IS configured:**
- `desktop-release.yml` workflow exists and builds DMG + ZIP on `v*` tags
- Code signing env vars are present but commented out (lines 40-46): `CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`
- `electron-builder.yml` has `identity: null` (explicitly unsigned)
- Entitlements file ready at `resources/entitlements.mac.plist` with correct Electron permissions
- Documentation exists: `docs/Launch tasks/Build & Distribution/02-setup-code-signing.md` and `03-setup-notarization.md`
- **Gatekeeper workaround**: GitHub Release template includes installation instructions with right-click → Open and `xattr -cr` bypass steps (added to `desktop-release.yml` release body)

**What's still needed:**
- Apple Developer Program membership ($99/year)
- Developer ID Application certificate (`.p12` file)
- Install `@electron/notarize` and create `scripts/notarize.js`
- Update `electron-builder.yml`: set `identity`, add `hardenedRuntime: true`, add `afterSign` hook
- Uncomment signing/notarization env vars in workflow
- Set GitHub secrets: `CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`
- Test signed DMG on a clean Mac

**Impact:** Without code signing, macOS Gatekeeper blocks the app. Without notarization, users see "this app is damaged." Distribution is effectively broken for non-technical users.

**Effort:** 2-3 days including Apple account setup, certificate generation, CI integration, and testing.

---

## High Priority

Not strictly blocking, but shipping without these creates significant risk or a poor first impression.



### 6. Pre-Launch Smoke Tests

**Status: NOT DONE (confirmed)**

**What exists:**
- 32 backend test files with 180 passing tests
- 6 integration test files (capture→AI, sync, backend, MCP pipelines)
- 6 main-process test files + 9 renderer test files

**What's missing:**
- Playwright is not installed (not in any `package.json`)
- No `playwright.config.ts`
- No end-to-end Electron tests

**Impact:** No automated E2E tests. Regressions in auth, recording, or sync would ship undetected.

**Effort:** 4-6 days.

---

### 7. Final QA Checklist

**Status: NOT DONE (manual process)**

Same scope as before — no changes to this item.

**Effort:** 8-12 hours of focused manual testing.

---

### 8. Missing Tests for Critical Handlers

**Status: CONFIRMED — 4 handlers lack tests**

**What has tests:** 30 out of 34 handler files (180 passing tests).

**What's missing:**
- `backend/src/handlers/ai-proxy.ts` — zero tests (most complex handler: multi-key rotation, quota enforcement, rate limiting, error recovery)
- `backend/src/handlers/health.ts` — zero tests (database + S3 connectivity checks)
- `backend/src/handlers/usage/batch.ts` — zero tests (usage record ingestion)
- `backend/src/handlers/usage/current.ts` — zero tests (monthly summary calculation)

**Impact:** `ai-proxy` handles the entire AI pipeline for all users. A regression here is silent and catastrophic.

**Effort:** 1-2 days.

---

## Medium Priority

Important for a polished launch. Can be deferred to a fast follow-up release if time-constrained.

### 9. Auto-Update Channel — Needs End-to-End Verification

**Status: FULLY IMPLEMENTED, needs live testing**

**What IS implemented:**
- `src/main/auto-updater.ts` with `electron-updater` + GitHub Releases provider
- Checks for updates 10s after launch, then every 4h
- Does NOT auto-download — user must confirm via renderer UI
- Installs on app quit
- IPC handlers: `updater:check`, `updater:download`, `updater:install`
- Events to renderer: `updater:checking`, `updater:available`, `updater:not-available`, `updater:download-progress`, `updater:downloaded`, `updater:error`
- `desktop-release.yml` creates draft GitHub Release with DMG + ZIP artifacts

**What needs testing:**
- Tag `v1.0.1` → CI builds → draft release → existing app detects update → user prompted → downloads → installs on quit
- Verify `GITHUB_TOKEN` has `contents: write` permission

**Effort:** Half a day to test end-to-end.

---

### 10. User-Facing Documentation — Partially Complete

**Status: MCP docs done, user guides missing**

**What IS implemented:**
- `docs/MCP-SETUP.md` — step-by-step MCP setup guide
- `packages/mcp-server/README.md` — comprehensive MCP server docs with all 8 tools, example queries, troubleshooting
- `docs/setup/SENTRY-SETUP.md` — Sentry configuration guide
- `docs/setup/POSTHOG-SETUP.md` — PostHog configuration guide
- `docs/SYSTEM-OVERVIEW.md` — technical system overview
- `CLAUDE.md` + `AGENTS.md` — developer guidelines
- `README.md` — project overview

**What's missing:**
- Getting Started guide for end users (installation, permissions, first recording)
- Troubleshooting guide (common issues and fixes)
- FAQ (data capture, storage, deletion, AI processing)

**Effort:** 1 day.

---

### 11. Observability — COMPLETE

**Status: FULLY IMPLEMENTED**

**What IS implemented:**
- Sentry crash reporting: `@sentry/electron` configured in `src/main/sentry.ts` + renderer error boundary. Path stripping, user consent, graceful no-op when DSN unset. Source map upload in CI. `SENTRY_DSN` is set in `.env` with a real project DSN. CI/CD passes `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` secrets for source map uploads.
- PostHog analytics: `src/main/lib/analytics.ts` + `src/renderer/hooks/useAnalytics.ts`. Privacy-first (SHA-256 user ID, no PII, opt-in). Tracks: app_launched, recording_started/stopped, AI completions, sync, MCP key generation, chat. `POSTHOG_API_KEY` configured and baked into builds.
- Health endpoint: `backend/src/handlers/health.ts` checks database + S3 connectivity with latency measurements. Returns `healthy` (200) or `degraded` (503).
- Structured JSON logging: Custom logger at `backend/src/lib/logger.ts` outputs `JSON.stringify()` to stdout. All 30+ handlers wrapped with `withLogging`. Audit logging (`backend/src/lib/audit-log.ts`) for security events. CloudWatch Insights compatible.
- Sync failure indicator: `SyncStatusIndicator` component in sidebar with colored icons (synced/syncing/offline/warning/error), popover details with error message + retry button, toast notifications at 5 failures and 10+ min continuous failure. Dashboard card with expanded sync status.
- Setup guides exist for both Sentry and PostHog in `docs/setup/`

**Effort:** Done.

---

### 12. API Key Expiry Notifications

**Status: EXPIRY TRACKED, no proactive notifications**

**What IS implemented:**
- API keys have `expiresAt` field in database (default 1 year, max 2 years)
- Expiry is enforced — expired keys are rejected at auth time

**What's missing:**
- No email notification system (no mailer service exists)
- No dashboard warning UI for keys expiring soon
- No auto-rotation option

**Effort:** 1 day for email notifications (requires email service). Half a day for dashboard indicator.

---

### 13. Search — pgvector Semantic Search (COMPLETE)

**Status: IMPLEMENTED and active**

**What IS implemented:**
- pgvector semantic search using OpenAI `text-embedding-3-small` embeddings (512-dim)
- `backend/src/lib/vector-search.ts` handles embedding generation and cosine similarity queries
- `backend/src/lib/search.ts` orchestrates vector search → ILIKE fallback chain
- MCP search handlers (`search-tasks.ts`, `search-platforms.ts`) use this pipeline

**Fallback:**
- PostgreSQL `ILIKE` keyword search when vector search returns empty or embedding generation fails

**Legacy:**
- OpenSearch client code remains in `backend/src/lib/opensearch.ts` (used only for background analysis indexing, not MCP search)
- `OPENSEARCH_ENDPOINT` env var not configured — OpenSearch is effectively unused

---

## Already Complete

These areas passed the audit and are production-ready.

| Area | Details |
|------|---------|
| **Security hardening** | CORS locked to specific origins, hardened token storage with `UNSAFE:` prefix warning, API key expiration enforced (default 1yr, max 2yr), structured audit logging with `_type: 'AUDIT'` |
| **Authentication** | Email/password, Google OAuth, password recovery (OTP + reset), session management with auto-refresh, secure token storage via macOS Keychain (safeStorage), account deletion |
| **API key system** | SHA-256 hashing (never stored plaintext), `nimbus_` + 64 hex chars format, 25-key limit per user, configurable TTL (default 1yr, max 2yr), revocation, prefix-only display after creation |
| **Stripe integration** | Checkout session creation, customer portal redirect, webhook handler with signature verification, subscription lifecycle (created/updated/deleted), atomic updates with TOCTOU protection, failed payment handling |
| **Cost enforcement (AI proxy)** | `getUsageQuota()` check before every AI proxy request. Plan limits from SSM (free: $2/mo, pro: $6/mo). Returns 429 + `quota_exceeded` when exceeded. Race window acknowledged in code. |
| **Usage display** | `UsageCard.tsx`: progress bar, percentage, days remaining, "Limit Reached" badge, "Upgrade to Pro" CTA. 60s polling + real-time `onQuotaExceeded` IPC event. `GET /usage/current` backend endpoint. |
| **Usage tracking** | `POST /api-usages/batch` (100 records/request). Tracks: service, operation, model, input/output tokens, cost in cents, workflow association, latency. Desktop syncs records to cloud. |
| **Privacy filter** | 6-layer system: password manager detection (bundle ID) → user-blocked apps → private browsing detection → default blocked URLs (banking, crypto, healthcare) → user-blocked URL patterns → sensitive window titles. Checked before screenshot is taken. |
| **Onboarding** | 7-step flow: Welcome → Permissions → Account → Privacy Settings → Privacy Questions → Data Disclosure → Ready. Persistent progress, resume on interrupt, permission checks with native prompts. |
| **Desktop UI** | All pages implemented (Dashboard, Tasks, Chat, Questions, Settings with 4 tabs). No placeholder screens. Dark mode only with OKLCH colors. Liquid Glass support on macOS 26+. Framer Motion animations. |
| **State management** | 9 Zustand stores: auth, workflow, task, settings, sync, questions, captures, chat, onboarding. All tested. |
| **Backend API** | 34 Lambda endpoints deployed. 30/34 have tests (180 passing). Rate limiting via DynamoDB (per-minute, per-hour, per-day). Zod input validation on all request bodies. Security headers on all responses. |
| **MCP server** | 8 tools implemented (`search_tasks`, `get_task`, `search_workflows`, `get_workflow`, `search_platforms`, `ask_user`, `get_question_status`). Comprehensive README + setup guide (`docs/MCP-SETUP.md`). Zod validation. npm-publishable structure. |
| **CI/CD** | GitHub Actions: PR checks (lint, typecheck, format, tests), desktop release on `v*` tags (build + upload DMG/ZIP + draft release), backend deploy on branch merge with full env var injection per environment |
| **Capture engine** | Periodic (configurable 1-10s, default 3s) + event-driven (click 100ms debounce, keypress 500ms, app switch 500ms poll, URL navigation 1s poll). MD5 dedup with 10-frame cache. WebP compression (quality 80, max 1920px). Inactivity pause after 2 min. |
| **AI pipeline** | Prompt A (real-time, first at 30s, then every interval with last 5 screenshots + all prior analyses). Prompt B (session end, all analyses text, returns tasks/steps/platforms). Platform knowledge merging via AI. Token limit handling with window shrinking (5→3→1). |
| **Sync engine** | Runs every 5s, batch size 50, 5 concurrent S3 uploads (60s timeout each). Exponential backoff (1s→2s→4s→8s→16s, capped 60s, max 5 retries). Network check every 10s. Auto-pause/resume. Cleanup every 6h (30-day retention, 10GB cap). |
| **Crash reporting** | Sentry configured for main process + renderer. Path stripping in `beforeSend`. Opt-out model. Source map upload in CI. Setup guide at `docs/setup/SENTRY-SETUP.md`. |
| **Analytics** | PostHog integration. Privacy-first (no PII, no screenshot data, no app names, no URLs). SHA-256 hashed user ID. Opt-in model. Setup guide at `docs/setup/POSTHOG-SETUP.md`. |
| **IPC layer** | 900+ lines of well-organized channels. Full preload type definitions. All renderer features have corresponding handlers. |
| **Auto-updater** | electron-updater configured with GitHub Releases provider. `autoDownload: false`, check every 4h, full IPC: check/download/install + progress/error events. Skipped in dev. |
| **CloudFront CDN** | Live distribution at `d[distribution-id].cloudfront.net`. OAC for S3, gzip+brotli, lifecycle caching (1d-1yr). Terraform module in `infrastructure/terraform/modules/cloudfront/`. |
| **Infrastructure as Code** | Terraform modules for VPC, S3, CloudFront, RDS, SQS, Lambda, API Gateway. Environment configs for dev/staging/prod in `infrastructure/terraform/environments/`. |
| **Custom domain config** | `serverless-domain-manager` in `serverless.yml` for `api.nimbusai.cloud` (prod only). Regional endpoint. Needs ACM cert + DNS record to activate. |
| **Code quality** | Zero TODO/FIXME/HACK comments in production code. Debug utility replaces raw console.log. Proper cleanup on exit for all subsystems. `!app.isPackaged` guards on all dev-only code paths. |

---

## Execution Roadmap (Friends-Only Launch)

### Remaining work

| Priority | Task | Status |
|----------|------|--------|
| ~~High~~ | ~~Code signing + notarization~~ DEFERRED — Gatekeeper workaround documented | Deferred |
| ~~High~~ | ~~Deploy backend to prod stage~~ | Done |
| Medium | Add tests for `ai-proxy`, `health`, usage handlers | Not started |
| Medium | Manual QA pass (auth, recording, sync, MCP) | Not started |
| Medium | Verify auto-update flow end-to-end | Not started |
| Low | Playwright E2E smoke tests | Not started |
| Low | User-facing docs (Getting Started, Troubleshooting) | Not started |

### Already done
- ~~Backend build fix~~
- ~~ACM certificate + DNS for `api.nimbusai.cloud`~~
- ~~Production environment (SSM params, S3, CloudFront, CI/CD)~~
- ~~Observability (Sentry, PostHog, health endpoint, structured logging)~~
