# Nimbus Analytics Plan

Early-stage analytics strategy for tracking users, engagement, AI costs, and product health.

## Stack Recommendation

### Phase 1: Now (Pre-launch / Early Users)

| Layer | Tool | Why |
|-------|------|-----|
| **Product analytics** | PostHog (free tier) | 1M events/mo free, self-hostable, built-in DAU/MAU/retention/funnels, session replay, works in Electron |
| **Business metrics** | SQL queries on existing PostgreSQL | Zero new infra — we already have `users`, `workflows`, `api_usage`, `captures` tables |
| **Dashboards** | Metabase (self-hosted) | Free, connects to our Supabase PostgreSQL, drag-and-drop charts |
| **Error tracking** | Sentry (free tier) | 5K errors/mo free, Electron SDK, source maps, breadcrumbs |
| **AWS costs** | AWS Cost Explorer | Already available, no setup |

### Phase 2: Growth (100+ users)

- PostHog feature flags for A/B testing
- PostHog surveys for in-app NPS/feedback
- Dedicated `analytics` schema in PostgreSQL for pre-aggregated metrics
- Alerting (PostHog or Grafana) for anomalies (spike in errors, drop in DAU)

### Phase 3: Scale (1000+ users)

- Migrate Metabase dashboards to Grafana (unified infra + product monitoring)
- Data warehouse if query load impacts production DB
- Revenue analytics via Stripe dashboard + webhook events

---

## Events to Instrument

### Tier 1: Must-Have (Instrument on Day 1)

These answer: "Is anyone using this? How much does it cost us?"

#### Session Lifecycle

| Event | Properties | Why |
|-------|------------|-----|
| `session_started` | `workflow_name`, `trigger` (manual/auto) | Core engagement — how often people record |
| `session_completed` | `duration_seconds`, `capture_count`, `analysis_count`, `task_count`, `platform_count`, `total_tokens_used` | Session quality and AI cost per session |
| `session_error` | `error_type`, `error_message`, `duration_before_error` | Reliability tracking |

#### AI Processing (Cost Tracking)

| Event | Properties | Why |
|-------|------------|-----|
| `prompt_a_completed` | `input_tokens`, `output_tokens`, `total_tokens`, `cost_cents`, `latency_ms`, `confidence`, `screenshot_count`, `understanding_changed` | Per-call cost tracking, model performance |
| `prompt_b_completed` | `input_tokens`, `output_tokens`, `total_tokens`, `cost_cents`, `latency_ms`, `task_count`, `platform_count`, `session_duration_seconds` | End-of-session cost, output quality |
| `ai_error` | `error_type` (rate_limit/auth/parse/timeout), `retry_count`, `prompt_type` (a/b) | Reliability, rate limit pressure |
| `ai_paused` | `consecutive_failures`, `pause_duration_seconds` | System health |

#### Authentication

| Event | Properties | Why |
|-------|------------|-----|
| `user_signed_up` | `method` (email) | Acquisition |
| `user_signed_in` | `method` | Retention signal |
| `user_signed_out` | `session_duration_seconds` | Churn signal |

#### MCP Usage (Are AI agents actually querying us?)

| Event | Properties | Why |
|-------|------------|-----|
| `mcp_query` | `tool` (search_tasks/get_task/etc), `response_time_ms`, `result_count`, `success` | Product-market fit signal — this is the core value prop |
| `api_key_generated` | `key_name` | Activation funnel |

### Tier 2: Important (Instrument in Week 2)

These answer: "What features matter? Where do users drop off?"

#### Capture System

| Event | Properties | Why |
|-------|------------|-----|
| `capture_triggered` | `trigger_type` (periodic/click/keypress/app_switch/url_change/manual) | Which capture modes matter |
| `capture_duplicate_skipped` | — | Efficiency metric |
| `capture_privacy_blocked` | `block_type` (app/url/private_browsing) | Privacy filter usage |

#### Questions System

| Event | Properties | Why |
|-------|------------|-----|
| `question_generated` | `question_mode` (silent/curious/interactive) | AI engagement |
| `question_answered` | `time_to_answer_ms` | User engagement with AI |
| `question_dismissed` | `time_before_dismiss_ms` | Question quality signal |

#### Sync Health

| Event | Properties | Why |
|-------|------------|-----|
| `sync_batch_completed` | `capture_count`, `duration_ms`, `failed_count` | Infrastructure health |
| `sync_error` | `error_type`, `is_retryable`, `attempt_number` | Reliability |
| `sync_offline_detected` | — | Offline usage patterns |

#### Settings

| Event | Properties | Why |
|-------|------------|-----|
| `settings_changed` | `setting_name`, `new_value` | Feature preference signals |

### Tier 3: Nice-to-Have (Instrument When Needed)

| Event | Properties | Why |
|-------|------------|-----|
| `workflow_deleted` | `capture_count`, `age_days` | Content management patterns |
| `workflow_renamed` | — | Engagement signal |
| `blocked_app_added` | `app_name` | Privacy preferences |
| `blocked_url_added` | `url_pattern` | Privacy preferences |
| `storage_cleanup` | `captures_deleted`, `space_freed_mb` | Storage pressure |
| `platform_knowledge_merged` | `success`, `platform_name` | AI quality |
| `token_limit_shrink` | `new_window_size` (5→3→1) | Context management |

---

## Key Dashboards to Build

### 1. Executive Dashboard (Metabase)

SQL queries against PostgreSQL. Check daily.

```
Users & Growth
├── Total users (all time)
├── New users this week / this month
├── DAU / WAU / MAU
├── DAU/MAU ratio (stickiness — healthy = 20%+)
└── Signup → First Recording conversion rate

Usage Depth
├── Avg sessions per user per week
├── Avg session duration
├── Avg captures per session
├── Avg tasks extracted per session
├── Users with 2+ sessions this week (retained)
└── Power users (5+ sessions/week)

AI Costs
├── Total tokens today / this week / this month
├── Cost per user per day (tokens × price)
├── Cost per session (avg)
├── Prompt A calls / Prompt B calls ratio
├── Error rate (ai_error / total calls)
└── Avg latency (Prompt A vs Prompt B)

MCP Adoption (The Money Metric)
├── Users who generated an API key
├── MCP queries per day
├── Queries per API key per day
├── Most-used MCP tools
├── Avg response time per tool
└── Users with MCP activity this week
```

### 2. Product Health Dashboard (PostHog)

Built using PostHog's UI, no SQL needed.

- **Retention curve**: % of users who record again in week 2, 3, 4
- **Activation funnel**: Signup → First Recording → First Completed Session → API Key Generated → First MCP Query
- **Feature adoption**: % of users using questions, privacy filters, custom capture intervals
- **Session replay**: Watch confused users to find UX issues

### 3. Infrastructure Dashboard (CloudWatch + Metabase)

- Lambda invocation count & error rate per handler
- Lambda duration (p50, p95, p99)
- S3 storage growth rate
- Sync failure rate & retry distribution
- API latency per endpoint

---

## SQL Queries for Immediate Insights

These run against the existing Supabase PostgreSQL — no new tables needed.

### Total Users & Growth

```sql
-- Total users
SELECT COUNT(*) FROM "User";

-- New users per day (last 30 days)
SELECT DATE("createdAt") as day, COUNT(*) as signups
FROM "User"
WHERE "createdAt" > NOW() - INTERVAL '30 days'
GROUP BY day ORDER BY day;
```

### DAU / MAU

```sql
-- DAU (last 30 days)
SELECT DATE("startedAt") as day, COUNT(DISTINCT "userId") as dau
FROM "Workflow"
WHERE "startedAt" > NOW() - INTERVAL '30 days'
GROUP BY day ORDER BY day;

-- MAU
SELECT COUNT(DISTINCT "userId") as mau
FROM "Workflow"
WHERE "startedAt" > NOW() - INTERVAL '30 days';

-- WAU
SELECT COUNT(DISTINCT "userId") as wau
FROM "Workflow"
WHERE "startedAt" > NOW() - INTERVAL '7 days';
```

### AI Costs

```sql
-- Daily AI cost (last 30 days)
SELECT DATE("createdAt") as day,
       SUM("costCents") / 100.0 as cost_dollars,
       SUM("totalTokens") as total_tokens,
       COUNT(*) as api_calls
FROM "ApiUsage"
WHERE "createdAt" > NOW() - INTERVAL '30 days'
GROUP BY day ORDER BY day;

-- Cost per user per day
SELECT DATE(au."createdAt") as day,
       SUM(au."costCents") / 100.0 / COUNT(DISTINCT au."userId") as cost_per_user
FROM "ApiUsage" au
WHERE au."createdAt" > NOW() - INTERVAL '30 days'
GROUP BY day ORDER BY day;

-- Cost breakdown by operation
SELECT "operation",
       SUM("costCents") / 100.0 as total_cost,
       AVG("latencyMs") as avg_latency,
       COUNT(*) as call_count
FROM "ApiUsage"
WHERE "createdAt" > NOW() - INTERVAL '7 days'
GROUP BY "operation";
```

### MCP Adoption

```sql
-- API keys created (activation signal)
SELECT DATE("createdAt") as day, COUNT(*) as keys_created
FROM "ApiKey"
WHERE "createdAt" > NOW() - INTERVAL '30 days'
GROUP BY day ORDER BY day;

-- Users with active API keys
SELECT COUNT(DISTINCT "userId")
FROM "ApiKey"
WHERE "status" = 'active';
```

### Session Quality

```sql
-- Avg session metrics (last 7 days)
SELECT
  AVG(EXTRACT(EPOCH FROM ("endedAt" - "startedAt"))) as avg_duration_seconds,
  AVG("captureCount") as avg_captures,
  AVG("totalTokensUsed") as avg_tokens
FROM "Workflow"
WHERE "startedAt" > NOW() - INTERVAL '7 days'
  AND "status" = 'completed';

-- Tasks extracted per session
SELECT w.id, w."startedAt",
       COUNT(te.id) as task_count
FROM "Workflow" w
LEFT JOIN "TaskExecution" te ON te."workflowId" = w.id
WHERE w."startedAt" > NOW() - INTERVAL '7 days'
GROUP BY w.id, w."startedAt"
ORDER BY w."startedAt" DESC;
```

---

## PostHog Implementation Guide

### 1. Install

```bash
# In project root (renderer dependency)
npm install posthog-js
```

### 2. Initialize (Renderer)

Create `src/renderer/lib/analytics.ts`:

```typescript
import posthog from 'posthog-js'

const POSTHOG_KEY = 'phc_your_project_key'
const POSTHOG_HOST = 'https://us.i.posthog.com'

let initialized = false

export function initAnalytics() {
  if (initialized) return

  posthog.init(POSTHOG_KEY, {
    api_host: POSTHOG_HOST,
    // Electron-specific settings
    capture_pageview: false,        // We fire manually on route change
    capture_pageleave: false,       // Not relevant in Electron
    persistence: 'localStorage',
    autocapture: false,             // We track specific events only
    disable_session_recording: false, // Enable session replay

    // Privacy-conscious defaults
    mask_all_text: false,
    mask_all_element_attributes: false,
  })

  initialized = true
}

export function identifyUser(userId: string, properties?: Record<string, unknown>) {
  posthog.identify(userId, properties)
}

export function resetUser() {
  posthog.reset()
}

export function trackEvent(event: string, properties?: Record<string, unknown>) {
  posthog.capture(event, properties)
}

export function trackPageView(path: string) {
  posthog.capture('$pageview', { $current_url: path })
}
```

### 3. Wire Up in App Entry

In `src/renderer/App.tsx` (or equivalent root component):

```typescript
import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { initAnalytics, identifyUser, trackPageView } from '@/lib/analytics'

// Initialize on app start
useEffect(() => {
  initAnalytics()
}, [])

// Track page views on route change
const location = useLocation()
useEffect(() => {
  trackPageView(location.pathname)
}, [location.pathname])

// Identify user after auth
useEffect(() => {
  if (user) {
    identifyUser(user.id, { email: user.email, created_at: user.createdAt })
  }
}, [user])
```

### 4. Track Events from Main Process

The main process (where AI, sync, capture run) can't use `posthog-js` directly. Two options:

**Option A: Forward events via IPC (recommended)**

Main process emits analytics events to the renderer, which forwards to PostHog:

```typescript
// In main process (e.g., ai/session-ai.ts after Prompt A completes)
mainWindow.webContents.send('analytics:track', {
  event: 'prompt_a_completed',
  properties: { input_tokens, output_tokens, cost_cents, latency_ms, confidence }
})

// In renderer, listen and forward
window.electron.on('analytics:track', ({ event, properties }) => {
  trackEvent(event, properties)
})
```

**Option B: PostHog API directly from main process**

```typescript
// For server-side events (sync, background processing)
import { PostHog } from 'posthog-node'
const posthog = new PostHog(POSTHOG_KEY, { host: POSTHOG_HOST })

posthog.capture({ distinctId: userId, event: 'sync_completed', properties: { ... } })
```

Option A is simpler and keeps all analytics in one place. Option B is better for events that happen when the renderer isn't active.

---

## Cost Monitoring Alert Thresholds

Set these up in PostHog or as simple cron SQL queries early on:

| Metric | Warning | Critical | Action |
|--------|---------|----------|--------|
| Daily AI spend | >$10/day | >$50/day | Review per-user costs, check for abuse |
| Cost per user per day | >$0.50 | >$2.00 | Investigate heavy users, consider rate limits |
| AI error rate | >5% | >15% | Check xAI status, API key health |
| Prompt A avg latency | >5s | >15s | Model performance degradation |
| Sync failure rate | >5% | >20% | AWS/network issues |
| Lambda error rate | >1% | >5% | Code bugs or infra issues |

---

## What NOT to Track

Keep analytics privacy-respecting and lean:

- **Never track**: screenshot contents, window titles, URLs visited, keypress content, analysis text, question answers
- **Never send to PostHog**: any PII beyond user ID and email
- **Aggregate only**: capture counts and trigger types, not individual captures
- **Respect privacy filters**: if a capture was privacy-blocked, don't log what was blocked

---

## Implementation Priority

| Week | What | Effort | Impact |
|------|------|--------|--------|
| **Week 1** | PostHog init + Tier 1 events (session, AI cost, auth, MCP) | 1 day | DAU/MAU, cost tracking, activation funnel |
| **Week 1** | Metabase connected to Supabase PostgreSQL + SQL dashboards | 2 hours | Instant executive metrics |
| **Week 2** | Sentry error tracking (Electron + Lambda) | 2 hours | Error visibility |
| **Week 2** | Tier 2 events (capture, questions, sync, settings) | Half day | Feature adoption data |
| **Week 3** | PostHog activation funnel + retention dashboard | 1 hour | Growth insights |
| **Month 2** | Cost alerting, anomaly detection | Half day | Operational safety |
