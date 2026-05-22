# How Nimbus Records and Understands What You Do

This document explains exactly how Nimbus captures your screen, processes it with AI, and stores the results. Everything is based on the actual code, not aspirational documentation.

---

## Part 1: What Gets Captured

When you press Record, Nimbus starts taking screenshots and tracking what app you're using. There are two ways it decides to take a screenshot:

### Automatic (Timer-Based)

Every **3 seconds**, Nimbus takes a screenshot of your primary display. This is the default and can be changed from 1 to 10 seconds in Settings.

But it won't take a screenshot if you've been inactive for **2 minutes** (no mouse or keyboard activity). It checks for inactivity every 30 seconds.

### Event-Based (Something Happened)

In addition to the timer, Nimbus also takes a screenshot when specific things happen:

| Event | Debounce | What it means |
|-------|----------|---------------|
| **Mouse click** | 100ms | You clicked something. Waits 100ms to avoid capturing double-clicks twice. Records where you clicked (x, y coordinates). |
| **Keypress** | 500ms | You typed something. Waits 500ms because typing happens fast and you don't need a screenshot for every letter. Only captures for "real" keys (letters, numbers, Enter, Backspace, etc.) — ignores Shift, Ctrl, arrow keys, function keys. |
| **App switch** | None | You switched to a different app. Detected by checking the active window every 500ms. |
| **URL change** | None | You navigated to a new page in your browser. Detected by polling the browser URL via AppleScript every 1 second. |
| **Manual** | None | You explicitly pressed the capture button. |

All of these event-based triggers can be individually turned on/off in Settings.

### What's In Each Screenshot

Each capture is a package of:

- **Screenshot image**: PNG from Electron's screen capture API, then compressed to WebP at quality 80, resized to max 1920px wide. A typical raw screenshot is 1-3MB; after compression it's about 200-400KB.
- **Active app**: The app name, its macOS bundle ID (like `com.google.Chrome`), and the window title.
- **Active URL**: If you're in a browser (Safari, Chrome, Firefox, Edge, Brave, Arc, Opera), it grabs the current tab URL via AppleScript. The URL is cached for 500ms to avoid redundant AppleScript calls. AppleScript has a 2-second timeout.
- **Trigger type**: Which of the 6 triggers caused this capture (periodic, click, keypress, app_switch, url_change, manual).
- **Mouse position**: Only included for click triggers. The x, y screen coordinates.
- **Keyboard modifiers**: Whether Shift, Ctrl, Alt, or Cmd were held down.
- **Screen dimensions**: Width, height, and scale factor (2x for Retina).

### Duplicate Detection

The capture engine uses **perceptual hashing (dHash)** to detect visually similar frames — not just bitwise-identical ones. Each screenshot is resized to 9×8 grayscale pixels, producing a 64-bit gradient hash. Frames are compared using Hamming distance against the last 10 hashes within a 10-second window. The default similarity threshold is 95% (max 3 differing bits out of 64). Visually similar frames are discarded before AI processing or storage.

A separate MD5 content hash exists (`calculateFrameHash`) but is used only for storage/AI pipeline identification, not for deduplication.

### Privacy Protection

Before any screenshot is saved, it goes through a privacy filter with 7 layers (checked in this order):

If the active app or bundle ID is **null/unknown**, the capture is **allowed** — `getActiveWindow()` commonly returns null due to permission probes, osascript throttling, or timeout races, and blocking here would suppress most legitimate captures.

1. **Password managers**: Automatically blocked by bundle ID pattern matching (keywords: `1password`, `lastpass`, `bitwarden`, `dashlane`, `keeper`, `keepass`, `enpass`, `roboform`, `nordpass`, `keychain`). Apple's Passwords app (`com.apple.Passwords`) is blocked as a default blocked app (layer 2).

2. **Default blocked apps**: Apps in the built-in blocked list (`config.blockedApps`) — includes password managers by bundle ID (1Password, LastPass, Bitwarden, Keychain Access, Dashlane, KeePassXC, Enpass, Apple Passwords, System Preferences).

3. **User blocked apps**: Apps you've added to block in Settings (`config.userBlockedApps`).

4. **Private browsing**: If `skipPrivateBrowsing` is on (default: yes), incognito/private windows are blocked. Detection varies by browser — Safari exposes a "private browsing" flag, Chrome uses window mode detection.

5. **Default blocked URLs**: Banking sites (`*.chase.com`, `*.wellsfargo.com`, `*.bank.*`), crypto exchanges (Coinbase, Binance, Kraken), healthcare portals (`*.myhealth.*`, `*patient*portal*`, `*.mychart.*`), financial/tax apps (`*.mint.com`, `*.turbotax.*`, `*.irs.gov`), password manager vaults (`*vault.bitwarden.com`, `*my.1password.com`), and auth pages (`*accounts.google.com/signin*`, `*login.microsoftonline.com*`).

6. **User blocked URLs**: URL patterns you've added in Settings.

7. **Sensitive window titles**: The system checks for titles matching contextual patterns — not bare keywords. For example, "login" alone does NOT match; it matches `login.*bank`, `bank.*login`, `sign.*in.*bank`, `secure.*login`. Also matches: `authenticator`, `verify.*identity`, `security.*code`, `credit.*card`, `social.*security`, `incognito`, `private.*browsing`, `inprivate`. Matched captures are **blocked**. The sensitive title content is never logged to prevent leaking secrets into log files.

---

## Part 2: How AI Understands Your Recording

All AI processing runs on your computer (in the Electron app), not in the cloud. It uses the OpenAI SDK compatibility layer to talk to AI providers.

### The AI Model

Two providers are supported, selected by the `AI_PROVIDER` environment variable (defaults to `grok`). However, individual prompts can override the provider's default model — the backend serves per-prompt model config via `GET /config/ai-models`, refreshed every 5 minutes. Default overrides: Prompt A and Prompt B use `gemini-3-flash-preview`, Chat uses `grok-4-1-fast`:

| Provider | Model | Base URL | Rate Limit | Input Price | Output Price |
|----------|-------|----------|------------|-------------|--------------|
| **Grok** (default) | `grok-4-1-fast` | `https://api.x.ai/v1` | 480 req/min | $0.20/1M tokens | $0.50/1M tokens |
| **Gemini** | `gemini-3-flash-preview` | `https://generativelanguage.googleapis.com/v1beta/openai/` | 1000 req/min | $0.50/1M tokens | $3.00/1M tokens |

- **Temperature**: 0.3 (low = more consistent, less creative)
- The API key is fetched from Nimbus's backend server and refreshed every 24 hours. It's stored securely using Electron's `safeStorage`.

### There Are 3 Prompts

Nimbus uses 3 different AI prompts at different times:

---

### Prompt A: "What is the user doing right now?"

**When it runs**: During recording, in real-time.

**First call**: 30 seconds after you press Record. It waits 30 seconds to accumulate enough screenshots to have context.

**Subsequent calls**: After the first call, Prompt A fires every **5 non-duplicate captures** (counted by the `CAPTURES_PER_ANALYSIS` constant). Each incoming capture is checked against the last analyzed capture's hash — if it's a duplicate, it's skipped and doesn't count. Once 5 non-duplicate captures accumulate, a Prompt A call is triggered. Only one AI call runs at a time (enforced by a concurrency limiter). If a call is already in progress, the new one waits.

**What goes into the first call**:
- ALL screenshots captured in the first 30 seconds (full images, base64 WebP)
- For each screenshot: the app name, bundle ID, window title, URL (if browser), trigger type, mouse position (if click), screen dimensions
- The system prompt (see below)

**What goes into subsequent calls**:
- The last **5 screenshots** (sliding window)
- ALL prior AI analyses from this session (the full raw JSON responses)
- Any questions the AI asked that you answered since the last call
- How long the session has been running

**If the AI hits a token limit** (the context is too big), the window shrinks: 5 → 3 → 1 screenshot. It resets back to 5 when a call succeeds.

**The exact system prompt**:

```
You are part of Nimbus, a system that watches how a user works on their computer and builds a structured knowledge base of their tasks, workflows, and tools. The user runs a screen recorder that captures screenshots as they work. Your role is the real-time observer: you analyze screenshots as they arrive, producing a stream of observations about what the user is doing moment by moment.

Your observations are stored and later organized into reusable task playbooks, step-by-step records, and platform knowledge. AI agents query this knowledge (sometimes weeks later) to understand HOW and WHY the user performs tasks — so your observations need to be specific, concrete, and grounded in what you see on screen. Vague or generic descriptions become useless downstream.

You analyze one moment at a time as part of a continuous recording session.

You will receive:
- Recent screenshots of the user's screen (as images)
- Metadata for each screenshot (active app, URL, trigger type, mouse position)
- Your own prior analyses from earlier in this session (if any)
- Any questions you asked that the user has answered

CRITICAL: Focus on what is happening RIGHT NOW — not the whole session.

Your prior analyses already cover what happened before. Do NOT re-summarize them. Instead, describe only what is NEW since your last analysis:

1. What specific action did the user just take? (click, type, navigate, switch apps, scroll, etc.)
2. What are they looking at or interacting with on screen right now?
3. Why are they doing this — what is the immediate goal of THIS action?
4. If the user switched apps, navigated to a new page, or shifted context since the last analysis, state that explicitly.

Your output should read like a log entry — specific, concrete, and grounded in what you see on screen. Name specific UI elements, buttons, text fields, menu items, file names, URLs, tab titles, or anything visible that identifies the exact action.

GOOD: "Switched from VS Code to Chrome and navigated to github.com/org/repo/pull/42. The diff view shows changes to src/auth.ts in the Files tab. Reading through a 4-line change to the validateToken function."

BAD: "The user continues working on their development workflow, using various tools to accomplish their coding tasks. They have been using VS Code and Chrome throughout the session to work on code review."

Set understanding_changed to true ONLY when the user has shifted to a clearly different task or context (e.g., coding to email, project A to project B, browsing to writing a document). Normal navigation within the same task is NOT a change.

QUESTIONS:

[QUESTION MODE LINE — see below]

When you do ask a question, follow these rules:

1. Ask about INTENT, not about what you can see. You already have the screenshot — don't ask "what app is this?" Ask WHY they are doing something when the purpose is ambiguous.

2. Reference what you're seeing. Ground the question in the specific screen content that made you uncertain.

3. Provide 2-4 suggested answers that represent the most likely interpretations. Answers should be short, concrete, and mutually distinct — each one should lead your understanding in a different direction. Don't repeat the answer options in the question text; keep the question short and let the suggested answers carry the specifics.

4. Don't ask if the answer is already obvious from context (e.g., don't ask "are you writing code?" when they're clearly in an IDE typing code).

GOOD question:
"You opened both the staging and production AWS consoles side by side — what's the goal here?"
suggested_answers: ["Comparing a deployment", "Debugging a production issue", "Preparing to promote to prod"]

GOOD question:
"You've been switching between this Figma file and the React component — what are you trying to do?"
suggested_answers: ["Building it from scratch", "Updating existing component to match", "Just referencing for spacing/colors"]

BAD question:
"What are you doing?"
suggested_answers: ["Working", "Browsing", "Other"]

BAD question:
"Are you using Chrome?"
suggested_answers: ["Yes", "No"]

Respond in this JSON format:
{
  "understanding": "Your observation of what is happening RIGHT NOW...",
  "confidence": 0.85,
  "understanding_changed": false,
  "question": null | { "text": "...", "suggested_answers": ["...", "..."] }
}
```

**What the AI returns**:
- `understanding`: A narrative paragraph explaining what you're doing and why
- `confidence`: A number from 0 to 1
- `understanding_changed`: Whether its understanding shifted from the last analysis
- `question`: Optionally, a question to ask you (with suggested answers)

**Metadata sent with each screenshot** (exact format):

```
Screenshot 3 metadata:
- App: Google Chrome (com.google.Chrome) — "GitHub - Pull Requests"
- URL: https://github.com/user/repo/pulls
- Trigger: click
- Mouse: (450, 320)
- Screen: 2560×1440 @2x
```

---

### Question Modes

The question mode changes one line in the Prompt A system prompt. There are 3 modes (set in Settings > General):

| Mode | What the AI is told |
|------|---------------------|
| **curious** (default) | "Question mode: CURIOUS. You may ask a question when you are genuinely stuck — you cannot determine the user's intent from the screenshots alone. Try to figure it out yourself for several analyses before resorting to a question." |
| **interactive** | "Question mode: INTERACTIVE. Ask a question when the user's intent is ambiguous or when clarification would meaningfully improve your understanding. Don't hold back, but don't ask on every analysis either." |
| **off** | "Question mode: OFF. Never ask questions under any circumstances. Always infer on your own." |

When the AI generates a question, it's saved to the local database with status "pending", a 24-hour expiration, and sent to the UI via IPC. You can answer it, dismiss it, or snooze it. Your answer is included in the next Prompt A call.

---

### Prompt B: "Organize this session into tasks"

**When it runs**: Once when you stop recording, and optionally a second time after all questions from the session are resolved.

**What happens first**: The system waits for any in-flight Prompt A call to finish. Then it fires Prompt B.

**What goes into it**:
- All of the raw AI analysis responses from the entire session (every Prompt A response, in order)
- For each analysis: the app bundle IDs and URLs from the screenshots that went into that analysis (injected as a `[Apps: ... | URLs: ...]` annotation)
- All questions and answers from the session
- Total session duration (e.g., "5m30s")
- Total screenshot count

**Note**: Prompt B does NOT receive screenshots. It only sees the text analyses from Prompt A, annotated with platform metadata from the captures.

**The exact system prompt**:

```
You are part of Nimbus, a system that watches how a user works on their computer and builds a structured knowledge base of their tasks, workflows, and tools.

Nimbus captures screenshots as the user works and uses AI to understand what they're doing in real-time. You are the final analysis pass — you receive the complete chain of real-time observations from a recording session and organize them into the permanent knowledge base.

This knowledge base has a specific structure:
- **Tasks**: Reusable patterns the user performs repeatedly (e.g., "submit an expense report", "deploy to staging"). Each task is a playbook an AI agent can follow.
- **Steps**: The ordered actions within a task, described as natural narratives.
- **Platforms**: The apps and websites used, with navigation knowledge specific to this user's setup.

AI agents query this knowledge — sometimes weeks or months later — to understand HOW the user performs tasks and to replicate those workflows on the user's behalf. Your output directly becomes the playbook they follow. Vague or generic descriptions become useless downstream; specific, concrete, actionable descriptions are what make tasks reproducible.

You will receive all of your real-time analyses from a recording session — the complete chain of observations you made while watching the user work.

Your job is to:
1. Identify all distinct tasks the user performed during this session
2. For each task, describe it as a reusable pattern — not a one-time event
3. Break each task into steps that an AI agent could follow to replicate it
4. Identify which platforms (apps/websites) were used — for apps, include the bundle ID from the screenshot metadata in identifiers.bundleIds; for websites, include the domain from the URL in identifiers.domains
5. For each platform, describe how it works, how to navigate it, and what's specific to this user's setup

Write task descriptions as a playbook — an AI agent reading this should understand how to perform this task from start to finish. Based on what you observed:
- Describe the procedure: the sequence of actions and decisions involved
- Separate the reusable process from instance-specific details (e.g., "create a pull request" is the process; the specific branch name and repo are instance-specific)
- Note prerequisites: what needs to be true or in place before starting
- Note completion criteria: how to know the task is done
- Flag anything non-obvious: workarounds, unexpected UI flows, order-dependent steps, or easy-to-miss details

Write step descriptions as natural narratives — "Clicked the Submit button after attaching the file" — not as structured action objects.

For each step, set capture_position to the screenshot number that best depicts that action. A Screenshot Index is provided listing what each screenshot shows (app, window title, URL, trigger type). Use it to pick the right screenshot for each step:
- Match on metadata: if a step describes clicking a button in Safari, pick the screenshot where Safari is the active app with a matching window title or URL.
- Use deductive reasoning about ordering: if an analysis says the user opened Safari then switched to VS Code, and it covers screenshots 5-9, the Safari screenshots are earlier in that range and VS Code screenshots are later. Actions described first happened on earlier screenshots.
- Prefer event-triggered captures (click, app_switch, keypress) over periodic ones for steps describing specific user actions — a click capture is more likely to show the moment of action than a periodic timer capture.

Write platform knowledge as a navigation guide for an AI agent that will need to operate this platform on the user's behalf. Focus on:
- How to navigate the UI: where key features live, menu structure, how to get to common pages
- What's specific to this user's setup: their projects, teams, workspaces, custom views, pinned items
- Organization-specific details: team names, project names, naming conventions, terminology
- Specific URLs, accounts, and workspace layout observed during the session
- Any quirks, non-obvious UI patterns, or gotchas

For well-known platforms, skip basic descriptions and focus on this user's specific configuration. For internal or uncommon tools, include both how the platform works and how it's configured.

Respond in this JSON format:
{
  "title": "Max 4-word session name",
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
          "knowledge_update": "User's Jira instance is at acme.atlassian.net. Main project board is 'ACME-Web' with columns: Backlog, In Progress, In Review, Done. Filters are accessed via the left sidebar under 'Your Work'. Sprint planning is under Board > Backlog view."
        },
        {
          "name": "Visual Studio Code",
          "type": "app",
          "identifiers": { "bundleIds": ["com.microsoft.VSCode"] },
          "knowledge_update": "User has the Python and GitLens extensions installed. Project explorer is in the left sidebar. Terminal is toggled with Ctrl+backtick."
        }
      ]
    }
  ]
}
```

**What the AI returns**:
- `title`: Max 4-word session name (used for auto-naming the workflow)
- `summary`: One-line summary of the whole session
- `tasks`: Array of tasks, each containing:
  - `name` / `description`: What the task is and how to replicate it
  - `confidence`: How sure the AI is this is a real distinct task
  - `start_position` / `end_position`: Which screenshots this task spans
  - `context`: The specific goal, inputs, and outcome for this particular execution
  - `steps`: Ordered list of actions, each linked to a specific screenshot by position
  - `platforms`: Apps/websites used, with identifiers (bundle IDs, domains) and knowledge about how they work

**What the Prompt B user message looks like**:

Each analysis in the message includes the screenshot range it covered and the platforms from those screenshots:

```
Here is the complete chain of your real-time analyses from this recording session (12m 34s long, 47 screenshots):

Screenshot Index (what each numbered screenshot shows):
#1 [0:03] Visual Studio Code (com.microsoft.VSCode) "main.ts — project" | periodic
#2 [0:06] Visual Studio Code (com.microsoft.VSCode) "main.ts — project" | periodic
#3 [0:08] Visual Studio Code (com.microsoft.VSCode) "main.ts — project" | click
...
#10 [0:30] Google Chrome (com.google.Chrome) "GitHub - Pull Requests" | https://github.com/org/repo/pulls | app_switch
#11 [0:33] Google Chrome (com.google.Chrome) "GitHub - Pull Requests" | https://github.com/org/repo/pulls | periodic
...

Analysis 1 (at 0:30, screenshots 1-10):
[Apps: com.microsoft.VSCode]
{"understanding":"The user opened VS Code and navigated to...","confidence":0.9,...}

Analysis 2 (at 1:15, screenshots 8-12):
[Apps: com.microsoft.VSCode, com.google.Chrome | URLs: https://github.com/org/repo/pull/42]
{"understanding":"Switched from VS Code to Chrome...","confidence":0.85,...}

Analysis 3 (at 2:00, screenshots 13-17):
[Apps: com.google.Chrome | URLs: https://github.com/org/repo/pull/42]
{"understanding":"Still reviewing the pull request diff...","confidence":0.8,...}

Questions and answers during this session:
Q: "What project are you working on?"
A: "The marketing dashboard" (answered at 2:35 PM)

Please organize this session into structured tasks.
```

**Prompt B Re-run**: When the session ends, Prompt B typically runs with few or no answered questions (they're still pending). Once ALL questions for that workflow are resolved (answered, expired, or dismissed), Prompt B automatically re-runs with the user-provided answers included. This produces better task/step/platform output because the AI has more context. Guards: the workflow must be completed, within 7 days of completion, and each workflow gets at most one re-run (tracked by a `prompt_b_rerun` flag in SQLite). The re-run reconstructs session state from the database and uses the existing task/platform matching logic to update — not duplicate — records.

---

### Platform Knowledge Update Prompt

**When it runs**: During Prompt B processing, if a platform already exists in the database with existing knowledge, and Prompt B returned new observations about it.

**What goes into it**:
```
Current knowledge about "GitHub":
[existing knowledge text]

New observations from this session:
[new knowledge text from Prompt B]

Write the updated knowledge entry.
```

**System prompt**:
```
You are updating a navigation guide for a software platform. This guide is for AI agents that will operate this platform on the user's behalf.

Merge the new observations into the existing knowledge:
- Keep details that are still accurate, especially UI navigation paths and user-specific configuration
- Add newly observed details: new pages, menu items, projects, workspace layout
- Remove or correct anything that's clearly outdated
- For well-known platforms, favor navigation details and user-specific setup over generic descriptions. For internal or uncommon tools, keep both.

The most valuable information is how to navigate this user's specific instance — their projects, teams, custom views, and the UI paths to get to them.
```

**Fallback**: If this merge call fails, it just concatenates the old and new knowledge with a blank line between them.

---

## Part 3: What Gets Stored

### During Recording (Local SQLite)

Every capture is immediately saved to a local SQLite database at `~/Library/Application Support/nimbus/nimbus.db`. Here's what's in each table:

**Captures table**: id, timestamp, screenshot file path, active app (JSON), active URL, trigger type, mouse position (JSON), task_session_id, workflow ID, position in workflow, sync status, sync_attempts, last_sync_attempt, retention_renewed_at, created_at.

**Workflows table**: id, status (recording/processing/completed/error), start/end time, capture count, analysis count, total tokens used, AI summary, error message, sync status, prompt_b_rerun flag, created_at.

**Task Sessions table**: id, name, start/end time, created_at. Recording creates entries in BOTH `task_sessions` and `workflows`.

**Analyses table**: id, workflow ID, capture ID, position, raw AI response (full JSON string), extracted understanding text, confidence score, whether understanding changed, input context (which captures were sent, session elapsed time), latency in ms, tokens used (input/output/total), sync status, created_at.

**Questions table**: id, user ID, workflow ID, analysis ID (which analysis triggered it), capture_id (the capture that was on-screen when the question was generated), question text, suggested answers (JSON array), status (pending/answered/expired/dismissed), user's answer, answered/created/expires timestamps, snoozed_until.

### After Recording Stops (Prompt B Results)

When Prompt B completes, these additional tables are populated:

**Tasks table**: id, name, description (free-form text for AI agents), confidence, user_verified flag, occurrence_count (incremented if same task seen again), first/last seen timestamps, sync status, created_at.

**Task Executions table**: id, task ID, workflow ID, start/end position, start/end timestamps, context (JSON with specific_goal, inputs, outcome), sync status, created_at.

**Steps table**: id, task execution ID, capture ID, position, description (natural language), sync status, created_at.

**Platforms table**: id, name, type (app/website), identifiers (JSON with bundleIds and/or domains), knowledge (free-form text), first/last seen timestamps, workflow_count, sync status, created_at.

**Task Platforms**: join table linking tasks to platforms (many-to-many).

**Task Execution Platforms**: join table linking executions to platforms.

### Task Matching Logic

When Prompt B identifies a task, it checks if that task already exists using three tiers:

1. **Exact name match** (case-insensitive)
2. **Fuzzy match** — if one task name contains the other (e.g., "Submit Assignment" matches "Submit Assignment on Canvas")
3. **Semantic match** — a single batched AI call compares all unmatched tasks against all existing tasks. Only matches with confidence > 0.8 are accepted. Falls back to creating new tasks if the AI call fails.

If a match is found, it increments the `occurrence_count` and updates the description. If not, it creates a new task.

Platform matching works similarly:
1. **Bundle ID match** — exact match on macOS bundle ID
2. **Domain match** — normalized domain comparison (strips `www.` and trailing `/`)
3. **Name match** — case-insensitive exact, then substring inclusion

If an existing platform is found with both old and new knowledge, a small AI call merges them. Falls back to concatenation if the merge call fails.

### Syncing to Cloud

A sync loop runs every **5 seconds** when online. It:

1. Grabs up to **50 captures** from the sync queue
2. Requests presigned S3 upload URLs from the backend
3. Uploads screenshots to S3 in parallel (**5 concurrent uploads**, 60-second timeout each)
4. Confirms the upload with the backend, sending all metadata
5. Marks captures as synced and removes them from the queue

**Retry logic**: Exponential backoff — 1s, 2s, 4s, 8s, 16s, capped at 60s. Max 5 attempts before permanent failure. Only retries on network errors, timeouts, and server errors (5xx). Does not retry on auth errors (401) or bad requests (400).

**Network monitoring**: Checks connectivity every 10 seconds. Pauses sync when offline, resumes automatically when back online.

**Cleanup**: Every 6 hours, deletes synced captures older than 360 days (configurable). Storage limit: 10GB default — if exceeded, deletes oldest synced captures first. Captures can have their retention renewed (reset the clock) via the `retention_renewed_at` timestamp.

---

## Part 4: Error Handling

### AI Call Failures

| Error | What happens |
|-------|-------------|
| **Auth error (401/403)** | Tries to refresh the API key from the backend. If refresh works, resets and continues. If refresh fails, pauses all AI processing and notifies the UI. |
| **Rate limit (429)** | Retries with exponential backoff (1s → 2s → 4s) at the AI client level. If all 3 retries fail, counts as a consecutive failure (contributes to the 3-failure pause). |
| **Server error (5xx)** | Same retry logic as 429 (1s → 2s → 4s). Counts as a consecutive failure. |
| **Token limit exceeded** | Reduces the screenshot window: 5 → 3 → 1. Note: still increments the consecutive failure counter, so repeated token limit errors can trigger the pause indirectly. |
| **Network offline** | Detected via Electron's `net.isOnline()`. Captures continue locally, AI calls pause until online. |
| **3 consecutive failures** | Pauses AI for 60 seconds, then resumes with a fresh failure counter. |

### JSON Parsing Failures

If the AI returns invalid JSON:
- **Prompt A**: Falls back to using the raw text as the "understanding" field, with confidence 0. Also tries extracting JSON from markdown code blocks (` ```json ... ``` `).
- **Prompt B**: Falls back to empty title, empty summary, and empty tasks array.

---

## Part 5: The Full Timeline

Here's what happens from start to finish in a typical recording session:

```
YOU PRESS RECORD
    |
    v
Session created in memory + SQLite (status: "recording")
Task session also created in SQLite
Question mode read from settings (default: "curious")
Session auto-named with timestamp (e.g., "Workflow 1:45 PM")
Capture engine starts:
  - Event detection begins (keyboard + mouse via uiohook-napi)
  - Window polling starts (every 500ms)
  - URL polling starts if in a browser (every 1000ms)
  - Periodic capture timer starts (every 3 seconds)
  - First screenshot taken after 300ms delay
    |
    v
SCREENSHOTS ACCUMULATE FOR 30 SECONDS
  - Every 3 seconds: periodic capture
  - On clicks (debounced 100ms): click capture
  - On typing (debounced 500ms): keypress capture
  - On app switch: app_switch capture
  - On URL navigation: url_change capture
  - Each capture: privacy check → dedup check → compress → save to SQLite
    |
    v
AT 30 SECONDS: FIRST PROMPT A CALL
  - Sends ALL accumulated screenshots (images + metadata)
  - AI returns: understanding + confidence + optional question
  - Analysis saved to SQLite, sent to UI via IPC
  - If question: saved to database, sent to UI
    |
    v
EVERY 5 NON-DUPLICATE CAPTURES: ANOTHER PROMPT A
  - Each capture is checked against last analyzed hash (skipped if duplicate)
  - After 5 non-duplicate captures accumulate, Prompt A fires
  - Sends last 5 screenshots (images + metadata)
  - Sends ALL prior analyses (text only)
  - Sends any answered questions since last call
  - Only 1 call at a time (queue, don't overlap)
    |
    v
YOU PRESS STOP
    |
    v
Session status changes to "processing"
Wait for any in-flight Prompt A to finish
    |
    v
PROMPT B FIRES
  - Sends a Screenshot Index (per-capture metadata: app, title, URL, trigger type)
  - Sends ALL analyses from the session (text, no images)
  - Each analysis annotated with apps/URLs from its screenshots
  - Sends all answered questions
  - Sends session duration and capture count
  - AI returns: title + summary + tasks + steps + platforms
    |
    v
RESULTS ARE SAVED
  - For each task: find or create (exact → fuzzy → semantic match)
  - For each task: create task_execution record
  - For each step: create step record linked to capture
  - For each platform: find or create, merge knowledge if needed
    (platform knowledge merge = separate small AI call)
  - All records marked sync_status = "pending"
  - Session auto-renamed from Prompt B title (if user hasn't renamed)
    |
    v
Session status changes to "completed"
UI shows summary (task count, platform count)
    |
    v
QUESTIONS RESOLVE OVER TIME (hours/days later)
  - User answers, dismisses, or questions expire (24h)
  - After each answer/dismiss/expiry, system checks:
    are ALL questions for this workflow resolved?
  - If yes, and workflow is <7 days old, and not already re-run:
    -> Re-run Prompt B with user-provided answers included
    -> Update existing tasks/steps/platforms (no duplicates)
    -> Set prompt_b_rerun flag to prevent repeat re-runs
    |
    v
SYNC ENGINE PICKS UP PENDING DATA
  - Uploads screenshots to S3
  - Sends metadata to PostgreSQL via API
  - Marks records as "synced"
    |
    v
DATA AVAILABLE VIA MCP API
  - AI agents can search tasks, get task details
  - AI agents can search platforms, get platform knowledge
  - AI agents can ask the user questions
```

---

## Part 6: All The Numbers

Every timing value, threshold, and limit in the system:

### Capture System
| Setting | Value | Configurable? |
|---------|-------|---------------|
| Periodic capture interval | 3000ms (3s) | Yes, 1-10s in Settings |
| Click debounce | 100ms | In config, not in UI |
| Keypress debounce | 500ms | In config, not in UI |
| Window polling interval | 500ms | No |
| URL polling interval | 1000ms (1s) | No |
| URL cache TTL | 500ms | No |
| AppleScript timeout | 2000ms (2s) | No |
| Inactivity threshold | 120000ms (2 min) | In config, not in UI |
| Inactivity check interval | 30000ms (30s) | No |
| Dedup hash cache size | 10 frames | No |
| Dedup comparison window | 10000ms (10s) | No |
| First screenshot delay | 300ms after start | No |

### AI Processing
| Setting | Value | Configurable? |
|---------|-------|---------------|
| Initial delay before first Prompt A | 30000ms (30s) | No |
| Screenshot sliding window (Prompt A) | 5 screenshots | No |
| Reduced window (on token limit) | 3 screenshots | No |
| Minimum window | 1 screenshot | No |
| Max consecutive failures before pause | 3 | No |
| Failure pause duration | 60000ms (60s) | No |
| API key refresh interval | 24 hours | No |
| Question expiry | 24 hours | No |
| Max pending questions per user | 10 | No |
| AI max retries | 3 attempts | No |
| AI retry delays | 1s, 2s, 4s | No |
| Grok rate limit | 480 req/min | No |
| Gemini rate limit | 1000 req/min | No |
| Temperature | 0.3 | No |
| Concurrency limit | 1 (serial) | No |

### Image Compression
| Setting | Value | Configurable? |
|---------|-------|---------------|
| Output format | WebP | In config |
| Quality | 80 | In config |
| Max width | 1920px | In config |
| Thumbnail max width | 320px | No |
| Thumbnail quality | 60 | No |

### Sync
| Setting | Value | Configurable? |
|---------|-------|---------------|
| Sync check interval | 5000ms (5s) | No |
| Batch size | 50 captures | No |
| Concurrent uploads | 5 | No |
| Upload timeout | 60000ms (60s) | No |
| Max retries | 5 | No |
| Initial retry delay | 1000ms (1s) | No |
| Max retry delay | 60000ms (60s) | No |
| Network check interval | 10000ms (10s) | No |
| Storage limit | 10 GB | In settings DB |
| Auto-cleanup interval | 6 hours | No |
| Cleanup retention period | 360 days | In settings DB |

### Cost
| Metric | Grok | Gemini |
|--------|------|--------|
| Input token price | $0.20 per 1M tokens | $0.50 per 1M tokens |
| Output token price | $0.50 per 1M tokens | $3.00 per 1M tokens |

---

## Part 7: MCP API — How AI Agents Access Your Data

Once your recordings are synced to the cloud, external AI agents (like Claude, ChatGPT, or custom agents) can query your data through the MCP API. This is the entire point of Nimbus — you record how you do things, and AI agents can look it up later.

### Authentication

Agents authenticate with an API key you generate in the Nimbus app. Every request includes an `X-Api-Key` header. Keys are hashed (SHA-256) in the database, so the raw key is never stored. Rate limiting is per-key with three tiers: 100 requests/minute, 1,000 requests/hour, and 10,000 requests/day.

### The 7 MCP Tools

All tools are available via the MCP server (`@nimbus-app/mcp` npm package) or directly at `POST /mcp/v1/tools/<tool_name>`.

---

#### `nimbus_search_tasks` — Find task patterns by natural language

An agent asks: "How does the user submit assignments?" and gets back matching tasks.

**Input**:
```json
{
  "query": "submit assignment",
  "limit": 5,
  "last_days": 30
}
```

- `query` (optional): Natural language search (omit to list recent tasks)
- `limit` (optional): 1–20 results, default 5
- `platform_filter` (optional): Filter by platform name
- `after` / `before` (optional): ISO date strings for time filtering
- `last_days` (optional): Shorthand for "within the last N days"

**Response**:
```json
{
  "tasks": [
    {
      "id": "a1b2c3d4-...",
      "name": "Submit Canvas Assignment",
      "description": "Navigate to the Assignments page in Canvas LMS...",
      "confidence": 0.95,
      "occurrence_count": 7,
      "last_performed": "2026-02-05T18:30:00Z",
      "platforms": ["Canvas LMS", "Finder"]
    }
  ],
  "total_matches": 1
}
```

**How search works**: Uses pgvector semantic search with OpenAI `text-embedding-3-small` embeddings (512-dim cosine similarity) to find relevant tasks, then fetches full details from PostgreSQL. Falls back to PostgreSQL `ILIKE` search if embedding generation fails or no rows have embeddings yet.

---

#### `nimbus_get_task` — Get full task details with step-by-step examples

Once an agent finds a task, it can get the full breakdown — description, platforms, and recent executions with screenshots.

**Input**:
```json
{
  "task_id": "a1b2c3d4-...",
  "include_executions": 2
}
```

- `task_id` (required): UUID from search results
- `include_executions` (optional): 1–5 recent executions to include (default 2)

**Response**:
```json
{
  "task": {
    "id": "a1b2c3d4-...",
    "name": "Submit Canvas Assignment",
    "description": "Navigate to the Assignments page in Canvas LMS...",
    "confidence": 0.95,
    "occurrence_count": 7,
    "platforms": [
      {
        "id": "p1p2p3-...",
        "name": "Canvas LMS",
        "knowledge": "Canvas LMS is a learning management system..."
      }
    ]
  },
  "recent_executions": [
    {
      "id": "e1e2e3-...",
      "performed_at": "2026-02-05T18:30:00Z",
      "context": "Submitted final project for CS301.",
      "steps": [
        {
          "position": 1,
          "description": "Opened Chrome and navigated to canvas.university.edu...",
          "screenshot_url": "https://s3.amazonaws.com/nimbus/captures/abc123.webp"
        }
      ]
    }
  ]
}
```

This is the most powerful tool — an agent gets a reusable description of what the task IS, plus concrete examples of how it was actually done (with screenshots the agent can view).

---

#### `nimbus_search_workflows` — Search recording sessions by query

**Input**:
```json
{
  "query": "code review",
  "limit": 5,
  "last_days": 7
}
```

- `query` (optional): Natural language search (omit to list recent workflows)
- `limit` (optional): 1–20 results, default 5
- `after` / `before` / `last_days` (optional): Time filtering

**Response**: Session summaries with capture/analysis counts and top tasks.

---

#### `nimbus_get_workflow` — Get a workflow's task breakdown

**Input**:
```json
{
  "workflow_id": "w1w2w3-..."
}
```

- `workflow_id` (required): UUID from search results

**Response**: Ordered task list with descriptions and platforms for that session.

---

#### `nimbus_search_platforms` — Find apps and websites the user has used

**Input**:
```json
{
  "query": "code editor",
  "limit": 5
}
```

- `query` (optional): Platform name or description (omit to list recent platforms)
- `limit` (optional): 1–20 results, default 5
- `after` / `before` / `last_days` (optional): Time filtering

**Response**:
```json
{
  "platforms": [
    {
      "id": "p1p2p3-...",
      "name": "VS Code",
      "type": "app",
      "identifiers": { "bundleIds": ["com.microsoft.VSCode"], "domains": [] },
      "knowledge": "VS Code is a code editor. The file explorer is in the left sidebar...",
      "workflow_count": 23,
      "first_seen": "2026-01-15T09:00:00Z",
      "last_seen": "2026-02-06T10:15:00Z",
      "related_tasks": [
        { "id": "t1...", "name": "Debug Python script", "occurrence_count": 5 },
        { "id": "t2...", "name": "Git commit and push", "occurrence_count": 12 }
      ]
    }
  ],
  "total_matches": 1
}
```

**How search works**: pgvector semantic search with OpenAI embeddings for relevance ranking. Returns up to 5 related tasks per platform, sorted by occurrence count. Falls back to PostgreSQL `ILIKE` if vector search is unavailable.

---

#### `nimbus_ask_user` — Queue a question for the user

Agents can ask the user clarification questions asynchronously. The question appears in the Nimbus desktop app.

**Input**:
```json
{
  "question": "Which Canvas course should I submit the assignment to?",
  "context": "I found 3 courses in your Canvas recordings and need to know which one.",
  "suggested_answers": ["CS301 - Data Structures", "CS201 - Algorithms", "MATH101 - Calculus"]
}
```

- `question` (required): The question text
- `context` (optional): Why the agent is asking
- `suggested_answers` (optional): Up to 5 quick-response options

**Response**:
```json
{
  "question_id": "q1q2q3-...",
  "status": "queued"
}
```

**Limits**: Max 10 pending questions per user at a time. If the limit is reached, the oldest pending questions are auto-expired. Questions expire after 24 hours if unanswered.

---

#### `nimbus_get_question_status` — Poll for the user's answer

**Input**:
```json
{
  "question_id": "q1q2q3-..."
}
```

- `question_id` (required): UUID from `nimbus_ask_user` response

**Response**:
```json
{
  "question_id": "q1q2q3-...",
  "question": "Which Canvas course should I submit the assignment to?",
  "status": "answered",
  "answer": "CS301 - Data Structures",
  "answered_at": "2026-02-06T11:05:00Z",
  "created_at": "2026-02-06T11:00:00Z",
  "expires_at": "2026-02-07T11:00:00Z"
}
```

**After resolution**: Once all questions for a completed workflow are resolved (answered, expired, or dismissed), Prompt B is automatically re-run with the user-provided answers. This closes the gap where answers provided after session end were previously dead-ends.

---

### Real-World Example: An Agent Doing a Task for You

Here's a concrete scenario of how an AI agent would use the tools together.

**Scenario**: You tell Claude "Submit my CS301 final project to Canvas."

```
STEP 1: Agent searches for how you do this
─────────────────────────────────────────
POST nimbus_search_tasks
{ "query": "submit assignment Canvas", "limit": 3 }

→ Returns: "Submit Canvas Assignment" (task_id: "a1b2c3d4", 7 occurrences)

STEP 2: Agent gets the full task with recent examples
──────────────────────────────────────────────────────
POST nimbus_get_task
{ "task_id": "a1b2c3d4", "include_executions": 2 }

→ Returns: Task description explaining the submission flow,
   plus 2 recent executions with step-by-step screenshots.
   Agent now knows: go to Assignments, click assignment,
   upload file, click Submit, wait for green confirmation.

STEP 3: Agent checks what it knows about Canvas
────────────────────────────────────────────────
POST nimbus_search_platforms
{ "query": "Canvas LMS" }

→ Returns: Canvas platform with knowledge about URL patterns,
   file upload limits (50MB), supported formats, and UI quirks.

STEP 4: Agent needs to clarify something
─────────────────────────────────────────
POST nimbus_ask_user
{
  "question": "Where is the final project file?",
  "context": "I need to know which file to upload to Canvas.",
  "suggested_answers": [
    "~/Desktop/project.zip",
    "~/Documents/CS301/final.zip"
  ]
}

→ Returns: question_id "q1q2q3"

STEP 5: Agent polls for your answer
────────────────────────────────────
POST nimbus_get_question_status
{ "question_id": "q1q2q3" }

→ You answer in the Nimbus app: "~/Desktop/project.zip"
→ Agent gets: { "status": "answered", "answer": "~/Desktop/project.zip" }

STEP 6: Agent executes the task
───────────────────────────────
Using the task description, step-by-step screenshots, and platform
knowledge, the agent replicates what you've done 7 times before:
opens Canvas, navigates to CS301 → Assignments → Final Project,
uploads project.zip, and clicks Submit.
```

### What Makes This Powerful

The key insight is that Nimbus doesn't store rigid automation scripts. It stores:

1. **Task descriptions** — free-form text explaining what the task IS, written for AI agents to understand. Includes what stays the same every time (the pattern) and what changes (the variables).

2. **Step narratives** — natural language descriptions of each action ("Clicked the Submit button after attaching the file"), not brittle selectors or coordinates.

3. **Platform knowledge** — accumulated understanding of how apps and websites work, updated every time you use them. An agent reading this knows where buttons are, what the URL patterns look like, and what quirks to watch out for.

4. **Real examples with screenshots** — actual instances of the task being performed, so the agent can see exactly what the UI looks like at each step.

An agent consuming this API doesn't need to figure out how Canvas works from scratch. It has your accumulated experience to draw from.
