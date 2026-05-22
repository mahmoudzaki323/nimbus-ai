# Reasoning Engine Refactor: Technical Specification

**Status**: Draft
**Last Updated**: 2026-02-05
**Scope**: Full architectural refactor — AI processing, data model, cloud backend, MCP API

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [Goals & Non-Goals](#2-goals--non-goals)
3. [Current Architecture](#3-current-architecture)
4. [Target Architecture](#4-target-architecture)
5. [Desktop AI Service](#5-desktop-ai-service)
6. [Prompt Specifications](#6-prompt-specifications)
7. [Data Model Redesign](#7-data-model-redesign)
8. [Cloud Backend Changes](#8-cloud-backend-changes)
9. [MCP API Redesign](#9-mcp-api-redesign)
10. [Sync Engine Changes](#10-sync-engine-changes)
11. [Frontend Changes](#11-frontend-changes)
12. [IPC Channel Changes](#12-ipc-channel-changes)
13. [File-Level Change Manifest](#13-file-level-change-manifest)
14. [Migration Strategy](#14-migration-strategy)
15. [Implementation Phases](#15-implementation-phases)
16. [Testing Strategy](#16-testing-strategy)
17. [Risk Assessment](#17-risk-assessment)
18. [Key Numbers](#18-key-numbers)

---

## 1. Executive Summary

This refactor moves all AI processing from the cloud (AWS Lambda + SQS) to the desktop (Electron main process), removes OCR entirely, replaces rule-based task detection with AI-powered session-end analysis, and redesigns the data model around the concept of reusable task patterns and platform knowledge.

### Before

```
Desktop → S3 → SQS → Lambda → OCR → Rules → 6 AI prompts → PostgreSQL
                                                              ↑
                                        25–75 seconds latency
```

### After

```
Desktop → Grok API (direct, 1 prompt per capture)
       → S3 + PostgreSQL (storage only, continuous upload)
       → Grok API (1 final prompt at session end)
                                                              ↑
                                        <5 seconds latency
```

### Key Metrics

| Metric | Current | Target |
|--------|---------|--------|
| Capture-to-analysis latency | 25–75s | <5s |
| AI calls per capture | 3 (intent + action + reasoning) | 1 (unified) |
| Post-session AI calls | 2–3 per sequence/task | 1 total |
| Total calls for 60 captures | ~180+ | ~61 |
| Cloud processing components | 8 workers | 0 |
| OCR dependency | AWS Textract | None (multimodal) |
| Task boundary detection | Rule-based (during capture) | AI-powered (session end) |

---

## 2. Goals & Non-Goals

### Goals

1. **Real-time AI understanding**: Every capture is analyzed within seconds, not minutes.
2. **Higher-quality analysis**: Grok sees actual screenshots (multimodal), not extracted OCR text.
3. **Fewer, better AI calls**: One unified prompt replaces three fragmented ones.
4. **AI-powered task detection**: The AI decides task boundaries, not hardcoded rules.
5. **Platform knowledge**: Accumulate reusable knowledge about apps and websites.
6. **Agent-optimized data model**: Data is structured for AI agent consumption, not batch processing.
7. **Simplified cloud**: Backend becomes storage + API only — no processing infrastructure.

### Non-Goals

1. **Changing the capture engine**: Screen capture, event detection, privacy filtering, deduplication, and compression remain unchanged.
2. **Changing authentication**: Cognito auth flow is untouched.
3. **Changing the Electron UI framework**: React, shadcn/ui, Zustand, Framer Motion stay.
4. **Supporting multiple AI providers**: Grok only. Provider abstraction is out of scope.
5. **Real-time streaming UI**: The renderer does not display a live stream of AI thoughts. It shows questions when they arise and final results when the session ends.
6. **Offline AI processing**: AI calls require internet. Captures queue locally if offline; AI runs when connectivity returns.

---

## 3. Current Architecture

### Processing Pipeline (Cloud)

```
Capture → Local SQLite → Sync Upload → S3 + PostgreSQL
                                              ↓
                                        SQS Queue (0–30s delay)
                                              ↓
                                        Lambda Worker
                                              ↓
                                   ┌──────────┼──────────┐
                                   ↓          ↓          ↓
                                  OCR     Context    Task Detection
                              (Textract)  (rules)     (rules)
                                   ↓          ↓          ↓
                                   └──────────┼──────────┘
                                              ↓
                                     Sequence Building (rules)
                                              ↓
                                     Understanding Pipeline
                                     (6 separate Grok calls)
                                              ↓
                                     PostgreSQL + OpenSearch
```

### Current AI Call Pattern (per capture)

| Call | Prompt | Purpose | File |
|------|--------|---------|------|
| 1 | Intent inference | "What was the user trying to do?" | `backend/src/workers/understanding/intent.ts` |
| 2 | Action detection | "What action did the user take?" | `backend/src/workers/understanding/actions.ts` |
| 3 | Step reasoning | "Why was this step necessary?" | `backend/src/workers/understanding/reasoning.ts` |
| 4 | Task detection | "What tasks are in this sequence?" | `backend/src/workers/understanding/task-detection.ts` |
| 5 | Subtask identification | "What are the sub-steps?" | `backend/src/workers/understanding/subtasks.ts` |
| 6 | Batch analysis | Analyzes multiple captures at once | `backend/src/workers/understanding/index.ts` |

For 10 captures: ~30+ calls. For 60 captures: ~180+ calls (often exceeds batch limits and fails).

### Current Rule-Based Task Detection

Implemented in `backend/src/workers/tasks.ts`:

| Rule | Threshold | Confidence |
|------|-----------|------------|
| Time gap between captures | >2 minutes | 0.9 |
| First capture ever | Always | 1.0 |
| Task running too long | >4 hours | 0.7 |
| App switch with gap | >30 seconds | 0.7 |
| Minimum captures for task | 2 | — |

These rules fire before the AI sees anything. The AI cannot challenge or override them.

### Current Data Models (Prisma)

| Model | Key Fields | Issue |
|-------|-----------|-------|
| `Capture` | `ocrText`, `uiElements`, `screenState`, `appCategory`, `processedAt`, `taskId`, `sequenceId`, `positionInSequence` | OCR fields being removed. Task/sequence assignment is rule-based. |
| `Task` | `intent`, `prerequisites`, `outcomes` (all JSONB), `appContexts`, `urlPatterns` | Over-structured. No concept of approach, variations, or platform knowledge. |
| `Sequence` | `taskId`, `stepCount`, `startedAt`, `endedAt` | Maps to one task. Doesn't represent a recording session. |
| `SequenceStep` | `action` (JSONB: type/target/value), `intent`, `reasoning`, `expectedBefore`, `expectedAfter`, `alternativeTargets`, `skipConditions` | Over-engineered. Fragmented across many fields. |
| `Question` | `captureId`, `questionType` | Linked to individual captures, generated by cloud workers. |

---

## 4. Target Architecture

### Processing Pipeline (Desktop)

```
Capture → Local SQLite → AI Service (desktop) → Grok API (direct)
              ↓                   ↓
        Sync Upload          Analysis stored
         (parallel)          locally + synced
              ↓
     S3 + PostgreSQL + OpenSearch (storage only)

Session End → Final Grok call → Tasks, Steps, Platforms → Sync Upload
```

### Data Flow During Recording

```
1. User clicks Start Recording
   → Workflow created (status: "recording")

2. Capture triggered (every 5s, on click, etc.)
   → Capture saved to local SQLite
   → Screenshot queued for S3 upload (existing sync engine)
   → Screenshot + metadata sent to AI Service

3. AI Service calls Grok (Prompt A)
   First call: 20s after session start, all captures so far
   Subsequent: after each non-duplicate capture, last 5 screenshots + all prior analyses
   → Analysis saved locally + queued for sync
   → If question generated → stored + shown to user

4. User clicks Stop Recording
   → Workflow status → "processing"
   → AI Service calls Grok (Prompt B) with all analyses
   → Tasks, TaskExecutions, Steps, Platforms created/updated
   → All results synced to cloud
   → Workflow status → "completed"
```

### Component Diagram

```
src/main/
├── ai/                          ← NEW: Desktop AI service
│   ├── grok.ts                  ← Grok API client (moved from backend)
│   ├── session-ai.ts            ← Real-time AI orchestrator
│   ├── session.ts               ← Session state manager
│   └── prompts.ts               ← Prompt A and Prompt B templates
│
├── capture/                     ← UNCHANGED
│   ├── engine.ts
│   ├── screen-capture.ts
│   ├── active-window.ts
│   ├── event-detector.ts
│   ├── url-tracker.ts
│   └── privacy-filter.ts
│
├── storage/                     ← MINOR CHANGES (new tables)
│   ├── database.ts              ← Add workflow, analysis tables
│   ├── service.ts
│   ├── filesystem.ts
│   ├── compression.ts
│   ├── metrics.ts
│   └── backup.ts
│
├── sync/                        ← MODIFIED (upload analyses + final results)
│   ├── api-client.ts            ← New endpoints for analyses, tasks, platforms
│   └── ipc.ts
│
├── auth/                        ← UNCHANGED
│   ├── cognito-service.ts
│   └── ipc-handlers.ts
│
├── ipc-handlers.ts              ← MODIFIED (new AI/session IPC channels)
├── window-manager.ts            ← UNCHANGED
├── tray-manager.ts              ← UNCHANGED
└── power-monitor.ts             ← UNCHANGED

backend/src/
├── handlers/
│   ├── captures/                ← MODIFIED (accept analysis uploads)
│   ├── mcp/                     ← REWRITTEN (new 5-tool API)
│   ├── users/                   ← UNCHANGED
│   └── api-keys/                ← UNCHANGED
│
├── workers/                     ← REMOVED ENTIRELY
│
├── lib/
│   ├── db.ts                    ← UNCHANGED
│   ├── s3.ts                    ← UNCHANGED
│   ├── opensearch.ts            ← MODIFIED (index AI descriptions, not OCR)
│   ├── auth.ts                  ← UNCHANGED
│   ├── rate-limit.ts            ← UNCHANGED
│   ├── sqs.ts                   ← REMOVED
│   └── grok.ts                  ← REMOVED (moved to desktop)
```

---

## 5. Desktop AI Service

### 5.1 Grok Client (`src/main/ai/grok.ts`)

Adapted from `backend/src/lib/grok.ts`. Runs in the Electron main process.

**Configuration**:

| Setting | Value | Source |
|---------|-------|--------|
| API endpoint | `https://api.x.ai/v1` | Hardcoded |
| Model | `grok-4-1-fast` | Hardcoded |
| Temperature | 0.3 | Hardcoded |
| Max retries | 3 | Hardcoded |
| Retry delays | 1s → 2s → 4s (exponential) | Hardcoded |
| Context window | 2M tokens | Model limit |
| Input pricing | $0.20 / 1M tokens | xAI pricing |
| Output pricing | $0.50 / 1M tokens | xAI pricing |
| Cached input pricing | $0.05 / 1M tokens | xAI pricing |
| Rate limit | 480 requests/min | xAI limit |

**API Key Provisioning**:

The Grok API key is developer-provided (not user-provided). Flow:

1. User logs in via Cognito.
2. Desktop fetches the API key from a new backend endpoint: `GET /config/ai-key`.
3. Backend returns the key (encrypted at rest, scoped to the authenticated user's request).
4. Desktop stores the key in Electron's `safeStorage` (OS keychain).
5. Key is used for all Grok calls from the desktop.
6. Key is refreshed on each app launch and every 24 hours.

**Interface**:

```typescript
interface GrokClient {
  /** Send a chat completion with images */
  analyze(params: {
    systemPrompt: string;
    messages: ChatMessage[];
    images?: { base64: string; mediaType: 'image/webp' }[];
    responseFormat?: 'text' | 'json';
  }): Promise<{
    content: string;
    usage: { inputTokens: number; outputTokens: number; totalTokens: number };
    latencyMs: number;
  }>;
}
```

**Image Handling**:

Screenshots are sent as base64-encoded WebP images inline in the chat message content array. Each image is already compressed by the capture engine (WebP, quality 80, max 1920px wide). At ~50–150KB per image, sending 5 images per call is ~250–750KB of image data.

**Token Budget Estimation**:

| Content | Estimated Tokens |
|---------|-----------------|
| System prompt (Prompt A) | ~500 |
| 1 screenshot (base64 WebP, ~100KB) | ~1,500 (image tokens) |
| 5 screenshots | ~7,500 |
| Metadata per capture (JSON) | ~100 |
| 5 metadata blocks | ~500 |
| Prior analyses context (5 responses) | ~2,500 |
| **Total input (typical subsequent call)** | **~11,000** |
| Expected output | ~500–1,000 |
| **Cost per call** | **~$0.003** |
| **Cost per hour (5s interval, 720 calls)** | **~$2.16** |

### 5.2 Session Manager (`src/main/ai/session.ts`)

Manages the lifecycle of a recording session and its associated state.

**State**:

```typescript
interface SessionState {
  id: string;                          // UUID, becomes workflowId
  status: 'recording' | 'processing' | 'completed' | 'error';
  startedAt: number;                   // Unix ms
  endedAt?: number;                    // Unix ms
  captureCount: number;
  analysisCount: number;
  totalTokensUsed: number;
  captures: CaptureReference[];        // Ordered list of capture IDs + metadata
  analyses: AnalysisRecord[];          // All Prompt A responses in order
  answeredQuestions: AnsweredQuestion[]; // Questions answered during this session
  questionMode: 'silent' | 'curious' | 'interactive' | 'off';
}

interface CaptureReference {
  id: string;
  position: number;
  timestamp: number;
  screenshotPath: string;              // Local filesystem path
  activeApp: { bundleId: string; name: string; windowTitle: string };
  activeUrl?: string;
  triggerType: string;
  mousePosition?: { x: number; y: number };
  keyboardModifiers?: string[];
  screenDimensions: { width: number; height: number; scale: number };
  screenshotHash: string;
}

interface AnalysisRecord {
  id: string;
  captureId: string;
  position: number;
  rawResponse: string;
  understanding: string;
  confidence: number;
  understandingChanged: boolean;
  question?: { text: string; suggestedAnswers: string[] };
  inputContext: { captureIds: string[]; totalCaptures: number; sessionElapsed: string };
  latencyMs: number;
  tokensUsed: { input: number; output: number; total: number };
  createdAt: number;
}

interface AnsweredQuestion {
  questionId: string;
  questionText: string;
  answer: string;
  answeredAt: number;
}
```

**Lifecycle**:

```
start()
  → Generate session ID (UUID v4)
  → Set status = "recording"
  → Record startedAt
  → Read questionMode from settings store
  → Notify renderer (IPC: 'session:started')
  → Start AI service

addCapture(capture)
  → Increment captureCount
  → Append to captures[]
  → Forward to AI service

addAnsweredQuestion(question)
  → Append to answeredQuestions[]
  → Forward to AI service (included in next Prompt A call)

stop()
  → Set endedAt
  → Set status = "processing"
  → Notify renderer (IPC: 'session:processing')
  → Trigger final AI call (Prompt B)
  → On Prompt B complete:
    → Set status = "completed"
    → Notify renderer (IPC: 'session:completed')
    → Trigger sync of final results
```

### 5.3 Real-Time AI Service (`src/main/ai/session-ai.ts`)

Orchestrates AI calls during and after a recording session.

**Behavior**:

```
Session starts
  → Wait 20 seconds (accumulate initial captures)
  → First Prompt A call: send ALL captures so far
  → After response: store Analysis, emit any question

Each subsequent non-duplicate capture
  → Build Prompt A input:
    - Last 5 screenshots (base64 images)
    - Metadata for those 5 captures
    - ALL prior Analysis.rawResponse values from this session
    - Any newly answered questions since last call
    - Question mode instruction line
  → Call Grok
  → Parse response → AnalysisRecord
  → Store locally (SQLite)
  → Queue for sync
  → If question present → create Question record, notify renderer
```

**Concurrency Control**:

Only one Grok call runs at a time. If a new capture arrives while a call is in-flight:

- The capture is queued.
- When the in-flight call completes, the next call includes all queued captures (up to the last 5 screenshots, but all metadata).
- This prevents race conditions and out-of-order analyses.

Implementation: Use a simple mutex (async queue with concurrency 1, e.g., `p-limit(1)`).

**Deduplication Gate**:

The AI service does NOT call Grok for duplicate captures. The capture engine already flags duplicates via SHA-256 hash comparison (`screenshotHash`). The AI service checks `screenshotHash` against the last processed capture's hash and skips if identical. This is the same deduplication threshold already in the capture engine (95% similarity).

**Error Handling**:

| Error | Behavior |
|-------|----------|
| Grok API rate limit (429) | Exponential backoff (1s → 2s → 4s), max 3 retries. Queue captures during backoff. |
| Grok API server error (5xx) | Same retry logic. After 3 failures, pause AI calls for 60 seconds, then retry. |
| Grok API auth error (401/403) | Refresh API key from backend. If still fails, pause AI and notify user. |
| Network offline | Queue captures. Resume AI calls when connectivity returns (detected via Electron `net.isOnline()`). |
| Malformed response | Log error, skip analysis for this capture, continue with next. |
| Token limit exceeded | Reduce sliding window from 5 to 3 screenshots. If still too large, send 1 screenshot + summarized prior analyses. |

**Session-End Processing (Prompt B)**:

```
User clicks Stop Recording
  → Collect all AnalysisRecord.rawResponse from the session
  → Collect all answered questions
  → Build Prompt B input
  → Call Grok (single call, may be large — up to ~50K tokens input)
  → Parse response into:
    - Task records (create new or update existing patterns)
    - TaskExecution records (this specific run)
    - Step records (within each TaskExecution)
    - Platform records (create new or update existing knowledge)
  → Save all to local SQLite
  → Queue all for sync to cloud
  → Update Workflow status → "completed"
```

**Platform Matching**:

When creating/updating Platform records from Prompt B output, match against existing platforms by:

1. Bundle ID match (exact): `com.google.Chrome` → existing "Google Chrome" platform
2. Domain match (normalized): `canvas.university.edu` → existing "Canvas LMS" platform
3. Name similarity (fuzzy): If the AI calls it "Canvas" and an existing platform is "Canvas LMS", match them.

If no match, create a new Platform record.

When updating an existing Platform's `knowledge` field:
- Send the current `knowledge` text + the new observations from this session to Grok.
- Grok writes an updated, merged `knowledge` text.
- This is a separate, small Grok call (low token count — just two text blocks).

---

## 6. Prompt Specifications

### 6.1 Prompt A: Real-Time Understanding

**System prompt** (constant across all calls in a session):

```
You are an AI assistant that analyzes screenshots of a user's computer screen to understand what they are doing and why.

You will receive:
- Screenshots of the user's screen (as images)
- Metadata for each screenshot (active app, URL, trigger type, mouse position)
- Your own prior analyses from earlier in this session (if any)
- Any questions you asked that the user has answered

Your job is to provide a single, coherent analysis that covers:
1. What action the user just took (what they did)
2. What their intent appears to be (why they did it)
3. How this connects to what they've been doing (the bigger picture)

Write your analysis as a flowing narrative — like you're explaining to someone what the user is doing. Don't fragment your response into labeled sections. Just write what you think is happening, why, and how confident you are.

If your understanding has changed from your last analysis, explain what changed and why.

{QUESTION_MODE_LINE}

Respond in this JSON format:
{
  "understanding": "Your complete, flowing analysis of what the user is doing and why...",
  "confidence": 0.85,
  "understanding_changed": false,
  "question": null | { "text": "...", "suggested_answers": ["...", "..."] }
}
```

**`{QUESTION_MODE_LINE}` substitution**:

| Mode | Substituted text |
|------|-----------------|
| `silent` | `Do not ask the user any questions. Observe and infer silently. Only ask if you have absolutely no idea what is happening after many screenshots.` |
| `curious` | `You may ask the user a question if you are genuinely confused about what they are doing, but try to figure it out on your own first. Wait at least several screenshots before asking.` |
| `interactive` | `You may ask the user questions when you are unsure about what they are doing or why. Be conversational but not excessive.` |
| `off` | `Do not ask the user any questions under any circumstances. Always infer on your own.` |

**User message structure (first call — 20s into session)**:

```
Here are all the screenshots captured so far in this recording session:

[Screenshot 1 image]
Screenshot 1 metadata:
- Time: 0s into session
- App: Google Chrome (com.google.Chrome) — "CS101 - Canvas"
- URL: https://canvas.university.edu/courses/12345
- Trigger: periodic
- Mouse: (523, 412)
- Screen: 2560×1440 @2x

[Screenshot 2 image]
...

This is the first analysis of this session. There are no prior analyses.
```

**User message structure (subsequent calls)**:

```
Here are the most recent screenshots:

[Screenshot N-4 image]
Screenshot N-4 metadata: ...

[Screenshot N-3 image]
...

[Screenshot N image]
Screenshot N metadata: ...

Your prior analyses from this session:

Analysis 1 (at 20s, covering screenshots 1-4):
{raw response from first call}

Analysis 2 (at 25s, screenshot 5):
{raw response from second call}

...

{If any questions were answered since last call:}
You previously asked: "Are you submitting this for CS101 or CS201?"
The user answered: "CS101"
```

### 6.2 Prompt B: Session Organization

**System prompt**:

```
You are an AI assistant that organizes a recording session into structured tasks and steps.

You will receive all of your real-time analyses from a recording session — the complete chain of observations you made while watching the user work.

Your job is to:
1. Identify all distinct tasks the user performed during this session
2. For each task, describe it as a reusable pattern — not a one-time event
3. Break each task into steps that an AI agent could follow to replicate it
4. Identify which platforms (apps/websites) were used
5. For each platform, describe what you learned about how it works

Write task descriptions as if you're teaching another AI agent how to do this task. Include:
- What stays the same every time (the pattern)
- What changes every time (the variables)
- Prerequisites and completion criteria
- Any gotchas or non-obvious details

Write step descriptions as natural narratives — "Clicked the Submit button after attaching the file" — not as structured action objects.

Write platform knowledge as a practical guide — how to navigate it, where things are, any quirks.

{QUESTION_MODE_LINE}

Respond in this JSON format:
{
  "summary": "Brief summary of the entire session...",
  "tasks": [
    {
      "name": "Short task name",
      "description": "Complete, free-form description for an AI agent...",
      "confidence": 0.95,
      "start_position": 1,
      "end_position": 15,
      "context": {
        "specific_goal": "What the user was specifically doing this time",
        "inputs": ["file1.py"],
        "outcome": "Successfully submitted"
      },
      "steps": [
        {
          "position": 1,
          "capture_position": 3,
          "description": "Natural language step description..."
        }
      ],
      "platforms": [
        {
          "name": "Canvas LMS",
          "type": "website",
          "identifiers": { "domains": ["canvas.university.edu"] },
          "knowledge_update": "What was learned about this platform in this session..."
        }
      ],
      "subtasks": [
        {
          "name": "Navigate to assignment page",
          "description": "...",
          "start_position": 1,
          "end_position": 6
        }
      ]
    }
  ]
}
```

**User message structure**:

```
Here is the complete chain of your real-time analyses from this recording session ({duration} long, {capture_count} screenshots):

Analysis 1 (at 20s, covering screenshots 1-4):
{raw response}

Analysis 2 (at 25s, screenshot 5):
{raw response}

...

Analysis N (at {time}, screenshot {num}):
{raw response}

{If any questions were asked and answered:}
Questions and answers during this session:
Q: "Are you submitting this for CS101 or CS201?"
A: "CS101" (answered at 2m30s)

Please organize this session into structured tasks.
```

### 6.3 Platform Knowledge Update Prompt

**Used when**: Prompt B identifies a platform that already exists in the database.

**System prompt**:

```
You are updating a knowledge base entry about a software platform. You have the current knowledge and new observations from a recent recording session.

Write an updated version that merges the new observations into the existing knowledge. Keep everything that's still accurate, add new details, and correct anything that's changed.

Write as a practical guide for an AI agent that needs to use this platform.
```

**User message**:

```
Current knowledge about "{platform_name}":
{existing knowledge text}

New observations from this session:
{knowledge_update from Prompt B}

Write the updated knowledge entry.
```

---

## 7. Data Model Redesign

### 7.1 Prisma Schema Changes

Below is the complete target schema. Models are annotated with their change type.

#### Workflow (NEW — replaces Sequence)

```prisma
model Workflow {
  id             String   @id @default(uuid())
  userId         String
  status         String   @default("recording")  // recording | processing | completed | error
  startedAt      DateTime
  endedAt        DateTime?
  captureCount   Int      @default(0)
  analysisCount  Int      @default(0)
  totalTokensUsed Int     @default(0)
  summary        String?  // AI-generated session summary (from Prompt B)
  errorMessage   String?  // If status is "error"

  user           User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  captures       Capture[]
  analyses       Analysis[]
  taskExecutions TaskExecution[]
  questions      Question[]
  apiUsages      ApiUsage[]

  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt

  @@index([userId, startedAt(sort: Desc)])
  @@index([userId, status])
}
```

#### Capture (MODIFIED — cleaned up)

```prisma
model Capture {
  id               String   @id @default(uuid())
  userId           String
  workflowId       String
  position         Int      // Order within workflow (1, 2, 3...)
  timestamp        BigInt   // Unix ms (kept as BigInt for precision)

  screenshotUrl    String?  // S3 URL (null until synced)
  screenshotHash   String   // SHA-256 for deduplication

  activeApp        Json     // { bundle_id, name, window_title }
  activeUrl        String?  // Browser URL if applicable
  triggerType      String   // click | keypress | app_switch | url_change | periodic
  mousePosition    Json?    // { x, y }
  keyboardModifiers Json?   // ["Cmd", "Shift", ...]
  screenDimensions Json     // { width, height, scale }

  user             User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  workflow         Workflow @relation(fields: [workflowId], references: [id], onDelete: Cascade)
  analyses         Analysis[]
  stepReferences   Step[]

  createdAt        DateTime @default(now())

  @@index([userId, timestamp(sort: Desc)])
  @@index([workflowId, position])
  @@index([screenshotHash])
}
```

**Removed fields** (compared to current):
- `ocrText` — OCR removed entirely
- `uiElements` — Rule-based UI element detection removed
- `screenState` — Rule-based screen state classification removed
- `appCategory` — Rule-based app categorization removed
- `processedAt` — No cloud processing step
- `taskId` — Task assignment happens via TaskExecution, not direct link
- `sequenceId` — Replaced by workflowId
- `positionInSequence` — Replaced by position (in workflow)

#### Analysis (NEW)

```prisma
model Analysis {
  id                   String   @id @default(uuid())
  workflowId           String
  captureId            String
  position             Int      // Matches capture position

  rawResponse          String   // Full unmodified AI response (JSON string)
  understanding        String   // Extracted narrative (free-form text)
  confidence           Float    // 0.0 to 1.0
  understandingChanged Boolean  @default(false)

  inputContext         Json     // { captureIds: [...], totalCaptures: N, sessionElapsed: "2m30s" }

  latencyMs            Int      // AI response time
  tokensUsed           Json     // { input, output, total }

  workflow             Workflow @relation(fields: [workflowId], references: [id], onDelete: Cascade)
  capture              Capture  @relation(fields: [captureId], references: [id], onDelete: Cascade)
  questions            Question[]

  createdAt            DateTime @default(now())

  @@index([workflowId, position])
  @@index([captureId])
}
```

#### Platform (NEW)

```prisma
model Platform {
  id              String   @id @default(uuid())
  userId          String

  name            String   // "Canvas LMS", "VS Code", "Gmail"
  type            String   // "app" | "website" | "both"
  identifiers     Json     // { bundleIds: [...], domains: [...] }

  knowledge       String   @default("")  // Free-form AI-generated text

  firstSeenAt     DateTime
  lastSeenAt      DateTime
  workflowCount   Int      @default(0)

  user            User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  taskPlatforms   TaskPlatform[]
  executionPlatforms TaskExecutionPlatform[]

  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt

  @@unique([userId, name])
  @@index([userId])
}
```

#### Task (REWORKED)

```prisma
model Task {
  id              String   @id @default(uuid())
  userId          String

  name            String
  description     String   @default("")  // Free-form AI-generated (see spec section 6.2)

  confidence      Float    @default(0.0) // 0.0 to 1.0
  userVerified    Boolean  @default(false)
  occurrenceCount Int      @default(0)

  firstSeenAt     DateTime
  lastSeenAt      DateTime

  parentTaskId    String?  // Self-referential for subtask hierarchy

  user            User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  parentTask      Task?    @relation("TaskSubtasks", fields: [parentTaskId], references: [id])
  subtasks        Task[]   @relation("TaskSubtasks")
  executions      TaskExecution[]
  taskPlatforms   TaskPlatform[]

  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt

  @@index([userId, lastSeenAt(sort: Desc)])
  @@index([userId, name])
  @@index([parentTaskId])
}
```

**Removed fields** (compared to current):
- `intent` (JSONB) — Folded into `description`
- `prerequisites` (JSONB) — Folded into `description`
- `outcomes` (JSONB) — Folded into `description`
- `appContexts` (JSONB) — Replaced by Platform relations
- `urlPatterns` (JSONB) — Replaced by Platform identifiers
- `isReusablePattern` — All Tasks are now patterns by definition
- `firstOccurrence` / `lastOccurrence` — Renamed to `firstSeenAt` / `lastSeenAt`

#### TaskPlatform (NEW — join table)

```prisma
model TaskPlatform {
  taskId     String
  platformId String

  task       Task     @relation(fields: [taskId], references: [id], onDelete: Cascade)
  platform   Platform @relation(fields: [platformId], references: [id], onDelete: Cascade)

  @@id([taskId, platformId])
}
```

#### TaskExecution (NEW — replaces Sequence-within-Task)

```prisma
model TaskExecution {
  id             String   @id @default(uuid())
  taskId         String
  workflowId     String
  userId         String

  startPosition  Int      // Capture position in workflow where task started
  endPosition    Int      // Capture position in workflow where task ended
  startedAt      DateTime
  endedAt        DateTime

  context        Json     // { specificGoal, inputs, outcome, notes }

  task           Task     @relation(fields: [taskId], references: [id], onDelete: Cascade)
  workflow       Workflow @relation(fields: [workflowId], references: [id], onDelete: Cascade)
  user           User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  steps          Step[]
  executionPlatforms TaskExecutionPlatform[]

  createdAt      DateTime @default(now())

  @@index([taskId, startedAt(sort: Desc)])
  @@index([workflowId])
  @@index([userId])
}
```

#### TaskExecutionPlatform (NEW — join table)

```prisma
model TaskExecutionPlatform {
  taskExecutionId String
  platformId      String

  taskExecution   TaskExecution @relation(fields: [taskExecutionId], references: [id], onDelete: Cascade)
  platform        Platform      @relation(fields: [platformId], references: [id], onDelete: Cascade)

  @@id([taskExecutionId, platformId])
}
```

#### Step (REWORKED — replaces SequenceStep)

```prisma
model Step {
  id               String   @id @default(uuid())
  taskExecutionId  String
  captureId        String
  position         Int      // Order within task execution

  description      String   // Free-form AI-generated narrative (see spec section 6.2)

  taskExecution    TaskExecution @relation(fields: [taskExecutionId], references: [id], onDelete: Cascade)
  capture          Capture       @relation(fields: [captureId], references: [id], onDelete: Cascade)

  createdAt        DateTime @default(now())

  @@index([taskExecutionId, position])
  @@index([captureId])
}
```

**Removed fields** (compared to current SequenceStep):
- `action` (JSONB: type/target/value) — Folded into `description`
- `intent` — Folded into `description`
- `reasoning` — Folded into `description`
- `expectedBefore` — Removed
- `expectedAfter` — Removed
- `alternativeTargets` (JSONB) — Removed
- `skipConditions` (JSONB) — Removed
- `sequenceId` — Replaced by `taskExecutionId`

#### Question (MODIFIED)

```prisma
model Question {
  id               String   @id @default(uuid())
  userId           String
  workflowId       String   // NEW (replaces captureId)
  analysisId       String?  // NEW (which AI analysis generated this)

  questionText     String
  suggestedAnswers Json?    // ["answer1", "answer2", ...]
  status           String   @default("pending")  // pending | answered | expired | dismissed
  answer           String?
  answeredAt       DateTime?
  expiresAt        DateTime?

  user             User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  workflow         Workflow @relation(fields: [workflowId], references: [id], onDelete: Cascade)
  analysis         Analysis? @relation(fields: [analysisId], references: [id])

  createdAt        DateTime @default(now())

  @@index([userId, status])
  @@index([workflowId])
  @@index([analysisId])
}
```

**Removed fields**:
- `captureId` — Replaced by `workflowId` + `analysisId`
- `questionType` (task_id/intent/context) — The AI decides question framing; no need to categorize

#### ApiUsage (MODIFIED)

```prisma
model ApiUsage {
  id            String   @id @default(uuid())
  userId        String
  workflowId    String?  // CHANGED from sequenceId

  service       String   @default("grok")
  operation     String   // "prompt_a" | "prompt_b" | "platform_update"
  model         String   @default("grok-4-1-fast")

  inputTokens   Int
  outputTokens  Int
  totalTokens   Int
  costCents     Float    // USD cents

  captureCount  Int?
  success       Boolean  @default(true)
  errorMessage  String?
  latencyMs     Int?

  source        String   @default("desktop")  // NEW: "desktop" (all calls now)

  user          User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  workflow      Workflow? @relation(fields: [workflowId], references: [id])

  createdAt     DateTime @default(now())

  @@index([userId, createdAt(sort: Desc)])
  @@index([workflowId])
}
```

#### User (MODIFIED — new relations)

Add to existing User model:

```prisma
model User {
  // ... existing fields unchanged ...

  workflows      Workflow[]
  platforms      Platform[]
  taskExecutions TaskExecution[]
  // captures, tasks, questions, apiKeys, apiUsages — already exist
}
```

#### Models Removed

| Model | Replaced By |
|-------|-------------|
| `Sequence` | `Workflow` |
| `SequenceStep` | `Step` (within `TaskExecution`) |

### 7.2 Local SQLite Schema Changes

Add new tables to `src/main/storage/database.ts`:

#### `workflows` table

```sql
CREATE TABLE IF NOT EXISTS workflows (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'recording',
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  capture_count INTEGER NOT NULL DEFAULT 0,
  analysis_count INTEGER NOT NULL DEFAULT 0,
  total_tokens_used INTEGER NOT NULL DEFAULT 0,
  summary TEXT,
  error_message TEXT,
  sync_status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now') * 1000)
);
CREATE INDEX idx_workflows_status ON workflows(status);
CREATE INDEX idx_workflows_sync ON workflows(sync_status);
```

#### `analyses` table

```sql
CREATE TABLE IF NOT EXISTS analyses (
  id TEXT PRIMARY KEY,
  workflow_id TEXT NOT NULL,
  capture_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  raw_response TEXT NOT NULL,
  understanding TEXT NOT NULL,
  confidence REAL NOT NULL,
  understanding_changed INTEGER NOT NULL DEFAULT 0,
  input_context TEXT NOT NULL,  -- JSON
  latency_ms INTEGER NOT NULL,
  tokens_used TEXT NOT NULL,    -- JSON
  sync_status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now') * 1000),
  FOREIGN KEY (workflow_id) REFERENCES workflows(id),
  FOREIGN KEY (capture_id) REFERENCES captures(id)
);
CREATE INDEX idx_analyses_workflow ON analyses(workflow_id, position);
CREATE INDEX idx_analyses_sync ON analyses(sync_status);
```

#### `questions` table (replace existing or add new)

```sql
CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY,
  workflow_id TEXT NOT NULL,
  analysis_id TEXT,
  question_text TEXT NOT NULL,
  suggested_answers TEXT,  -- JSON array
  status TEXT NOT NULL DEFAULT 'pending',
  answer TEXT,
  answered_at INTEGER,
  expires_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now') * 1000),
  FOREIGN KEY (workflow_id) REFERENCES workflows(id),
  FOREIGN KEY (analysis_id) REFERENCES analyses(id)
);
CREATE INDEX idx_questions_status ON questions(status);
CREATE INDEX idx_questions_workflow ON questions(workflow_id);
```

#### Modify `captures` table

```sql
-- Add columns
ALTER TABLE captures ADD COLUMN workflow_id TEXT REFERENCES workflows(id);
ALTER TABLE captures ADD COLUMN position INTEGER;

-- Remove task_session_id (replaced by workflow_id)
-- Note: SQLite doesn't support DROP COLUMN before 3.35.0
-- Handle via table recreation in migration
```

---

## 8. Cloud Backend Changes

### 8.1 Components Removed

| Component | Files | Reason |
|-----------|-------|--------|
| SQS queue system | `backend/src/lib/sqs.ts` | No background job queue |
| Worker handler | `backend/src/workers/handler.ts` | No cloud processing |
| OCR worker | `backend/src/workers/ocr.ts` | OCR removed entirely |
| Context extraction | `backend/src/workers/context.ts` | AI does this directly |
| Task detection | `backend/src/workers/tasks.ts` | AI does this at session end |
| Sequence building | `backend/src/workers/sequences.ts` | Replaced by Workflow concept |
| Understanding pipeline | `backend/src/workers/understanding/*` | All AI on desktop now |
| Grok client (cloud) | `backend/src/lib/grok.ts` | Grok called from desktop |

**AWS Resources to Decommission**:
- SQS queues (processing-high, processing-standard, processing-low)
- Worker Lambda functions
- AWS Textract permissions/configuration
- Grok API key stored in Lambda environment

### 8.2 New/Modified Endpoints

#### `POST /captures/batch` (MODIFIED)

Currently accepts capture metadata. Modified to also accept:

```typescript
interface CaptureUploadPayload {
  // Existing fields
  id: string;
  timestamp: number;
  screenshotUrl: string;
  screenshotHash: string;
  activeApp: { bundleId: string; name: string; windowTitle: string };
  activeUrl?: string;
  triggerType: string;
  mousePosition?: { x: number; y: number };
  keyboardModifiers?: string[];
  screenDimensions: { width: number; height: number; scale: number };

  // NEW fields
  workflowId: string;
  position: number;
}
```

Remove: The endpoint no longer queues SQS messages after storing captures.

#### `POST /workflows` (NEW)

Create a workflow record when a session starts.

```typescript
// Request
{ id: string; startedAt: string; }

// Response
{ id: string; status: "recording"; }
```

#### `PUT /workflows/:id` (NEW)

Update workflow status and summary when session ends.

```typescript
// Request
{
  status: "completed";
  endedAt: string;
  captureCount: number;
  analysisCount: number;
  totalTokensUsed: number;
  summary: string;
}
```

#### `POST /analyses/batch` (NEW)

Upload AI analyses from the desktop.

```typescript
// Request
{
  analyses: Array<{
    id: string;
    workflowId: string;
    captureId: string;
    position: number;
    rawResponse: string;
    understanding: string;
    confidence: number;
    understandingChanged: boolean;
    inputContext: object;
    latencyMs: number;
    tokensUsed: object;
    createdAt: string;
  }>;
}
```

Index `understanding` text in OpenSearch for the `nimbus_search_tasks` MCP tool.

#### `POST /tasks/batch` (NEW)

Upload task structures from Prompt B results.

```typescript
// Request
{
  tasks: Array<{
    id: string;
    name: string;
    description: string;
    confidence: number;
    occurrenceCount: number;
    firstSeenAt: string;
    lastSeenAt: string;
    parentTaskId?: string;
  }>;
  taskExecutions: Array<{
    id: string;
    taskId: string;
    workflowId: string;
    startPosition: number;
    endPosition: number;
    startedAt: string;
    endedAt: string;
    context: object;
  }>;
  steps: Array<{
    id: string;
    taskExecutionId: string;
    captureId: string;
    position: number;
    description: string;
  }>;
  platforms: Array<{
    id: string;
    name: string;
    type: string;
    identifiers: object;
    knowledge: string;
    firstSeenAt: string;
    lastSeenAt: string;
    workflowCount: number;
  }>;
  taskPlatforms: Array<{ taskId: string; platformId: string }>;
  executionPlatforms: Array<{ taskExecutionId: string; platformId: string }>;
}
```

Upsert logic:
- **Tasks**: If a task with the same `id` exists, update `description`, `confidence`, `occurrenceCount`, `lastSeenAt`. Otherwise create.
- **Platforms**: If a platform with the same `id` exists, update `knowledge`, `lastSeenAt`, `workflowCount`. Otherwise create.
- **TaskExecutions, Steps**: Always create (they're unique per workflow).

Index tasks and platforms in OpenSearch.

#### `GET /config/ai-key` (NEW)

Returns the Grok API key for the authenticated user's desktop app.

```typescript
// Response
{ key: string; expiresAt: string; }
```

Security:
- Requires valid Cognito JWT.
- Key is encrypted at rest in the backend configuration (AWS Secrets Manager or SSM Parameter Store).
- Response is HTTPS-only.
- Key may be rotated; desktop should handle `401` by re-fetching.

#### `POST /questions` (NEW)

Upload questions generated by the desktop AI.

```typescript
// Request
{
  id: string;
  workflowId: string;
  analysisId: string;
  questionText: string;
  suggestedAnswers: string[];
  status: string;
  answer?: string;
  answeredAt?: string;
  expiresAt: string;
}
```

#### `PUT /questions/:id` (MODIFIED)

Updated to accept answers from the desktop (currently only backend creates questions).

### 8.3 OpenSearch Index Changes

**Current indices**: Index OCR text from captures.

**New indices**:

| Index | Document Type | Searchable Fields |
|-------|--------------|-------------------|
| `tasks` | Task | `name`, `description` |
| `platforms` | Platform | `name`, `knowledge` |
| `analyses` | Analysis | `understanding` |

**Removed indices**: Any index over `ocrText`.

**Indexing trigger**: The `POST /tasks/batch` and `POST /analyses/batch` endpoints index documents into OpenSearch inline (no SQS queue needed — these are small, infrequent batch operations).

---

## 9. MCP API Redesign

### 9.1 Tool Overview

| Tool | Purpose | Searches |
|------|---------|----------|
| `nimbus_search_tasks` | Find task patterns by query | Task names + descriptions (OpenSearch) |
| `nimbus_get_task` | Get full task details + examples | Task + TaskExecutions + Steps + Platforms |
| `nimbus_search_platforms` | Find platforms by name/query | Platform names + knowledge (OpenSearch) |
| `nimbus_get_platform` | Get full platform knowledge + related tasks | Platform + linked Tasks |
| `nimbus_ask_user` | Queue a question for the user | N/A |

### 9.2 Tool Specifications

#### `nimbus_search_tasks`

**File**: `backend/src/handlers/mcp/search-tasks.ts` (new, replaces `search-workflows.ts`)

**Input**:

```json
{
  "query": "string (required) — natural language search query",
  "platform_filter": "string (optional) — filter by platform name",
  "limit": "number (optional, default 5, max 20)"
}
```

**Process**:
1. Search OpenSearch `tasks` index with `query` against `name` and `description`.
2. If `platform_filter` provided, join with `TaskPlatform` + `Platform` and filter by platform name.
3. Return matched tasks sorted by relevance score.

**Output**:

```json
{
  "tasks": [
    {
      "id": "uuid",
      "name": "string",
      "description": "string (full AI-generated description)",
      "confidence": 0.95,
      "occurrence_count": 12,
      "last_performed": "ISO 8601 datetime",
      "platforms": ["Canvas LMS", "Finder"]
    }
  ],
  "total_matches": 1
}
```

#### `nimbus_get_task`

**File**: `backend/src/handlers/mcp/get-task.ts` (new, replaces `get-workflow-steps.ts`)

**Input**:

```json
{
  "task_id": "string (required) — UUID of the task",
  "include_executions": "number (optional, default 0, max 5) — number of recent executions to include"
}
```

**Process**:
1. Fetch Task by ID.
2. Fetch linked Platforms via `TaskPlatform` join.
3. Fetch subtasks (child Tasks where `parentTaskId` matches).
4. If `include_executions > 0`, fetch that many recent TaskExecutions (ordered by `startedAt` DESC), each with their Steps and linked Platforms.
5. For each Step, include `capture.screenshotUrl` for the screenshot reference.

**Output**:

```json
{
  "task": {
    "id": "uuid",
    "name": "string",
    "description": "string",
    "confidence": 0.95,
    "occurrence_count": 12,
    "platforms": [
      {
        "id": "uuid",
        "name": "Canvas LMS",
        "knowledge": "string (full platform knowledge)"
      }
    ],
    "subtasks": [
      { "id": "uuid", "name": "string", "description": "string" }
    ]
  },
  "recent_executions": [
    {
      "id": "uuid",
      "performed_at": "ISO 8601",
      "context": "string (specific_goal + outcome summary)",
      "steps": [
        {
          "position": 1,
          "description": "string (natural language step)",
          "screenshot_url": "string (S3 URL)"
        }
      ]
    }
  ]
}
```

#### `nimbus_search_platforms`

**File**: `backend/src/handlers/mcp/search-platforms.ts` (new)

**Input**:

```json
{
  "query": "string (required) — platform name or natural language query",
  "limit": "number (optional, default 5, max 20)"
}
```

**Process**:
1. Search OpenSearch `platforms` index with `query` against `name` and `knowledge`.
2. For each result, fetch related tasks (top 5 by `occurrenceCount`).

**Output**:

```json
{
  "platforms": [
    {
      "id": "uuid",
      "name": "string",
      "type": "website",
      "knowledge": "string (full knowledge text)",
      "workflow_count": 8,
      "last_seen": "ISO 8601",
      "related_tasks": [
        { "id": "uuid", "name": "string", "occurrence_count": 15 }
      ]
    }
  ],
  "total_matches": 1
}
```

#### `nimbus_get_platform`

**File**: `backend/src/handlers/mcp/get-platform.ts` (new)

**Input**:

```json
{
  "platform_id": "string (required) — UUID of the platform",
  "include_tasks": "boolean (optional, default false)"
}
```

**Process**:
1. Fetch Platform by ID.
2. If `include_tasks`, fetch all linked Tasks via `TaskPlatform` join.

**Output**:

```json
{
  "platform": {
    "id": "uuid",
    "name": "string",
    "type": "string",
    "identifiers": { "bundleIds": [], "domains": [] },
    "knowledge": "string",
    "workflow_count": 15,
    "first_seen": "ISO 8601",
    "last_seen": "ISO 8601"
  },
  "tasks": [
    { "id": "uuid", "name": "string", "occurrence_count": 12 }
  ]
}
```

#### `nimbus_ask_user`

**File**: `backend/src/handlers/mcp/ask-user.ts` (modified from existing)

**Input**:

```json
{
  "question": "string (required)",
  "context": "string (optional) — why the agent is asking",
  "suggested_answers": ["string"]
}
```

**Process**:
1. Create Question record (no `workflowId` or `analysisId` — this is an agent-initiated question, not an AI-during-session question).
2. Set `expiresAt` to 24 hours from now.
3. Return `question_id` for polling.

**Output**:

```json
{
  "question_id": "uuid",
  "status": "queued"
}
```

**Polling**: Agent calls `GET /mcp/v1/questions/:id` to check status.

### 9.3 MCP Tool Removal

| Removed Tool | Replaced By |
|-------------|-------------|
| `nimbus_search_workflows` | `nimbus_search_tasks` |
| `nimbus_get_workflow_steps` | `nimbus_get_task` |
| `nimbus_get_context` | `nimbus_search_platforms` + `nimbus_get_task` |

### 9.4 Rate Limits (Unchanged)

Existing rate limits from `backend/src/lib/rate-limit.ts` apply to all new MCP tools:

| Limit | Value |
|-------|-------|
| Per minute | 100 requests |
| Per hour | 1,000 requests |
| Per day | 10,000 requests |

---

## 10. Sync Engine Changes

### 10.1 Modified Sync Flow

**File**: `src/main/sync/api-client.ts`

The sync engine currently uploads captures (screenshots + metadata) to the cloud. It must now also upload:

1. **Workflow records** — when a session starts and when it ends
2. **Analysis records** — as they're generated during a session
3. **Final results** — tasks, task executions, steps, platforms after Prompt B

### 10.2 New API Client Methods

```typescript
interface SyncApiClient {
  // Existing (unchanged)
  prepareUpload(hashes: string[]): Promise<PresignedUrlResponse>;
  uploadToS3(url: string, buffer: Buffer): Promise<void>;
  submitCaptureBatch(captures: CapturePayload[]): Promise<void>;

  // New
  createWorkflow(workflow: WorkflowPayload): Promise<void>;
  updateWorkflow(id: string, update: WorkflowUpdatePayload): Promise<void>;
  submitAnalysesBatch(analyses: AnalysisPayload[]): Promise<void>;
  submitSessionResults(results: SessionResultsPayload): Promise<void>;
  submitQuestion(question: QuestionPayload): Promise<void>;
  updateQuestion(id: string, update: QuestionUpdatePayload): Promise<void>;
  getAiKey(): Promise<{ key: string; expiresAt: string }>;
}
```

### 10.3 Sync Priority

| Data Type | Priority | Timing |
|-----------|----------|--------|
| Screenshots (S3) | Standard | During session (existing behavior) |
| Capture metadata | Standard | During session (existing behavior) |
| Workflow creation | Immediate | At session start |
| Analyses | Standard | As generated during session |
| Questions | Immediate | When generated |
| Question answers | Immediate | When user answers |
| Workflow completion | Immediate | At session end |
| Session results (tasks, steps, platforms) | Immediate | After Prompt B completes |

### 10.4 Offline Behavior

If offline during a session:
- Captures still save locally (existing behavior).
- AI calls still proceed (Grok API requires internet — if offline, queue captures for AI processing when back online).
- All sync data queues locally and uploads when connectivity returns.
- The `sync_status` column on `workflows`, `analyses`, and `captures` tables tracks what needs syncing.

---

## 11. Frontend Changes

### 11.1 Store Changes

#### `workflow-store.ts` (NEW — replaces parts of `task-sessions-store.ts`)

```typescript
interface WorkflowStore {
  activeWorkflow: WorkflowState | null;
  recentWorkflows: WorkflowSummary[];
  isLoading: boolean;

  // Actions
  startWorkflow: () => Promise<void>;
  stopWorkflow: () => Promise<void>;
  fetchRecentWorkflows: () => Promise<void>;
}
```

#### `questions-store.ts` (MODIFIED)

- Questions are now linked to workflows, not captures.
- Questions arrive via IPC from the AI service, not from polling the cloud.
- Remove cloud polling interval (30s). Questions come in real-time via IPC events.

#### `task-store.ts` (MODIFIED)

- Tasks now have `description` (free-form) instead of `intent`, `prerequisites`, `outcomes`.
- Tasks have `platforms[]` relation.
- Task detail view shows `TaskExecution` history with steps.

#### `captures-store.ts` (MODIFIED)

- Captures are now scoped to workflows.
- Remove `ocrText`, `uiElements`, `screenState`, `appCategory` from capture display.

### 11.2 UI Component Changes

#### Timeline View

The timeline currently shows captures grouped by time. It should now also show:
- Which workflow each capture belongs to
- The AI's `understanding` for each capture (from the linked Analysis)
- Confidence indicator

#### Tasks View

Currently shows rule-detected tasks with `intent`, `prerequisites`, `outcomes` fields. Replace with:
- Task `name` and `description` (single free-form field)
- Platform tags
- Occurrence count and confidence
- Expandable list of recent TaskExecutions, each with Steps

#### Questions Page

No structural change. Questions still show `questionText`, `suggestedAnswers`, and status. The source changes (from cloud worker → desktop AI), but the UI doesn't need to know.

#### Settings > Capture

No changes. Frequency, trigger toggles remain the same.

#### Settings > General

Question mode selector remains the same (silent, curious, interactive, off). The behavior of each mode is defined in the Prompt A system prompt, not in the frontend.

### 11.3 Recording Status Display

The floating recorder panel and sidebar recording indicator should show:
- Recording active/paused
- Capture count
- Analysis count (new — shows how many AI analyses have been performed)
- Current AI status: "Analyzing..." / "Understanding..." / idle

---

## 12. IPC Channel Changes

### 12.1 New IPC Channels

Add to `src/preload/index.ts`:

```typescript
// Session/Workflow
session: {
  start: () => Promise<{ workflowId: string }>;
  stop: () => Promise<void>;
  getState: () => Promise<SessionState>;
  onStarted: (callback: (workflowId: string) => void) => void;
  onProcessing: (callback: () => void) => void;
  onCompleted: (callback: (summary: SessionSummary) => void) => void;
  onError: (callback: (error: string) => void) => void;
}

// AI Analysis
ai: {
  getLatestAnalysis: () => Promise<AnalysisRecord | null>;
  getAnalysesForWorkflow: (workflowId: string) => Promise<AnalysisRecord[]>;
  onNewAnalysis: (callback: (analysis: AnalysisRecord) => void) => void;
  getStatus: () => Promise<'idle' | 'analyzing' | 'processing_session'>;
  onStatusChange: (callback: (status: string) => void) => void;
}
```

### 12.2 Modified IPC Channels

```typescript
// Recording (modified — now ties to session)
recording: {
  start: () => Promise<{ workflowId: string }>;  // CHANGED: returns workflowId
  stop: () => Promise<void>;                       // CHANGED: triggers Prompt B
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  getStatus: () => Promise<RecordingStatus>;
}

// Questions (modified — questions arrive via IPC, not polling)
questions: {
  // Remove: getPending, getStats, getPendingCount, createMock
  // Keep: getQuestion, answer, dismiss, snooze
  // Add:
  onNewQuestion: (callback: (question: Question) => void) => void;
  // The existing onNewQuestion stays but now fires from desktop AI, not cloud polling
}
```

### 12.3 Removed IPC Channels

```typescript
// Remove task_sessions (replaced by session/workflow)
storage.taskSessions.start/end/delete/getActive/list/onChanged
```

---

## 13. File-Level Change Manifest

### New Files

| File | Purpose |
|------|---------|
| `src/main/ai/grok.ts` | Grok API client for desktop |
| `src/main/ai/session-ai.ts` | Real-time AI orchestrator |
| `src/main/ai/session.ts` | Session state manager |
| `src/main/ai/prompts.ts` | Prompt A and Prompt B templates |
| `src/renderer/stores/workflow-store.ts` | Workflow state management |
| `backend/src/handlers/workflows.ts` | Workflow CRUD endpoints |
| `backend/src/handlers/analyses.ts` | Analysis upload endpoint |
| `backend/src/handlers/mcp/search-tasks.ts` | MCP search tasks tool |
| `backend/src/handlers/mcp/get-task.ts` | MCP get task tool |
| `backend/src/handlers/mcp/search-platforms.ts` | MCP search platforms tool |
| `backend/src/handlers/mcp/get-platform.ts` | MCP get platform tool |
| `backend/src/handlers/config.ts` | AI key provisioning endpoint |

### Modified Files

| File | Changes |
|------|---------|
| `prisma/schema.prisma` | Full data model redesign (see Section 7) |
| `src/main/storage/database.ts` | Add workflow, analysis, question tables to SQLite |
| `src/main/storage/service.ts` | Add methods for workflows, analyses |
| `src/main/sync/api-client.ts` | Add methods for uploading analyses, workflows, session results |
| `src/main/sync/ipc.ts` | Handle new sync data types |
| `src/main/ipc-handlers.ts` | Add AI and session IPC handlers |
| `src/preload/index.ts` | Expose new IPC channels (session, ai) |
| `src/renderer/stores/task-store.ts` | Adapt to new Task model |
| `src/renderer/stores/questions-store.ts` | Remove cloud polling, use IPC events |
| `src/renderer/stores/captures-store.ts` | Scope captures to workflows |
| `src/renderer/stores/settings-store.ts` | No schema change; questionMode values unchanged |
| `backend/src/handlers/captures/index.ts` | Accept workflowId + position in capture batch; remove SQS queuing |
| `backend/src/handlers/mcp/ask-user.ts` | Adapt to new Question model |
| `backend/src/lib/opensearch.ts` | Index tasks + platforms instead of OCR text |
| `docs/SYSTEM-OVERVIEW.md` | Full rewrite to reflect new architecture |

### Removed Files

| File | Reason |
|------|--------|
| `backend/src/lib/sqs.ts` | No background job queue |
| `backend/src/lib/grok.ts` | Grok calls from desktop now |
| `backend/src/workers/handler.ts` | No cloud processing |
| `backend/src/workers/ocr.ts` | OCR removed |
| `backend/src/workers/context.ts` | AI does context extraction |
| `backend/src/workers/tasks.ts` | AI does task detection |
| `backend/src/workers/sequences.ts` | Replaced by Workflow concept |
| `backend/src/workers/understanding/index.ts` | All AI on desktop |
| `backend/src/workers/understanding/intent.ts` | Merged into Prompt A |
| `backend/src/workers/understanding/actions.ts` | Merged into Prompt A |
| `backend/src/workers/understanding/reasoning.ts` | Merged into Prompt A |
| `backend/src/workers/understanding/task-detection.ts` | Merged into Prompt B |
| `backend/src/workers/understanding/subtasks.ts` | Merged into Prompt B |
| `backend/src/handlers/mcp/search-workflows.ts` | Replaced by search-tasks |
| `backend/src/handlers/mcp/get-workflow-steps.ts` | Replaced by get-task |
| `backend/src/handlers/mcp/get-context.ts` | Replaced by search-platforms + get-task |

---

## 14. Migration Strategy

### 14.1 Database Migration

**PostgreSQL (Prisma)**:

1. Create new models (`Workflow`, `Analysis`, `Platform`, `TaskExecution`, `Step`, `TaskPlatform`, `TaskExecutionPlatform`) in a single migration.
2. Add `workflowId` and `position` to `Capture` (nullable initially).
3. Modify `Question` — add `workflowId`, `analysisId`; make `captureId` nullable (deprecated).
4. Modify `ApiUsage` — rename `sequenceId` to `workflowId`, add `source`.
5. Modify `Task` — remove `intent`, `prerequisites`, `outcomes`, `appContexts`, `urlPatterns`, `isReusablePattern`; rename timing fields.
6. In a follow-up migration (after old data is migrated or discarded): drop `Sequence`, `SequenceStep`, and the removed columns from `Capture`.

**Data Migration**:

Existing data (captures with OCR text, rule-based tasks, sequences) can either be:
- **Discarded**: Start fresh. Simple but loses history.
- **Migrated**: Convert existing Sequences → Workflows, SequenceSteps → Steps. Task descriptions would be empty (AI hasn't generated them). OCR text on captures would be ignored.

Recommendation: **Discard old processed data**. Keep raw captures (screenshots in S3, basic metadata in PostgreSQL) but drop the OCR/rule-based analysis results. Users can re-record to build up the new task and platform knowledge. The old data's quality (OCR text, rigid task boundaries) is incompatible with the new model's expectations.

**Local SQLite**:

1. Add `workflows`, `analyses`, `questions` tables.
2. Add `workflow_id` and `position` columns to `captures`.
3. Remove `task_session_id` from `captures`.
4. Drop `task_sessions` table (replaced by `workflows`).

### 14.2 Rollout Strategy

1. **Feature flag**: Wrap the new AI service behind a feature flag. The old sync + cloud processing path stays functional until the new path is validated.
2. **Parallel operation**: During testing, run both paths — old cloud processing and new desktop AI — and compare results.
3. **Kill switch**: If desktop AI costs are unexpectedly high, the backend can revoke the AI key and disable desktop AI calls.

---

## 15. Implementation Phases

### Phase 1: Data Model & Local Infrastructure

**Scope**: New Prisma schema, local SQLite schema, session manager, Workflow store.

**Files**:
- `prisma/schema.prisma` — Full redesign
- `src/main/storage/database.ts` — New tables
- `src/main/ai/session.ts` — Session state manager
- `src/renderer/stores/workflow-store.ts` — New store

**Deliverable**: App can create and manage recording sessions (Workflows) locally. No AI yet — just the data infrastructure.

### Phase 2: Desktop AI Service

**Scope**: Grok client, Prompt A, real-time analysis during sessions.

**Files**:
- `src/main/ai/grok.ts` — API client
- `src/main/ai/prompts.ts` — Prompt templates
- `src/main/ai/session-ai.ts` — AI orchestrator
- `src/main/ipc-handlers.ts` — AI IPC channels
- `src/preload/index.ts` — Expose AI channels

**Deliverable**: During a recording session, each capture triggers a Grok call. Analyses are stored locally. Questions are generated and shown to the user.

### Phase 3: Session-End Processing

**Scope**: Prompt B, task/step/platform creation, knowledge accumulation.

**Files**:
- `src/main/ai/session-ai.ts` — Add Prompt B logic
- `src/main/ai/prompts.ts` — Prompt B template
- `src/main/storage/database.ts` — Task/step/platform storage

**Deliverable**: When user stops recording, the AI organizes the session into tasks, steps, and platform knowledge.

### Phase 4: Sync Engine Updates

**Scope**: Upload analyses, workflows, tasks, platforms to the cloud.

**Files**:
- `src/main/sync/api-client.ts` — New upload methods
- `backend/src/handlers/workflows.ts` — New endpoint
- `backend/src/handlers/analyses.ts` — New endpoint
- `backend/src/handlers/captures/index.ts` — Modified endpoint

**Deliverable**: All desktop-generated data syncs to the cloud.

### Phase 5: MCP API Redesign

**Scope**: New 5-tool MCP API, OpenSearch re-indexing.

**Files**:
- `backend/src/handlers/mcp/search-tasks.ts` — New
- `backend/src/handlers/mcp/get-task.ts` — New
- `backend/src/handlers/mcp/search-platforms.ts` — New
- `backend/src/handlers/mcp/get-platform.ts` — New
- `backend/src/handlers/mcp/ask-user.ts` — Modified
- `backend/src/lib/opensearch.ts` — Re-index

**Deliverable**: AI agents can query the new task and platform knowledge via MCP.

### Phase 6: Cloud Cleanup & Frontend Polish

**Scope**: Remove cloud processing infrastructure, update frontend views.

**Files**:
- Remove `backend/src/workers/` directory
- Remove `backend/src/lib/sqs.ts`, `backend/src/lib/grok.ts`
- Update renderer components for new data model
- Update `docs/SYSTEM-OVERVIEW.md`

**Deliverable**: Clean architecture — no dead code, no unused cloud resources.

---

## 16. Testing Strategy

### 16.1 Unit Tests

| Component | Test Focus |
|-----------|-----------|
| `src/main/ai/grok.ts` | API call construction, error handling, retry logic, token counting |
| `src/main/ai/session.ts` | Session lifecycle, state transitions, capture accumulation |
| `src/main/ai/session-ai.ts` | Sliding window logic, deduplication gate, concurrency control, Prompt A/B construction |
| `src/main/ai/prompts.ts` | Prompt template rendering with different question modes, input contexts |
| `src/main/storage/database.ts` | New table CRUD operations |
| Backend handlers | Request validation, response format, upsert logic |
| MCP tools | Query parsing, response assembly, OpenSearch integration |

### 16.2 Integration Tests

| Scenario | What to Verify |
|----------|---------------|
| Full session lifecycle | Start → capture × N → stop → Prompt B → tasks created |
| Question flow | AI generates question → user answers → answer included in next Prompt A call |
| Platform accumulation | Two sessions on same platform → knowledge merged |
| Task pattern recognition | Same task performed twice → existing Task updated, not duplicated |
| Offline resilience | Capture while offline → AI queued → back online → AI processes queue |
| Sync flow | Desktop creates workflow + analyses + tasks → all synced to cloud |

### 16.3 Manual Testing

| Scenario | Steps |
|----------|-------|
| Real-time analysis quality | Record a 5-minute session → verify AI analyses are coherent and accurate |
| Task detection accuracy | Record a session with 2–3 distinct tasks → verify Prompt B correctly identifies boundaries |
| Platform knowledge quality | Record 3 sessions using the same app → verify platform knowledge accumulates correctly |
| MCP agent flow | Use an AI agent to query `search_tasks` → `get_task` → verify the agent gets useful information |
| Cost monitoring | Record a 1-hour session → verify token usage and cost are within estimates |

---

## 17. Risk Assessment

| Risk | Impact | Likelihood | Mitigation |
|------|--------|-----------|------------|
| Grok API costs higher than estimated | High | Medium | Token budget monitoring per session. Alert user if approaching threshold. Kill switch via backend key revocation. |
| Grok API rate limits during heavy use | Medium | Low | 480 req/min is generous (1 req/5s = 12/min). Only at risk with multiple concurrent users on same key. |
| AI analysis quality inconsistent | Medium | Medium | Prompt iteration. Store `rawResponse` so analysis can be re-parsed if prompts improve. Confidence scores flag low-quality analyses. |
| Large sessions overwhelm Prompt B | High | Medium | Limit session duration or capture count. Summarize analyses if full chain exceeds token limit (instead of sending all raw responses, send summarized versions for older analyses). |
| Platform matching creates duplicates | Low | Medium | Fuzzy matching + user merge capability. Duplicates are annoying but not destructive. |
| Migration breaks existing users | High | Low | Feature flag for gradual rollout. Old data discarded (not migrated) — clean break. |
| Offline sessions lose AI context | Medium | Low | Queue captures locally. When back online, run AI on queued captures in batch. First call after reconnection gets all queued screenshots. |
| Main process performance impact | Medium | Low | AI calls are async I/O, not CPU-bound. Image base64 encoding is the main CPU cost (~10ms per image). Use `p-limit(1)` to avoid concurrent Grok calls. |

---

## 18. Key Numbers

### Unchanged

| Setting | Value |
|---------|-------|
| Periodic capture interval | 5s (user-configurable 1–10s) |
| Click debounce | 100ms |
| Keypress debounce | 500ms |
| Active window poll interval | 500ms |
| Browser URL poll interval | 1s |
| Screenshot compression | WebP, quality 80, max 1920px |
| Deduplication threshold | 95% (SHA-256 hash) |
| Default storage limit | 10GB |
| Sync batch size | 100 max |
| Concurrent upload streams | 5 |
| Sync retry max | 5 attempts |
| MCP rate limit | 100/min, 1000/hr, 10000/day |

### New

| Setting | Value |
|---------|-------|
| First AI call delay | 20s after session start |
| AI sliding window | Last 5 screenshots |
| AI concurrency | 1 (sequential calls) |
| AI retry attempts | 3 (exponential: 1s → 2s → 4s) |
| AI pause after repeated failure | 60s |
| AI model | grok-4-1-fast |
| AI temperature | 0.3 |
| AI key refresh interval | 24 hours |
| Estimated cost per AI call | ~$0.003 |
| Estimated cost per hour (5s interval) | ~$2.16 |
| Question expiry | 24 hours |

### Removed

| Setting | Value | Reason |
|---------|-------|--------|
| SQS queue delay | 0–30s | No SQS |
| Lambda cold start | 0–15s | No Lambda |
| Task boundary gap | 2 min | AI detects tasks |
| Max task duration | 4 hours | AI detects tasks |
| App switch task boundary | 30s | AI detects tasks |
| Sequence boundary gap | 5 min | No sequences |
| AI batch size | 20 captures | Per-capture AI now |
| Question polling interval | 30s | Real-time IPC now |
| OCR processing time | 3–5s | No OCR |
