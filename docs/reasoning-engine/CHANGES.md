# Reasoning Engine: Changes

> **This document has been superseded by [reasoning-refactor-spec.md](./reasoning-refactor-spec.md).**
> The changes described here have been implemented. See the spec for the complete technical specification.

This document describes what the system currently does and what it needs to change to.

---

## Change 1: Move AI Processing from Cloud to Desktop

### Current State

When a screenshot is captured, it goes through this path:

1. Desktop captures screenshot
2. Desktop compresses and saves it locally (SQLite)
3. Desktop uploads screenshot to S3 (Amazon cloud storage)
4. A message goes into SQS (Amazon's to-do list for background jobs)
5. A Lambda function (Amazon's cloud computer) picks up the message
6. Lambda runs OCR, context extraction, task detection, sequence building
7. Lambda calls Grok AI for understanding

This takes **25–75 seconds** from capture to AI analysis.

The reason it's this slow:
- SQS adds 0–30 seconds of queue delay depending on priority
- Lambda has a cold start delay (0–15 seconds if the cloud computer was asleep)
- S3 upload adds 2–5 seconds
- OCR adds 3–5 seconds

### Desired State

The desktop app calls Grok directly. No Lambda, no SQS, no cloud processing.

1. Desktop captures screenshot
2. Desktop calls Grok immediately with the screenshot image + metadata

The cloud still exists, but only for **storage** — screenshots, metadata, and AI analyses are uploaded continuously so that MCP API consumers can query them. The cloud does **zero processing**.

### What This Removes

| Component | File(s) | Why it's removed |
|-----------|---------|-----------------|
| SQS queue system | `backend/src/lib/sqs.ts` | No more background job queue needed |
| Lambda worker handler | `backend/src/workers/handler.ts` | No more cloud processing |
| OCR worker | `backend/src/workers/ocr.ts` | See Change 2 |
| Context extraction worker | `backend/src/workers/context.ts` | AI does this directly |
| Task detection worker | `backend/src/workers/tasks.ts` | See Change 3 |
| Sequence building worker | `backend/src/workers/sequences.ts` | AI organizes this at session end |
| Understanding pipeline (cloud) | `backend/src/workers/understanding/*` | Replaced by desktop AI calls |
| Grok client (cloud) | `backend/src/lib/grok.ts` | Grok is called from desktop now |

### What This Adds

| Component | Location | Purpose |
|-----------|----------|---------|
| Grok client (desktop) | `src/main/ai/grok.ts` (new) | Calls Grok API directly from Electron main process |
| Real-time AI service | `src/main/ai/session-ai.ts` (new) | Manages the sliding window of screenshots and AI calls during a session |
| Session manager | `src/main/ai/session.ts` (new) | Tracks session state (start/stop, accumulated analyses) |

### API Key

The app provides the Grok API key — the developer pays API costs. The key is fetched from the backend on login and stored locally. Users do not need their own xAI account.

---

## Change 2: Remove OCR Entirely

### Current State

Every screenshot goes through AWS Textract (Amazon's text-reading service). Textract:
- Extracts all visible text from the screenshot
- Returns each line/word with a confidence score and position on screen
- This text is then sent to Grok as plain text (not the image)

So the AI never sees the actual screenshot. It only sees extracted text like:

```
"File Edit View Insert Format Tools Help
Untitled document
The quick brown fox jumps over the lazy dog"
```

### Desired State

Remove OCR completely. Send the actual screenshot image directly to Grok.

Grok 4.1 is multimodal — it can look at images and understand what's on screen. Sending the actual screenshot gives the AI:
- Visual layout and hierarchy (what's a button vs. a heading vs. body text)
- Colors, icons, loading spinners, error states
- Spatial relationships (what's next to what)
- Everything OCR captured, plus everything OCR missed

### What About Search Indexing?

Currently, OCR text feeds into OpenSearch for the MCP API's `search-workflows` endpoint. Without OCR, the AI's analysis text (which describes what's on screen) becomes the searchable content instead. The AI's descriptions are arguably better for search than raw OCR text anyway.

---

## Change 3: AI-Powered Task Detection (End of Session Only)

### Current State

Task detection is **rule-based** and happens **during** cloud processing, **before** the AI sees anything. The rules are:

- If there's a gap of more than 2 minutes between captures → new task (confidence 0.9)
- If it's the first capture ever → new task (confidence 1.0)
- If a task has been going for more than 4 hours → new task (confidence 0.7)
- If the user switches apps for more than 30 seconds → new task (confidence 0.7)

These rules decide task boundaries, then the AI processes captures within those boundaries. The AI never gets to challenge or override these boundaries.

### Desired State

Task detection is **AI-powered** and happens **at the end of a session** (when the user clicks Stop Recording).

During the session, the AI focuses on understanding what the user is doing in real-time (see Change 4). It doesn't try to organize anything into formal tasks yet.

After the session ends, a final API call sends all the accumulated AI analyses from throughout the session. The AI then:
- Identifies what distinct tasks the user performed
- Breaks each task into subtasks and steps
- Assigns intents (WHY the user did each thing)
- Determines the order and hierarchy
- Produces a confidence level for each task identification

This is like taking notes during a meeting (during-session), then organizing those notes into an agenda afterward (end-of-session).

### What This Removes

| Component | File(s) | Why it's removed |
|-----------|---------|-----------------|
| Rule-based task boundary detection | `backend/src/workers/tasks.ts` | Replaced by AI at session end |
| Rule-based sequence building | `backend/src/workers/sequences.ts` | AI organizes sequences at session end |
| Rule-based context extraction | `backend/src/workers/context.ts` | AI does context understanding directly |

---

## Change 4: Real-Time AI Processing During Sessions

### Current State

AI processing is a batch operation that happens after all captures are uploaded and processed through OCR, context extraction, task detection, and sequence building. The AI understanding pipeline uses **6 separate prompts**, each a separate Grok API call:

**During-session prompts (per capture):**
1. **Intent Inference** — "What were you trying to do?" (separate call per capture)
2. **Action Detection** — "What action did you take?" (separate call per capture pair)
3. **Step Reasoning** — "Why was this step necessary?" (separate call per capture)

**Post-analysis prompts (per sequence/task):**
4. **Task Detection** — "What tasks are in this sequence?" (separate call per sequence)
5. **Subtask Identification** — "What are the sub-steps?" (separate call per detected task)
6. **Batch Analysis** — Alternative mode that analyzes multiple captures at once

For a sequence of 10 captures, that's approximately 30+ API calls — 3 calls per capture for prompts 1-3, plus prompt 4, plus prompt 5 for each detected task.

### Desired State

**Two prompts total.** One used during the session, one used after.

#### Prompt A: Real-Time Understanding (during session)

Replaces the current 3 separate prompts (intent, action, reasoning) with **one unified prompt** that answers all three questions at once:
- What action did the user just take?
- What were they trying to do (intent)?
- How does this connect to what they've been doing (reasoning)?

There is no reason to ask these as 3 separate questions — they're all about the same screenshot and the AI can answer them together in one response.

#### Prompt B: Session Organization (after session ends)

Replaces the current 3 separate prompts (task detection, subtask identification, batch analysis) with **one unified prompt** that does all the organizing at once:
- What distinct tasks did the user perform?
- What are the subtasks and steps within each task?
- What are the intents behind each task and subtask?
- Are there reusable patterns across tasks?

There is no reason to first detect tasks, then separately identify subtasks, then separately look for patterns — the AI can do all of this in one pass.

---

### How the Two Prompts Work

#### Prompt A: First Call (20 seconds into session)

**When**: 20 seconds after the user clicks Start Recording.

**What Grok receives**:
- All screenshots captured so far (actual images, in chronological order)
- All metadata for each screenshot:
  - Active app name, bundle ID, window title
  - Active URL (if browser)
  - Trigger type (click, keypress, app switch, URL change, periodic)
  - Mouse position (x, y coordinates)
  - Screen dimensions
- The user's question mode preference (one line in the prompt)

**What Grok returns** (single unified response):
- For each screenshot: what action was taken, what the intent was, how it connects to what came before
- Overall analysis of what the user appears to be doing
- Confidence level (how sure it is)
- Reasoning (why it thinks this)
- Optionally: a question for the user (depending on question mode and confidence)

#### Prompt A: Subsequent Calls (after every new screenshot)

**When**: After every new non-duplicate screenshot is captured.

**What Grok receives**:
- The last 5 screenshots + their metadata
- Every previous AI analysis from this session (full responses, not summaries)
- Any questions that were answered since the last call, along with the user's answers
- The user's question mode preference

**What Grok returns** (single unified response):
- What action was taken, what the intent was, how it connects
- Updated analysis of what the user is currently doing
- Confidence level
- Reasoning
- Optionally: a question for the user
- Whether its understanding has changed from the previous analysis

#### Prompt B: Final Call (session ends)

**When**: User clicks Stop Recording.

**What Grok receives**:
- All AI analyses from the session (the full history of Prompt A responses)
- All questions asked during the session and the user's answers (if answered)
- The user's question mode preference

**What Grok returns** (single unified response):
- Organized breakdown of all tasks performed during the session
- Each task broken into subtasks and steps
- Intent for each task and subtask
- Reusable patterns identified across tasks
- Confidence levels
- Which screenshots belong to which task/step

---

### Prompt Comparison

| Aspect | Current (6 prompts) | New (2 prompts) |
|--------|---------------------|-----------------|
| During-session analysis | 3 separate calls per capture | 1 call per capture |
| Post-session organizing | 2-3 separate calls per sequence/task | 1 call at session end |
| Total calls for 10 captures | ~30+ | ~10 + 1 final |
| Total calls for 60 captures | ~180+ (if it even runs) | ~60 + 1 final |

### API Call Volume

| Scenario | Current System | New System |
|----------|---------------|------------|
| 5-minute session, 5s interval, 60 captures | ~180+ calls (after long delay) | ~60 calls (real-time) + 1 final |
| 1-hour session, 5s interval, 720 captures | Not processed (exceeds batch limits) | ~720 calls (real-time) + 1 final |

The new system makes fewer API calls per capture (1 instead of 3), and they happen in real-time instead of after a 25-75 second delay.

---

## Change 5: Question System Changes

### Current State

The question system has 4 modes stored in user settings:
- **silent**: Rarely asks, observes and infers
- **curious**: Asks when genuinely confused after observing
- **interactive**: More willing to ask for clarification
- **off**: Questions disabled, AI infers everything

Questions are generated by a separate process in the cloud and stored in the `questions` database table. They appear in the Questions page of the app.

### Desired State

Keep the same 4 modes. The behavior changes as follows:

Questions are now part of the AI's real-time analysis response. One line in the Grok prompt changes depending on the user's mode:

| Mode | Prompt line |
|------|------------|
| **silent** | "Do not ask the user any questions. Observe and infer silently. Only ask if you have absolutely no idea what is happening after many screenshots." |
| **curious** | "You may ask the user a question if you are genuinely confused about what they are doing, but try to figure it out on your own first. Wait at least several screenshots before asking." |
| **interactive** | "You may ask the user questions when you are unsure about what they are doing or why. Be conversational but not excessive." |
| **off** | "Do not ask the user any questions under any circumstances. Always infer on your own." |

The AI should be **patient**. It should try to infer what's going on over multiple screenshots before resorting to a question. It should not ask a question on every API call.

Questions still get stored in the `questions` table and displayed in the app's Questions page, but they are generated locally from the AI response instead of from a cloud worker.

---

## Change 6: Cloud Backend Becomes Storage-Only

### Current State

The cloud backend (AWS Lambda + SQS + S3 + PostgreSQL + OpenSearch) does:
1. **Storage**: S3 for screenshots, PostgreSQL for metadata
2. **Processing**: OCR, context extraction, task detection, sequence building, AI understanding
3. **API**: MCP endpoints for AI agent access, user management, API key management

### Desired State

The cloud backend does:
1. **Storage**: S3 for screenshots, PostgreSQL for metadata AND AI analyses
2. **API**: MCP endpoints for AI agent access, user management, API key management

All processing is removed. The cloud receives pre-processed data from the desktop app.

#### What the desktop uploads continuously during a session:
- Screenshots (to S3, same as before)
- Capture metadata (to PostgreSQL, same as before)
- AI analysis results (to PostgreSQL, **new** — these currently don't exist as a distinct upload)

#### What the desktop uploads after a session ends:
- Final task/subtask/step breakdown from the end-of-session AI call
- Updated task records, sequence records, sequence step records

### Backend Components That Stay

| Component | Purpose |
|-----------|---------|
| S3 storage | Screenshot image storage |
| PostgreSQL + Prisma | Structured data storage |
| OpenSearch | Full-text search (indexed from AI analyses instead of OCR text) |
| MCP API handlers | `search-workflows`, `get-task-details` for AI agent access |
| User management | Registration, auth, settings |
| API key management | MCP API key generation and validation |
| Rate limiting | MCP API rate limits |
| Auth (Cognito) | User authentication |

### Backend Components That Are Removed

| Component | Purpose | Why removed |
|-----------|---------|-------------|
| SQS queues | Job queuing | No cloud processing |
| Worker Lambda functions | OCR, context, tasks, sequences, understanding | Processing moved to desktop |
| Grok API client (backend) | AI calls | AI calls happen from desktop |
| AWS Textract integration | OCR | OCR removed entirely |

---

## Change 7: What Stays the Same

These parts of the system are not changing:

| Component | Files | Notes |
|-----------|-------|-------|
| Screen capture engine | `src/main/capture/screen-capture.ts` | Still captures screenshots the same way |
| Active window tracking | `src/main/capture/active-window.ts` | Still tracks app name, window title, bundle ID |
| Event detection | `src/main/capture/event-detector.ts` | Still detects clicks (100ms debounce), keypresses (500ms debounce) |
| URL tracking | `src/main/capture/url-tracker.ts` | Still extracts browser URLs via AppleScript |
| Privacy filter | `src/main/capture/privacy-filter.ts` | Still blocks password managers, incognito, sensitive windows |
| Frame deduplication | `src/main/capture/screen-capture.ts` | Still skips duplicate frames (MD5 hash comparison) |
| Image compression | `src/main/storage/compression.ts` | Still compresses PNG → WebP, quality 80, max 1920px |
| Local SQLite storage | `src/main/storage/database.ts` | Still saves captures locally first |
| Cloud sync (upload) | `src/main/sync/` | Still uploads to cloud, but now also uploads AI analyses |
| Prisma schema | `prisma/schema.prisma` | May need new fields for AI analyses, but core models stay |
| MCP API | `backend/src/handlers/mcp/` | Still serves AI agent queries |
| Auth system | Cognito + `backend/src/lib/auth.ts` | Still handles user login/registration |
| Frontend UI | `src/renderer/` | Questions page, settings, etc. still exist |
| Capture settings | Settings > Capture | Frequency, trigger toggles still configurable |
| Question modes | Settings > General | silent, curious, interactive, off — same 4 modes |

---

## Change 8: Data Model Redesign

The current database was designed for batch processing. The new architecture needs a database designed for a different purpose: **teaching an AI agent how to do things the user does.**

### The Core Question

What would an AI agent need to see in order to complete a task on the user's behalf?

Not a macro. Not exact pixel coordinates. The agent is intelligent — it needs to understand:
1. **What** the user was trying to do (the goal)
2. **Why** they were doing it (the intent, the context)
3. **How** they generally go about it (the approach — not exact steps)
4. **Where** they did it (which apps, which websites)
5. **What stays the same** every time (~70%)
6. **What changes** every time (~30%)

And critically: the agent might be asked to do something the user has **never recorded**. But if the agent knows how the platforms work (from other recordings), it can still figure it out. For example, the user recorded themselves submitting homework on Canvas. Now the agent is asked to check grades on Canvas. It's never seen that exact task — but it knows how to navigate Canvas.

This means **platform knowledge must be separate from task knowledge.**

### Current Data Models

| Model | Purpose | Problem |
|-------|---------|---------|
| **Capture** | Screenshot + metadata + OCR text | Has OCR fields that are being removed. Linked to Task/Sequence by rule-based detection. |
| **Task** | Named workflow with subtasks | Created by rule-based boundary detection. No concept of approach, variations, or platform tagging. |
| **Sequence** | Ordered captures within a task | Concept doesn't map to the new "Workflow" (recording session). Tied to exactly one Task. |
| **SequenceStep** | Action + intent + reasoning per capture | Populated by 3 separate AI prompts. No concept of what the agent would need. |
| **Question** | AI-generated question for user | Linked to individual captures. Works fine, needs minor changes. |
| **ApiUsage** | Cost tracking | Still needed. |
| **ApiKey** | MCP API access | No changes. |

### New Data Models

#### 1. Workflow (replaces Sequence)

**What it is**: A complete recording session from Start to Stop.

**Why it exists**: This is the raw material. Everything the user did between pressing Start and Stop lives here. A single Workflow can contain multiple tasks — the user might check email, then write code, then file expenses, all in one session.

```
Workflow
├── id
├── userId
├── status          → "recording" | "processing" | "completed"
├── startedAt       → when user clicked Start
├── endedAt         → when user clicked Stop
├── captureCount    → total screenshots taken
├── analysisCount   → total AI analyses performed
├── totalTokensUsed → total Grok tokens consumed
├── summary         → AI-generated summary of the entire session (from Prompt B)
│
├── captures[]      → all screenshots in this workflow
├── analyses[]      → all real-time AI analyses (Prompt A responses)
├── taskExecutions[] → tasks identified at session end (from Prompt B)
└── questions[]     → questions asked during this workflow
```

**Why this design**: The Workflow is the container. The user thinks in terms of "that recording I did this morning." Everything else (tasks, analyses, questions) hangs off of it.

#### 2. Capture (cleaned up)

**What it is**: A single screenshot with the metadata that was collected at capture time.

**What changes**:
- Remove: `ocrText`, `uiElements`, `screenState`, `appCategory`, `processedAt` (all OCR/rule-based fields)
- Remove: `taskId`, `sequenceId`, `positionInSequence` (task assignment happens differently now)
- Add: `workflowId` (belongs to a Workflow)
- Add: `position` (order within the workflow)

```
Capture
├── id
├── userId
├── workflowId       → which recording session
├── position         → order in the workflow (1, 2, 3...)
├── timestamp        → when the screenshot was taken
│
├── screenshotUrl    → S3 URL of the image
├── screenshotHash   → for deduplication
│
├── activeApp        → {bundle_id, name, window_title}
├── activeUrl        → browser URL (if applicable)
├── triggerType      → click | keypress | app_switch | url_change | periodic
├── mousePosition    → {x, y}
├── keyboardModifiers → ["Cmd", "Shift", etc.]
├── screenDimensions → {width, height, scale}
│
├── workflow         → relation to Workflow
├── analyses[]       → AI analyses that reference this capture
└── stepReferences[] → steps that reference this capture
```

**Why this design**: Captures are now purely raw data. No processing results live here. The AI's understanding lives in the Analysis model, and the organized task structure lives in TaskExecution/Step. The Capture is just "what was on screen at this moment."

#### 3. Analysis (new)

**What it is**: A single Prompt A response — what the AI understood at one moment during the workflow.

**Why it exists**: This is the real-time understanding log. Each entry represents "at this point during the recording, the AI thought the user was doing X." The full chain of these is sent to the final Prompt B call for task organization.

```
Analysis
├── id
├── workflowId       → which recording session
├── captureId        → the screenshot that triggered this analysis
├── position         → order in the workflow (matches capture position)
│
├── rawResponse      → the full, unmodified AI response text
│                      This is the ground truth. Everything below is
│                      extracted from this for querying purposes.
│
├── understanding    → what the AI thinks is happening RIGHT NOW
│                      (the overall picture, not just this one action)
│                      Free-form, AI-generated. This is the comprehensive
│                      rolling narrative — the AI's full understanding.
│
│                      Example (at position 8 in a workflow):
│                      "The user is submitting their CS101 programming
│                       assignment on Canvas. They opened Canvas from their
│                       bookmarks, navigated to CS101 > Assignments > HW3,
│                       uploaded homework3.py from their Downloads folder,
│                       and just clicked the Submit button. The confirmation
│                       page is now showing. This appears to be a routine
│                       homework submission — they've done this before based
│                       on how quickly they navigated through Canvas."
│
├── confidence       → 0.0 to 1.0
├── understandingChanged → did the AI's understanding change from the last analysis?
│
├── inputContext     → {captureIds: [...], totalCaptures: N, sessionElapsed: "2m30s"}
│                      which screenshots were sent to the AI for this analysis
│
├── question         → if the AI wants to ask the user something (or null)
│   ├── text         → "Are you submitting this for CS101 or CS201?"
│   └── suggestedAnswers → ["CS101", "CS201"]
│
├── createdAt        → when this analysis was generated
├── latencyMs        → how long the AI took to respond
├── tokensUsed       → {input, output, total}
│
├── workflow         → relation to Workflow
└── capture          → relation to Capture
```

**Why this design**:

1. **rawResponse is the source of truth**: The full AI response is stored as-is. The `understanding` field is extracted from it for querying. If we ever want to re-parse or change what we extract, the raw data is preserved.

2. **understanding is one free-form field, not fragmented**: Instead of splitting the AI's thinking into `action`, `intent`, `broaderGoal`, `reasoning`, `changeExplanation` — it's one coherent narrative. The AI's understanding is a flowing description, not a form to fill out. The AI writes what it thinks is happening, why, and how sure it is — in whatever way is most natural.

3. **inputContext tracks what the AI saw**: When debugging or improving, you need to know exactly what screenshots and metadata went into each analysis. Was it the first call (all screenshots) or a subsequent one (last 5)?

4. **understandingChanged is the only structured flag**: This boolean is useful for quickly scanning a workflow to find where the AI's understanding pivoted (e.g., "I thought they were browsing Reddit but now I realize they're researching for a paper"). Everything else about the change is in the narrative.

#### 4. Platform (new)

**What it is**: An app or website the user works with, accumulating knowledge over time.

**Why it exists**: This is the key insight — platform knowledge is reusable across tasks. The agent might never have seen a specific task, but if it knows how to navigate the platform, it can figure it out.

```
Platform
├── id
├── userId
│
├── name             → "Canvas LMS", "VS Code", "Gmail"
├── type             → "app" | "website" | "both"
├── identifiers      → {bundleIds: ["com.google.Chrome"], domains: ["canvas.university.edu"]}
│
├── knowledge        → free-form AI-generated text (updated after each workflow)
│                      The AI decides what's important about this platform.
│                      No predefined categories — just whatever the AI
│                      thinks an agent would need to know to use this platform.
│
│                      Example (after 3 workflows involving Canvas):
│                      "Canvas LMS is a learning management system accessed
│                       at canvas.university.edu. The dashboard shows enrolled
│                       courses as cards. Click a course name to enter it.
│                       Inside a course, the left sidebar has tabs: Assignments,
│                       Grades, People, Files, Discussions. The Assignments page
│                       lists all assignments with due dates. To submit, click
│                       the assignment name, then use the file upload area or
│                       text entry box. The Submit button must be clicked twice —
│                       once to open the submission form, once to actually submit.
│                       After submitting, a confirmation page shows with a
│                       timestamp. Login is through university SSO."
│
├── firstSeenAt      → when this platform first appeared in a recording
├── lastSeenAt       → most recent recording that used this platform
├── workflowCount    → how many workflows have used this platform
│
├── taskExecutions[] → all task executions that involved this platform
└── tasks[]          → all tasks associated with this platform (many-to-many)
```

**Why this design**:

1. **Knowledge is free-form, not rigid categories**: The AI decides what matters about a platform. A code editor's important details (keyboard shortcuts, panel layout, extension ecosystem) look nothing like a web app's (navigation structure, form patterns, login flow). Predefined fields like `loginMethod` or `uiPatterns` would force the AI into boxes. Instead, the AI writes whatever it thinks an agent needs to know — like one human explaining an app to another.

2. **Knowledge accumulates and gets rewritten**: After each workflow that touches this platform, the AI receives the current `knowledge` text plus everything it just observed, and writes an updated version. It gets richer and more accurate over time. By the 10th workflow, it's a comprehensive guide to using that platform.

3. **identifiers allow automatic matching**: When a new capture comes in from "canvas.university.edu", the system can automatically link it to the existing Canvas platform.

4. **Agents can look up platforms independently**: An agent asked to "check my grades on Canvas" can look up the Canvas platform, read the knowledge, and proceed — even if "check grades" was never recorded as a specific task. The platform knowledge tells it how to navigate Canvas.

#### 5. Task (reworked)

**What it is**: An abstract, reusable pattern — not a one-time event.

A Task represents a **pattern** — something the user does repeatedly. "Submit homework on Canvas" is one Task, even if they do it 15 times during the semester. The AI creates and refines Tasks at the end of each workflow.

```
Task
├── id
├── userId
│
├── name             → "Submit homework on Canvas"
│
├── description      → AI-generated description of everything an agent needs
│                      to know to do this task. Free-form, written by the AI.
│                      The AI decides what's important — not predefined fields.
│
│                      Example (after 3 executions of this task):
│                      "This task involves submitting a completed programming
│                       assignment to Canvas LMS. The user opens Canvas, goes
│                       to their course page, navigates to Assignments, opens
│                       the specific assignment, and uploads their code file.
│                       They sometimes add a comment but usually don't. They
│                       always double-check the confirmation page before leaving.
│
│                       What stays the same: The navigation path through Canvas
│                       is always Dashboard → Course → Assignments → Assignment.
│                       The submission always involves uploading a file. The user
│                       always checks the confirmation page.
│
│                       What changes: The specific course and assignment vary.
│                       The file being uploaded is different each time. Sometimes
│                       there's a comment, sometimes not. The urgency varies —
│                       sometimes done days early, sometimes minutes before deadline.
│
│                       Prerequisites: The assignment must be open for submissions
│                       on Canvas, and the code file must be ready locally.
│
│                       How to know it's done: The Canvas confirmation page shows
│                       'Submitted' with a timestamp, and the assignment status
│                       changes from 'Not Submitted' to 'Submitted'."
│
├── confidence       → 0.0 to 1.0 (how sure the AI is this is a real pattern)
├── userVerified     → has the user confirmed this task identification?
├── occurrenceCount  → how many times this task has been executed
├── firstSeenAt
├── lastSeenAt
│
├── platforms[]      → many-to-many: which platforms are involved
│                      [Canvas LMS, VS Code, Finder]
│
├── parentTask       → for subtask hierarchy
├── subtasks[]       → child tasks
├── executions[]     → every time this task was performed (TaskExecution)
```

**Why this design**:

1. **description is one free-form AI-generated field, not many rigid fields**: The old model would have had separate fields for `intent`, `approach`, `consistentParts`, `variableParts`, `prerequisites`, `outcomes`. That forces the AI into predefined boxes. Instead, the AI writes a complete description — like one person explaining a task to another. It includes whatever it thinks is important: what stays the same, what changes, what to watch out for, how to know it's done. Different tasks need different information, and the AI is best positioned to decide what matters.

2. **description gets rewritten as the AI sees more executions**: After the first execution, the description is based on one example. After the fifth, it's rich — the AI has seen variations and can describe the pattern more accurately. The AI receives the current description plus the new execution's data and writes an improved version.

3. **platforms as many-to-many**: A single task might span multiple platforms. "Submit homework" involves Canvas (web), VS Code (editor), and Finder (file picker). Each platform's knowledge is available to the agent independently.

4. **occurrenceCount tracks reliability**: A task seen once might be a fluke. A task seen 15 times is a solid pattern. The agent can weigh how much to trust the description based on how many times it's been observed.

#### 6. TaskExecution (new, replaces the concept of Sequence-within-Task)

**What it is**: A specific instance of performing a task within a specific workflow.

"On January 15th, the user submitted their CS101 homework" — that's one TaskExecution of the "Submit homework on Canvas" Task.

```
TaskExecution
├── id
├── taskId           → which abstract task this is an instance of
├── workflowId       → which recording session this happened in
├── userId
│
├── startPosition    → which capture in the workflow this task started at
├── endPosition      → which capture it ended at
├── startedAt        → timestamp
├── endedAt          → timestamp
│
├── context          → what was specific to THIS execution (JSONB)
│   ├── specificGoal → "Submit Assignment 3 for CS101"
│   ├── inputs       → ["homework3.py from ~/Documents/CS101/"]
│   ├── outcome      → "Successfully submitted, confirmation #12345"
│   └── notes        → any observations specific to this run
│
├── steps[]          → ordered list of what happened (Step model)
├── task             → relation to Task
├── workflow         → relation to Workflow
└── platforms[]      → platforms used in this specific execution
```

**Why this design**:

1. **Separate from Task**: The Task is the pattern ("submit homework"). The TaskExecution is one instance ("submitted homework 3 on Jan 15"). When the agent is asked to do the task, it looks at the Task for the approach and at recent TaskExecutions for reference.

2. **context captures what was unique**: The specific assignment, the specific file, the specific outcome. This helps the agent understand what varied.

3. **startPosition/endPosition links back to captures**: The agent can look at the actual screenshots if it needs visual reference for what the platform looked like at each point.

#### 7. Step (reworked from SequenceStep)

**What it is**: A single action within a task execution, described at a level an AI agent can understand and act on.

A Step is not "click at pixel (523, 412)." It's a description of what happened, written by the AI in a way that another AI agent can understand and act on.

```
Step
├── id
├── taskExecutionId  → which task execution this belongs to
├── captureId        → which screenshot shows this step
├── position         → order within the task execution
│
├── description      → AI-generated description of this step. Free-form.
│                      The AI writes what happened, why, and what the
│                      screen looked like — however it thinks is most
│                      useful for an agent that needs to replicate this.
│
│                      Example:
│                      "Clicked the blue 'Submit Assignment' button at the
│                       bottom of the submission form on Canvas. The form
│                       was filled out with homework3.py already attached
│                       as a file upload. The comment field was left empty.
│                       After clicking, the page changed to a confirmation
│                       screen showing 'Your assignment has been submitted'
│                       with a timestamp.
│
│                       This step submits the completed assignment for grading.
│                       The user chose not to add a comment this time, though
│                       the field was available. The Submit button needs to be
│                       clicked — not the 'Save Draft' button next to it."
│
├── taskExecution    → relation to TaskExecution
└── capture          → relation to Capture
```

**Why this design**:

1. **One free-form field, not many rigid fields**: The old model had separate fields for `action.type`, `action.target`, `intent`, `platformContext`, `decisionPoint`, `skipCondition`. That's over-engineering. The AI can write a single clear description that covers all of those naturally. "Clicked the Submit button" covers the action. "The form was filled with homework3.py attached" covers the platform context. "Chose not to add a comment" covers decision points. One well-written paragraph beats six fragmented fields.

2. **The AI describes steps the way a human would**: If you asked someone "what did you do?" they wouldn't say `{type: "click", target: "Submit Assignment button", value: null}`. They'd say "I clicked the Submit button after attaching my file." That natural description is exactly what another AI agent needs to understand and replicate the step.

3. **The screenshot is always available**: The `captureId` links to the actual screenshot. If an agent needs to see what the screen looked like, it can look at the image. The description doesn't need to exhaustively catalog every UI element — it just needs to capture what mattered about this step.

#### 8. Question (minor changes)

```
Question
├── id
├── userId
├── workflowId       → which workflow (NEW — replaces captureId)
├── analysisId       → which AI analysis generated this question (NEW)
│
├── questionText
├── suggestedAnswers
├── status           → pending | answered | expired | dismissed
├── answer
├── answeredAt
├── createdAt
├── expiresAt
│
├── workflow         → relation to Workflow
└── analysis         → relation to Analysis
```

**Why**: Questions are now generated during workflows by the real-time AI (Analysis), not by a separate cloud process. Linking to the workflow and the specific analysis gives context for why the question was asked.

### Models That Stay Unchanged

| Model | Why |
|-------|-----|
| **User** | No changes needed. Add relation to Workflow, Platform. |
| **ApiUsage** | Still tracks AI costs. Change `sequenceId` to `workflowId`. |
| **ApiKey** | No changes. |

### Models That Are Removed

| Model | Why | Replaced by |
|-------|-----|-------------|
| **Sequence** | Concept replaced by Workflow | Workflow |
| **SequenceStep** | Concept replaced by Step (within TaskExecution) | Step |

### Relationships Overview

```
User
├── workflows[]          → all recording sessions
├── tasks[]              → all identified task patterns
├── platforms[]          → all apps/websites they use
├── questions[]          → all AI questions
└── apiKeys[]            → MCP API keys

Workflow (recording session)
├── captures[]           → all screenshots
├── analyses[]           → all real-time AI analyses
├── taskExecutions[]     → tasks identified at session end
└── questions[]          → questions asked during session

Task (reusable pattern)
├── executions[]         → every time this task was performed
├── subtasks[]           → child tasks
├── platforms[]          → apps/websites involved (many-to-many)
└── parentTask?          → parent task (if this is a subtask)

TaskExecution (one instance of a task)
├── steps[]              → ordered actions taken
├── task                 → the abstract pattern
└── workflow             → the recording session

Platform (app/website knowledge)
├── tasks[]              → tasks that use this platform
└── taskExecutions[]     → specific executions on this platform
```

### How Data Flows Through the New Models

**During a recording session:**
1. User clicks Start → **Workflow** created (status: "recording")
2. Each screenshot → **Capture** created, linked to Workflow
3. Each AI analysis → **Analysis** created with raw response + structured fields + input context
4. If AI asks a question → **Question** created, linked to Workflow + Analysis

**When recording stops:**
1. Workflow status → "processing"
2. Prompt B runs with all Analyses
3. AI identifies tasks → **Task** records created or updated (if task pattern already exists)
4. For each task in this session → **TaskExecution** created, linked to Task + Workflow
5. For each action in a task → **Step** created with agent-friendly descriptions
6. Platforms extracted → **Platform** records created or updated with accumulated knowledge
7. Workflow status → "completed"

**When an agent queries via MCP:**
1. Agent asks: "How do I submit homework on Canvas?"
2. MCP looks up Task by name/intent → finds approach, consistent/variable parts
3. MCP looks up Platform "Canvas LMS" → finds navigation knowledge
4. MCP looks up recent TaskExecutions → finds reference examples
5. Agent has everything it needs: the general approach, platform knowledge, and concrete examples

---

## Change 9: MCP API Redesign

The MCP API is how AI agents access the user's recorded knowledge. The new data model fundamentally changes what agents can ask for and what they get back.

### Current MCP API

4 tools, all searching over OCR text and rule-based task data:

| Tool | What it does | What it searches |
|------|-------------|-----------------|
| `nimbus_search_workflows` | Find tasks by query | Task names, descriptions, intent, OCR text |
| `nimbus_get_workflow_steps` | Get steps for a task | SequenceSteps (action type, target, reasoning) |
| `nimbus_get_context` | Find relevant captures | OCR text, app names, URLs |
| `nimbus_ask_user` | Queue a question | N/A |

**The problem**: Agents search over raw OCR text ("File Edit View Insert Format...") which is noisy and unhelpful. The steps they get back are mechanical (`{type: "click", target: "Submit button"}`) rather than instructional. There's no platform knowledge. There's no way to ask "how does this user use Jira?"

### New MCP API

5 tools. Each one below includes a realistic scenario, the exact agent call, and the full MCP response.

---

#### Tool 1: `nimbus_search_tasks`

**Scenario**: A user tells their AI agent "submit my CS101 homework." The agent has never done this before. It needs to find out if the user has ever recorded themselves doing this.

**Agent calls**:
```json
{
  "tool": "nimbus_search_tasks",
  "input": {
    "query": "submit homework assignment",
    "platform_filter": "Canvas",
    "limit": 3
  }
}
```

**MCP responds**:
```json
{
  "tasks": [
    {
      "id": "a1b2c3d4-...",
      "name": "Submit homework on Canvas",
      "description": "This task involves submitting a completed programming assignment to Canvas LMS. The user opens Canvas, goes to their course page, navigates to Assignments, opens the specific assignment, and uploads their code file. They sometimes add a comment but usually don't. They always double-check the confirmation page before leaving.\n\nWhat stays the same: The navigation path through Canvas is always Dashboard → Course → Assignments → Assignment. The submission always involves uploading a file. The user always checks the confirmation page.\n\nWhat changes: The specific course and assignment vary. The file being uploaded is different each time. Sometimes there's a comment, sometimes not.\n\nPrerequisites: The assignment must be open for submissions on Canvas, and the code file must be ready locally.\n\nHow to know it's done: The Canvas confirmation page shows 'Submitted' with a timestamp.",
      "confidence": 0.95,
      "occurrence_count": 12,
      "last_performed": "2026-02-04T15:30:00Z",
      "platforms": ["Canvas LMS", "Finder"]
    }
  ],
  "total_matches": 1
}
```

**What the agent does next**: It now knows HOW the user submits homework. It reads the description and understands the general approach. It knows it needs to navigate Canvas to the right assignment page and upload a file. It calls `nimbus_get_task` to get concrete examples.

---

#### Tool 2: `nimbus_get_task`

**Scenario**: Same agent from above. It found the task, now it wants the full details — platform knowledge so it knows how to navigate Canvas, and recent examples so it can see what the steps actually looked like.

**Agent calls**:
```json
{
  "tool": "nimbus_get_task",
  "input": {
    "task_id": "a1b2c3d4-...",
    "include_executions": 2
  }
}
```

**MCP responds**:
```json
{
  "task": {
    "id": "a1b2c3d4-...",
    "name": "Submit homework on Canvas",
    "description": "...(same full description as above)...",
    "confidence": 0.95,
    "occurrence_count": 12,
    "platforms": [
      {
        "id": "p1-...",
        "name": "Canvas LMS",
        "knowledge": "Canvas LMS is a learning management system accessed at canvas.university.edu. The dashboard shows enrolled courses as cards. Click a course name to enter it. Inside a course, the left sidebar has tabs: Assignments, Grades, People, Files, Discussions. The Assignments page lists all assignments with due dates. To submit, click the assignment name, then use the file upload area or text entry box. The Submit button must be clicked twice — once to open the submission form, once to actually submit. After submitting, a confirmation page shows with a timestamp. Login is through university SSO."
      },
      {
        "id": "p2-...",
        "name": "Finder",
        "knowledge": "macOS Finder is used for navigating the file system. The user typically keeps coursework files in ~/Documents organized by course name (e.g., ~/Documents/CS101/). The file picker dialog in Chrome opens to the last-used directory."
      }
    ],
    "subtasks": [
      { "id": "s1-...", "name": "Navigate to assignment page", "description": "..." },
      { "id": "s2-...", "name": "Upload and submit", "description": "..." }
    ]
  },
  "recent_executions": [
    {
      "id": "ex1-...",
      "performed_at": "2026-02-04T15:30:00Z",
      "context": "Submitted Assignment 5 for CS101. Uploaded homework5.py from ~/Documents/CS101/. Successfully submitted, confirmation showed timestamp 3:31 PM.",
      "steps": [
        {
          "position": 1,
          "description": "Opened Chrome and navigated to canvas.university.edu. The dashboard loaded showing 4 course cards. Clicked on 'CS101 - Intro to Programming' card.",
          "screenshot_url": "https://cdn.nimbus.app/captures/abc123.webp"
        },
        {
          "position": 2,
          "description": "On the CS101 course page, clicked 'Assignments' in the left sidebar. The assignments list loaded showing Module 1-5 assignments.",
          "screenshot_url": "https://cdn.nimbus.app/captures/abc124.webp"
        },
        {
          "position": 3,
          "description": "Clicked on 'Assignment 5 - Sorting Algorithms' in the list. The assignment detail page loaded showing the description, due date (Feb 5), and a submission area at the bottom.",
          "screenshot_url": "https://cdn.nimbus.app/captures/abc125.webp"
        },
        {
          "position": 4,
          "description": "Clicked 'Choose File' button in the submission area. The macOS file picker opened to ~/Documents/CS101/. Selected 'homework5.py' and clicked Open.",
          "screenshot_url": "https://cdn.nimbus.app/captures/abc126.webp"
        },
        {
          "position": 5,
          "description": "The file 'homework5.py' appeared as attached in the submission form. Left the comment field empty. Clicked the blue 'Submit Assignment' button at the bottom.",
          "screenshot_url": "https://cdn.nimbus.app/captures/abc127.webp"
        },
        {
          "position": 6,
          "description": "Confirmation page loaded showing 'Your assignment has been submitted' with timestamp 3:31 PM. The user briefly reviewed this page, confirming the right file was submitted.",
          "screenshot_url": "https://cdn.nimbus.app/captures/abc128.webp"
        }
      ]
    },
    {
      "id": "ex2-...",
      "performed_at": "2026-01-28T22:15:00Z",
      "context": "Submitted Assignment 4 for CS101. Uploaded homework4.py. Added comment 'Completed all bonus questions'. Submitted close to deadline.",
      "steps": [
        {
          "position": 1,
          "description": "Opened Canvas from bookmarks. Navigated to CS101 > Assignments > Assignment 4.",
          "screenshot_url": "https://cdn.nimbus.app/captures/def100.webp"
        },
        {
          "position": 2,
          "description": "Uploaded homework4.py using the file picker. Typed 'Completed all bonus questions' in the comment field. Clicked Submit Assignment.",
          "screenshot_url": "https://cdn.nimbus.app/captures/def101.webp"
        },
        {
          "position": 3,
          "description": "Confirmation page showed successful submission at 10:15 PM — 45 minutes before the deadline.",
          "screenshot_url": "https://cdn.nimbus.app/captures/def102.webp"
        }
      ]
    }
  ]
}
```

**What the agent does next**: It now has everything. It knows the general approach (Task description), how to navigate Canvas (Platform knowledge), and two concrete examples showing the exact steps with screenshots. It can go to Canvas, navigate to CS101 > Assignments, find the right assignment, upload the file, and submit. If the UI looks slightly different, it can adapt because it understands the INTENT, not just the clicks.

---

#### Tool 3: `nimbus_search_platforms`

**Scenario**: A user tells their AI agent "create a ticket in Jira for the login bug." The agent has never seen a "create Jira ticket" task in Nimbus. But maybe the user has used Jira before and Nimbus knows how it works.

**Agent calls**:
```json
{
  "tool": "nimbus_search_platforms",
  "input": {
    "query": "Jira"
  }
}
```

**MCP responds**:
```json
{
  "platforms": [
    {
      "id": "p5-...",
      "name": "Jira",
      "type": "website",
      "knowledge": "Jira is accessed at company.atlassian.net. The user logs in with their work Google account. The default view is the board for the current sprint, showing task cards in columns: To Do, In Progress, Review, Done. To create a new ticket, click the blue 'Create' button in the top navigation bar. The create dialog has fields: Project (dropdown), Issue Type (usually 'Task' or 'Bug'), Summary (required), Description, Assignee, Priority. The user typically sets the project to 'ENG', assigns to themselves, and sets priority to Medium unless it's urgent. After creating, the ticket detail page opens with the new ticket number (e.g., ENG-1234). The left sidebar has navigation to Backlog, Board, and Reports.",
      "workflow_count": 8,
      "last_seen": "2026-02-03T...",
      "related_tasks": [
        { "id": "t10-...", "name": "Update Jira ticket status", "occurrence_count": 15 },
        { "id": "t11-...", "name": "Log time in Jira", "occurrence_count": 6 }
      ]
    }
  ],
  "total_matches": 1
}
```

**What the agent does next**: Even though there's no "create Jira ticket" task recorded, the agent now knows how Jira works — where the Create button is, what fields to fill out, what project to use, and the user's default settings. It can figure out how to create a ticket from the platform knowledge alone. It also sees related tasks it could look up for more context.

---

#### Tool 4: `nimbus_get_platform`

**Scenario**: An agent is about to do a complex task on a platform. It wants the full platform knowledge plus every task the user has ever done on it, so it can piece together how to handle something new.

**Agent calls**:
```json
{
  "tool": "nimbus_get_platform",
  "input": {
    "platform_id": "p1-...",
    "include_tasks": true
  }
}
```

**MCP responds**:
```json
{
  "platform": {
    "id": "p1-...",
    "name": "Canvas LMS",
    "type": "website",
    "identifiers": {
      "domains": ["canvas.university.edu"]
    },
    "knowledge": "Canvas LMS is a learning management system accessed at canvas.university.edu. The dashboard shows enrolled courses as cards. Click a course name to enter it. Inside a course, the left sidebar has tabs: Assignments, Grades, People, Files, Discussions. The Assignments page lists all assignments with due dates. To submit, click the assignment name, then use the file upload area or text entry box. The Submit button must be clicked twice — once to open the submission form, once to actually submit. After submitting, a confirmation page shows with a timestamp. Login is through university SSO. The Grades page shows a table with assignment names, scores, and percentages. Click an assignment name to see submission details and feedback.",
    "workflow_count": 15,
    "first_seen": "2025-09-01T10:00:00Z",
    "last_seen": "2026-02-04T15:30:00Z"
  },
  "tasks": [
    { "id": "a1b2c3d4-...", "name": "Submit homework on Canvas", "occurrence_count": 12 },
    { "id": "t5-...", "name": "Check grades on Canvas", "occurrence_count": 5 },
    { "id": "t6-...", "name": "Post discussion reply on Canvas", "occurrence_count": 3 },
    { "id": "t7-...", "name": "Download lecture notes from Canvas", "occurrence_count": 8 }
  ]
}
```

**What the agent does next**: If the user asked it to do something it's never seen on Canvas — like "message my professor on Canvas" — the agent knows how Canvas works (sidebar navigation, page layout) and can look at how related tasks navigate the platform to figure out messaging.

---

#### Tool 5: `nimbus_ask_user`

**Scenario**: An agent is trying to submit homework but there are two CS courses and it doesn't know which one. It needs to ask the user.

**Agent calls**:
```json
{
  "tool": "nimbus_ask_user",
  "input": {
    "question": "Which course should I submit the homework to?",
    "context": "I found two CS courses on Canvas: CS101 and CS201. Both have open assignments.",
    "suggested_answers": ["CS101 - Intro to Programming", "CS201 - Data Structures"]
  }
}
```

**MCP responds**:
```json
{
  "question_id": "q1-...",
  "status": "queued",
  "check_status_at": "/mcp/v1/questions/q1-..."
}
```

**Agent polls later**:
```json
{
  "question_id": "q1-...",
  "question": "Which course should I submit the homework to?",
  "status": "answered",
  "answer": "CS101 - Intro to Programming",
  "answered_at": "2026-02-05T14:32:00Z"
}
```

---

### Why There's No `search_workflows` Tool

The old API had `search_workflows` which searched across recordings. The new API doesn't need it because:

- **"How do I do X?"** → `search_tasks` finds the task pattern
- **"How does platform Y work?"** → `search_platforms` finds the platform knowledge
- **"Show me examples"** → `get_task(include_executions=3)` returns recent examples with steps and screenshots
- **"What else has the user done on this platform?"** → `get_platform(include_tasks=true)` returns all related tasks

Raw workflow recordings are not useful to an agent. The agent needs organized knowledge (tasks, platforms, examples) — not a timeline of screenshots. Workflows exist in the database as the source material, but agents interact with the processed results.

---

### How Search Works

**Current**: OpenSearch indexes raw OCR text. An agent searching "submit homework" matches against noisy text like `"File Edit View Canvas Dashboard Courses CS101..."`. The word "submit" appears because a button was captured, not because the system understands the task.

**New**: OpenSearch indexes AI-generated descriptions:

| Index | What's searchable | Example content |
|-------|------------------|-----------------|
| **Tasks** | name, description | "Submit homework on Canvas... navigation path is Dashboard → Course → Assignments..." |
| **Platforms** | name, knowledge | "Canvas LMS... left sidebar has Assignments, Grades, People, Files..." |

AI descriptions match natural language queries because they're written in the same language agents use to ask questions. No noise from menu bars, system chrome, or irrelevant UI text.

### MCP API Comparison

| Aspect | Current | New |
|--------|---------|-----|
| Number of tools | 4 | 5 |
| Search content | OCR text (noisy) | AI descriptions (meaningful) |
| Step format | `{type: "click", target: "button"}` | Free-form AI narrative |
| Platform knowledge | Not available | Dedicated search + lookup |
| Task details | Fragmented fields | One coherent description + examples |
| Concrete examples | Not available | Recent TaskExecutions with steps + screenshots |
| Raw workflow search | Yes (not useful) | No (agents get organized knowledge instead) |

---

## Summary: Before and After

### Before (Current Architecture)

```
Desktop                          Cloud
───────                          ─────
Capture screenshot
  → Compress & save locally
  → Upload to S3                 → Store screenshot
  → Send metadata                → Store in PostgreSQL
                                 → Queue in SQS (0–30s delay)
                                 → Lambda picks up job
                                 → Run OCR (Textract, 3–5s)
                                 → Extract context (rule-based)
                                 → Detect task boundaries (rule-based)
                                 → Build sequences (rule-based)
                                 → Call Grok AI (5 separate prompts)
                                 → Save AI results
                                 → Index in OpenSearch

Total time: 25–75 seconds from capture to AI understanding
```

### After (New Architecture)

```
Desktop                          Cloud
───────                          ─────
Capture screenshot
  → Compress & save locally
  → Call Grok directly (image + metadata)
  → Receive AI analysis
  → Show question to user (if any)
  → Upload screenshot to S3                  → Store screenshot
  → Upload metadata + AI analysis            → Store in PostgreSQL
                                             → Index in OpenSearch

At session end:
  → Call Grok with all analyses
  → Receive task/subtask breakdown
  → Upload final structure                   → Store tasks, sequences, steps

Total time: <5 seconds from capture to AI understanding
```

### The Key Differences

| Aspect | Before | After |
|--------|--------|-------|
| Where AI runs | Cloud (Lambda) | Desktop (Electron main process) |
| Time to AI analysis | 25–75 seconds | <5 seconds |
| OCR | AWS Textract (text only) | None (Grok sees images directly) |
| Task detection | Rule-based, before AI | AI-powered, after session |
| AI input | Extracted text | Actual screenshots |
| AI call pattern | 5 specialized prompts per sequence | 1 rolling prompt per screenshot + 1 final |
| Question generation | Cloud worker, delayed | Real-time from AI response |
| Cloud role | Processing + Storage | Storage only |
| Who pays for AI | Server-side (Lambda) | App provides key (developer pays) |
| Session concept | None (batch processing) | Start Recording → Stop Recording |
