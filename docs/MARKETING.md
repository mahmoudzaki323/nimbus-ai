# Nimbus — The Memory Layer for AI Agents

## The Problem

Every time an AI agent performs a task for you, it starts from scratch.

Claude doesn't know your Jira board is called `ACME-Web`. Cursor doesn't know your staging server requires a VPN first. Windsurf doesn't know that the Submit button in your company's Concur instance needs to be clicked twice because of a UI lag. No agent remembers that last Tuesday, it already figured out the Clipboard API is blocked in NotebookLM — so it hits the same wall again today.

AI agents can code, browse, send messages, manage files, coordinate sub-agents. What they can't do is remember how *you specifically* work. Your tools. Your configurations. Your workarounds. Your internal apps that have zero public documentation.

This isn't a compute problem or a model problem. It's a knowledge problem. Agents have execution capability without memory.

Nimbus closes that gap.

---

## What Nimbus Is

Nimbus is a background desktop app that records how you work and makes that knowledge available to AI agents on demand.

It records your screen while you work, uses AI to understand what you're doing and why, and organizes everything into a structured knowledge base of **tasks**, **steps**, **platform knowledge**, and **agent notes**. AI agents — Claude, Cursor, Windsurf, or any MCP-compatible tool — query that knowledge base in real-time to learn how you do things before they attempt to do them for you.

Instead of explaining your workflow to an AI agent every time, you show Nimbus once. From then on, every agent you use already knows.

---

## How It Works

### 1. Record

Click Start Recording and go about your work. Nimbus captures screenshots in the background — at regular intervals (every 3 seconds by default, configurable 1–10s) and on meaningful events: mouse clicks, keypresses, app switches, and URL navigation changes. Each capture records:

- The screenshot itself (compressed WebP)
- Which app you're in (name, bundle ID, window title)
- The current URL (if you're in a browser)
- What triggered the capture (click, keypress, app switch, URL change, periodic timer)
- Mouse position and screen dimensions

You don't narrate. You don't configure. You just work.

**Duplicate detection** skips visually identical frames automatically — Nimbus uses perceptual hashing to compare each screenshot against the last 10 frames. If the screen hasn't meaningfully changed, the capture is discarded before it reaches AI or storage.

**Inactivity detection** pauses captures after 2 minutes of no mouse or keyboard activity, and resumes when you come back.

Sessions auto-name themselves based on what you did (e.g., "Submitting Expense Report" instead of "Workflow 1:45 PM"). They cap at 40 minutes, and you can pause/resume anytime. A small floating pill in the corner of your screen shows you're recording — it stays out of your way until you need it.

### 2. Understand — Real-Time AI Analysis

While you record, AI analyzes your screenshots in real-time, directly on your device. This happens in two passes:

#### Prompt A: What Are You Doing Right Now?

Every 5 non-duplicate captures (after a 30-second warmup at session start), Nimbus sends the AI:
- The last 5 screenshots as images
- Metadata for each (app, URL, trigger type, mouse position, screen dimensions)
- All prior analyses from this session
- Any questions you've answered so far

The AI returns a focused, log-entry-style observation of what's happening on screen right now — not a re-summary of the whole session. Each analysis describes only what changed since the last one: specific actions, UI elements, platform transitions, and immediate intent. It also returns a confidence score.

Only one AI call runs at a time. If new captures arrive while a call is in-flight, they queue and are included in the next call. This means Nimbus never floods the AI with overlapping requests and never blocks your computer.

#### Prompt B: Organize the Session

When you stop recording, a second AI pass receives the entire chain of Prompt A analyses and organizes the session into structured output. This is where the real value is created:

**Tasks** — Reusable patterns, not one-time events. "Submit expense report in SAP Concur" is a Task. If you do it 15 times, it's still one Task with 15 executions. Each task description is a playbook: the reusable procedure, prerequisites, completion criteria, and non-obvious gotchas — all written for AI agent consumption, not for human reading.

**Steps** — Natural language narratives of each action within a task, linked to specific screenshots. Not `{type: "click", target: "button"}` — but "Clicked the Submit button after verifying the total matched the receipt." Steps describe what you did in a way another agent can understand and adapt, not mechanically replay.

**Platform Knowledge** — How each app and website works *in your specific setup*. Not generic documentation — your workspace layout, your team names, your custom views, your project structure, your navigation paths. For well-known tools, Nimbus skips the generic stuff and focuses on what's unique to your instance. For internal or uncommon tools, it captures both how the tool works generally and how you specifically use it.

**Workflow Summary** — A short title (max 4 words, used to auto-name the session) and an overall summary of what you accomplished.

### 3. Learn Over Time — Compounding Knowledge

This is where Nimbus diverges from any other recording tool. The knowledge base doesn't just accumulate data — it refines and compounds over time through three mechanisms:

#### Task Matching

When Prompt B identifies a task, Nimbus doesn't blindly create a new record. It checks for existing matches using a three-tier approach:

1. **Exact match** (case-insensitive): "Submit Expense Report" matches "submit expense report" — instant, free
2. **Substring match**: "Code Review" matches "Code Review on GitHub" — instant, free
3. **Semantic match** (AI-powered): All remaining unmatched tasks are sent in a single batched AI call. "Review pull request" is recognized as the same activity as "Code review on GitHub" if confidence exceeds 80%.

When a match is found, the existing task's occurrence count is incremented, its description is updated with insights from the new session, and a new execution record is created under the existing task. When no match is found, a new task is created.

This means the third time you submit an expense report, Nimbus doesn't create three separate "submit expense report" tasks. It recognizes it's the same pattern, refines the description with each observation, and tracks that you've done it three times. The task description evolves from a rough sketch into a reliable, detailed playbook.

#### Platform Knowledge Accumulation

Platform knowledge works the same way — but instead of simple matching, new observations are *merged* into existing knowledge via a dedicated AI call.

The first time Nimbus sees you use Canvas, it might note: "Canvas is an LMS. Gradebook and Assignments are accessible from the left sidebar."

By the fifth session, after the AI has merged observations from multiple recordings, it knows: "This user has CS101, CS201, and CS301 enrolled. Grades are displayed in letter + percentage format. Assignment due dates are listed with submission status. The submission UI varies by assignment type — CS101 uses file upload, CS201 uses inline text. Late submissions may register incorrectly if submitted at 11:59 PM due to a timezone discrepancy."

That's not generic Canvas documentation. That's a specific guide to how *this user's* Canvas instance works, accumulated from direct observation over multiple sessions.


### 4. Agent Notes — Recursive Knowledge Accumulation

This is the feature that turns Nimbus from a recording tool into a learning system.

Agent Notes are tips and gotchas attached to tasks. Both AI agents and users can create them. When an agent performs a task and hits something unexpected — a broken API, a quirky UI, a workaround that isn't in the steps — it writes a note. The next agent that looks up the same task sees that note immediately, before it even starts working.

**How agents write notes:**

An agent calls `nimbus_add_task_note` via MCP with a task ID and plain text content (up to 1,000 characters). The tool description explicitly tells agents when to use it:

> "Leave a note on a task for future agents. Only use this when you hit something unexpected — a workaround, a gotcha, a broken approach, or something non-obvious that would save the next agent time."

Real examples of what agents write:
- "SAP Concur requires clicking 'Submit Draft' twice due to UI lag."
- "The search bar on this site doesn't work with copy-paste — type the query manually."
- "File uploads fail silently if the file is over 10MB. No error message. Split into smaller files."
- "Clipboard API is blocked in NotebookLM — use document.execCommand('insertText') instead."
- "After changing team settings, refresh the page or changes won't persist."

**How agents read notes:**

When an agent calls `nimbus_get_task` (the MCP tool that returns the full playbook for a task), agent notes are included in the response *before* the execution history. The agent sees the gotchas first, before it looks at the step-by-step instructions. This is automatic — the agent doesn't need to specifically request notes.

**Cross-agent learning:**

Each note is tagged with its source — "claude-desktop", "cursor", "user", or whatever agent left it. A note written by Claude is visible to Cursor. A note written by Cursor is visible to Windsurf. A note written by you is visible to all of them. Every agent that touches a task can read from and contribute to the same pool of institutional knowledge.

**The feedback loop:**

```
Agent discovers gotcha → writes note via MCP
    → Note stored in cloud, synced to desktop within 60 seconds
        → Next agent calls nimbus_get_task → sees note immediately
            → Avoids the same mistake → possibly discovers a new gotcha → writes another note
```

This is recursive. The knowledge base gets better every time an agent interacts with it. One agent notes a gotcha. Another adds a faster approach. A third flags a change in the UI. The task playbook accumulates institutional memory that no single agent session could build alone.

**User control:**

Users see every note in the desktop app's Task Detail view. Users can add their own notes (tagged with source "user"). Users are the only ones who can delete notes — agents are write-only. Each task has a maximum of 10 notes, enforced to keep the signal-to-noise ratio high. Ten well-curated notes are more valuable than a hundred stale ones.

### 5. Connect — MCP Integration

Nimbus makes all of this available to AI agents through the Model Context Protocol (MCP) — the open standard for giving AI tools access to external data.

**Setup takes about 30 seconds:**

1. Generate an API key in the Nimbus app (Settings > Integrations)
2. Add one line of config to your MCP client (Claude Desktop, Cursor, etc.)
3. Your agents can now query your workflow knowledge in real-time

There's also a remote MCP endpoint for clients that support HTTP-based connections — just paste a URL in Claude Desktop's custom connector dialog, authenticate with your API key via a browser-based OAuth flow, and the tools appear.

**What agents get access to:**

When an agent is mid-task and needs to know "how do I navigate to the approval screen in this company's Workday instance," it searches Nimbus. It gets back:
- The task playbook with step-by-step descriptions
- Screenshots for each step
- Platform knowledge for the specific apps involved
- Agent notes with gotchas and workarounds from previous agents
- The ability to ask you a question if the data isn't enough

---

## The Knowledge Base — What Agents Actually See

When an agent queries Nimbus, here's the structure of what it receives:

### Tasks

A Task is a reusable pattern — not a one-time event. "Submit homework on Canvas" is one Task even if performed 15 times. Each task includes:

- **Name**: Short identifier (e.g., "Submit Expense Report")
- **Description**: Playbook-style narrative written for AI consumption — the reusable procedure, instance-specific details separated out, prerequisites, completion criteria, and non-obvious gotchas
- **Confidence**: How certain the AI is about this task identification (0.0–1.0)
- **Occurrence count**: How many times this task has been performed (signals importance)
- **Platforms**: Which apps and websites are involved
- **Agent Notes**: Tips and gotchas from previous agents and the user (max 10, shown before executions)
- **Recent executions**: The last 2–5 times this task was performed, each with full step-by-step detail

### Steps

Each execution of a task contains ordered Steps — natural language narratives describing each action taken, linked to specific screenshots. Steps are written for AI agent consumption:

- "Navigated to the Expense Reports tab in the left sidebar"
- "Clicked 'Create New Report' and selected 'Travel Expense' from the dropdown"
- "Uploaded the receipt PDF by dragging it into the attachment area — the file size must be under 10MB or it silently fails"

Each step links to a screenshot so the agent can see exactly what the UI looked like at that moment.

### Platform Knowledge

A Platform is an app or website with accumulated knowledge about how it works in the user's specific setup. Platforms are identified by bundle IDs (for apps) and domains (for websites), and their knowledge is free-form AI-generated text that gets richer with every recording session.

The knowledge focuses on what matters for navigation and task completion:
- Where things are in the UI (sidebar layout, menu structure, button locations)
- User-specific configuration (project names, team names, custom views, workspace structure)
- Quirks and non-obvious behaviors (timezone issues, UI lag, hidden features)
- How this user's instance differs from the default setup

An agent asked to "check grades on Canvas" might never have seen that exact task recorded. But if it has platform knowledge for this user's Canvas instance — their enrolled courses, where the Gradebook tab is, how grades are displayed — it can figure out the navigation on its own.

### Workflows

A Workflow is a single recording session — everything captured between pressing Record and Stop. Workflows contain:
- Session name (auto-generated from AI analysis, or user-renamed)
- Duration and capture/analysis counts
- Summary of what was accomplished
- List of tasks identified in this session
- All raw captures and analyses (for the full timeline)

### Questions

Nimbus supports two kinds of questions:

**During recording (Prompt A questions):** If the AI is uncertain about what you're doing, it can ask a clarifying question delivered in the floating recorder panel. You set the question mode:
- **Curious** (default): Only asks when genuinely ambiguous — prefers inferring on its own
- **Interactive**: More willing to ask, includes a proactive check-in around 75 seconds into the session
- **Off**: Never asks, always infers

Every question is linked to the specific screenshot that triggered it, so when you review questions later you see exactly what the AI was looking at when it asked. Your answers feed back into the AI — and when all questions for a completed session are resolved, Prompt B automatically re-runs with the answers included, producing significantly better task/step/platform output.

**From AI agents (MCP questions):** When an agent is working and Nimbus data alone isn't enough, it can queue a question for you via `nimbus_ask_user`. The question shows up as a notification on your desktop. The agent doesn't block — it polls for your answer via `nimbus_get_question_status`. Questions expire after 24 hours.

---

## The Seven MCP Tools

These are the tools your AI agents get access to:

| Tool | What it does |
|------|-------------|
| **nimbus_search_tasks** | Find how you do something. "How does the user submit expense reports?" Returns matching tasks with descriptions, occurrence counts, and platform names. Supports time filtering (`after`, `before`, `last_days`). |
| **nimbus_get_task** | Full playbook for a specific task. Returns description, platform knowledge, agent notes (shown first), and up to 5 recent executions with step-by-step descriptions and screenshots. |
| **nimbus_search_workflows** | Browse recording sessions. "What did the user work on last week?" Returns sessions with summaries, capture counts, and related tasks. Supports time filtering. |
| **nimbus_get_workflow** | Overview of a specific session — which tasks were performed, deduplicated by task ID. |
| **nimbus_search_platforms** | Look up an app or website. Returns full accumulated knowledge, identifiers (bundle IDs, domains), usage history, and up to 5 related tasks per platform. Supports time filtering. |
| **nimbus_ask_user** | Queue a question for the user when Nimbus data isn't enough. Returns a `question_id` for polling. |
| **nimbus_get_question_status** | Poll for the user's answer. Returns status (`pending`, `answered`, `expired`, `dismissed`) and the answer text if they responded. |
| **nimbus_add_task_note** | Leave a tip or gotcha on a task for future agents. Plain text, max 1,000 characters, auto-attributed to the agent that wrote it. |

**Search is semantic, not keyword-based.** Queries like "how to deploy" match tasks named "Push to production" without exact wording. The backend uses pgvector with OpenAI embeddings for vector similarity search, with keyword fallback if embeddings aren't available.

---

## What Makes This Different

### It's not screen recording. It's a structured knowledge base for machines.

Loom gives you a video a human watches. Nimbus gives you a structured, queryable knowledge base designed for machine consumption — tasks with playbook descriptions, steps with screenshots, platforms with accumulated navigation knowledge, and agent notes with gotchas. The output isn't a file. It's an API that AI agents call in real-time while they work.

### It's not RPA. There are no brittle scripts.

UiPath and traditional RPA tools record click coordinates and replay them robotically. If a button moves 10 pixels, the script breaks. Nimbus captures intent and context — "clicked the Submit button after verifying the total matched the receipt" — which agents can adapt to different UI states, screen sizes, and layouts. The steps are narratives, not coordinates.

### It's not enterprise process mining. It deploys in minutes, not months.

Celonis reads from system event logs in SAP and Salesforce. It takes months to deploy and costs six figures a year. It only sees what enterprise systems choose to log — not the human layer, not the workarounds, not the exception handling. Nimbus reads directly from the screen, which means it works with every app, including internal tools with no API, no event log, and no integration surface. Install, record, connect.

### AI runs on your device. Raw screenshots never leave unprocessed.

All AI analysis happens in the Electron main process on your computer. The cloud stores only the structured output — task descriptions, step narratives, platform knowledge. Raw screenshots are uploaded to cloud storage for MCP delivery (so agents can see the screenshots), but the AI that processes those screenshots runs locally. The privacy filter also runs locally, before anything is sent anywhere.

### It's agent-agnostic.

Nimbus doesn't compete with AI agents. It makes all of them better. Claude, Cursor, Windsurf, or any MCP-compatible tool can query the same knowledge base. A note left by Claude is visible to Cursor. Platform knowledge accumulated during a Cursor session is queryable from Windsurf. The knowledge is yours — every agent benefits from it.

### Knowledge compounds. Agents get better every time.

This is the fundamental difference. Recording tools capture a moment. Nimbus builds a knowledge base that improves with every recording session (task descriptions get refined, platform knowledge gets richer), with every agent interaction (notes accumulate, gotchas get documented), and with every answered question (Prompt B re-runs with better context). The tenth time an agent performs a task, it has access to significantly more context than the first time.

---

## The Desktop App

### The Chat Interface

You don't have to wait for an AI agent to query Nimbus. The built-in chat lets you search your own workflow history in natural language.

Ask "How do I submit assignments on Canvas?" and Nimbus queries the cloud knowledge base, pulls up relevant tasks, platforms, and sessions, and generates a conversational response. The AI references specific tasks, platforms, and workflows inline — rendered as clickable pill-shaped cards below each message. Click a workflow card to navigate to its detail view. Click a task card to ask a follow-up question about it.

Responses stream in real-time — tokens appear progressively as the AI generates them. Chat history is saved across sessions (up to 100 sessions, 1,000 messages each). You can start new chats, revisit old ones, or delete conversations you don't need.

This is useful for onboarding new team members ("how does our team deploy to staging?"), refreshing your memory on a process you haven't done in weeks, or verifying that Nimbus captured what you expected.

### The Library

The Library is your central hub for browsing everything Nimbus has recorded and learned:

**Sessions tab** — All your recording sessions, grouped by date ("Today", "Yesterday", etc.). Each row shows the session name, duration, and sync status. Double-click to rename inline. Active sessions appear in a separate section at the top.

**Tasks tab** — Every recurring task pattern Nimbus has identified, loaded from local storage. Each task card shows the name, description preview, confidence badge (color-coded: green >80%, yellow 50–80%, red <50%), occurrence count, last performed date, and platform badges. Filter by search (fuzzy — handles typos and partial words), sort order, verification status, platform, or date range.

Click a task card to open the full detail view: task description, metadata (occurrence count, first/last seen, platforms), agent notes section (with the ability to add your own), and up to 5 recent executions — each with workflow link, context (goal, inputs, outcome), and numbered steps with screenshot thumbnails.

**Platforms tab** — Every app and website detected across your recordings. Each platform card shows the name, type (app/website/both), session count, and a knowledge preview. Expand to see identifiers (bundle IDs, domains) and the full AI-accumulated knowledge rendered as markdown. Filter by search, sort, or type.

### The Floating Recorder

When recording starts, a small always-on-top floating pill (180x44px) appears in the top-right corner. It shows a status dot, status label ("Observing"), a minimize button, and a stop button. When an AI clarification question arrives, the panel expands to 520x520px, showing the question with suggested answers. After you answer or dismiss, it shrinks back.

The status indicator reflects privacy state: when you're on a blocked app or website, the green dot turns amber and the label changes to "Private" — you always know when captures are being skipped.

### The Workflow Detail View

Click any session to see three tabs:

**Overview** — The "agent's eye view." Shows the AI-generated summary, stats (tasks identified, platforms used, analysis runs, questions asked), collapsible task sections with descriptions, steps, and screenshots, collapsible platform sections with accumulated knowledge, and a questions section with status indicators.

**Analyses** — The Prompt A timeline showing how the AI's understanding evolved during recording. Each entry shows what the AI understood at that moment.

**Captures** — The raw screenshot timeline with a paginated grid grouped by time and a per-capture detail modal with metadata sidebar.

---

## Privacy

Screen recording is sensitive. Nimbus has a 7-layer privacy filter that runs locally on your device before any data is sent anywhere:

1. **Password managers** — 1Password, LastPass, Bitwarden, Keychain Access, Dashlane, KeePassX/XC, Enpass, Apple Passwords are auto-blocked by bundle ID
2. **User-blocked apps** — any app you've added to your block list
3. **Private browsing** — incognito/private browser windows are detected and skipped
4. **Default blocked URLs** — 30 patterns covering banking, crypto, healthcare, tax, authentication, and finance sites
5. **User-blocked URL patterns** — any URL patterns you've added
6. **Sensitive window titles** — windows containing password, bank login, 2FA, credit card, social security, authenticator are blocked
7. **Defense-in-depth re-check** — after the primary check, a secondary check runs against the last known app to catch app switches during async capture

**What you control:**
- Add any app or URL pattern to your block list (from Settings or during onboarding)
- Set data retention period (30, 90, 180, 360, or 365 days)
- Delete any session or all sessions at any time
- Opt out of crash reporting and analytics independently

**How data is protected at rest:**
- Screenshots encrypted on disk using AES-256-GCM with a key derived from your OS keychain (Electron's safeStorage API)
- Sensitive database fields (app names, URLs, AI analyses, questions, answers, summaries) are encrypted separately with a different AES-256-GCM key
- Each encrypted value gets a unique initialization vector — no two files or fields share the same IV
- If the OS keychain isn't available, the keys are kept in memory only for the current session — nothing is persisted insecurely

**During recording**, if you wander onto a banking site or open your password manager, Nimbus automatically pauses capture. The floating panel's dot turns amber and the label changes to "Private." When you switch back to regular work, capture resumes. No configuration needed.

**Pre-deletion notifications**: When captures approach the retention cutoff (within 10 days of expiry), a notification appears with a "Renew" button that extends the retention window. Notifications are throttled to once per 24 hours.

---

## Cloud Sync

All data is stored locally first and synced to the cloud for MCP API consumption. The cloud is storage only — zero AI processing happens there.

- Sync runs every 5 seconds when online
- Up to 50 captures synced at once with 5 concurrent uploads
- Screenshots are content-addressed by hash — re-uploading the same screenshot reuses the existing file
- If you go offline, everything queues locally and syncs automatically when you reconnect (immediate batch on reconnection)
- Failed syncs retry with exponential backoff (1s → 2s → 4s → 8s → 16s, capped at 60s, max 5 attempts)
- Only retries on network errors, timeouts, and server errors — not on auth failures or bad requests

Session results (tasks, steps, platforms) sync as a batch after Prompt B completes. The cloud generates pgvector embeddings for semantic search at ingestion time.

---

## Subscription

| | Free | Pro |
|---|---|---|
| Price | $0 | $15/month |
| Recording | Unlimited | Unlimited |
| AI analysis | ~$2/mo of AI processing | ~$6/mo of AI processing |
| MCP access | Full | Full |
| Cloud sync | Full | Full |
| Agent Notes | Full | Full |

The free tier is the trial. No time limit, no credit card required. When you hit the monthly AI analysis cap, recording continues but real-time analysis pauses until the next billing cycle. Your existing knowledge base is still fully queryable by agents — only new AI analysis is paused. Upgrading to Pro raises the cap immediately.

---

## Who This Is For

**Individual knowledge workers** who use AI agents regularly and are tired of re-explaining the same workflows. If you've ever copy-pasted a 3-paragraph prompt describing how your internal tool works into Claude for the fourth time this week — that's the problem Nimbus solves.

**Teams with internal tools** — the CRM no one documented, the approval flow that requires three non-obvious steps, the deployment process that's different from what the wiki says. These are exactly the tools that AI agents fail on because they have no training data. Nimbus captures how these tools actually work, as used by the people who know them.

**AI-first organizations** deploying agents across their teams. Nimbus is the knowledge layer that makes those agents effective from day one instead of requiring weeks of prompt engineering per workflow. One person records the process, every agent on the team benefits.

**Consultancies and system integrators** helping clients adopt AI agents. Instead of manually documenting every client process, record a few sessions and let Nimbus build the knowledge base. Then hand the MCP connection to the agent. The agent notes feature means the knowledge improves with every client engagement.

---

## How It All Fits Together

```
You record a workflow
    └── AI analyzes in real-time (Prompt A)
            ├── Asks clarifying questions if uncertain
            └── Builds chain of understanding
    └── AI organizes session (Prompt B)
            ├── Tasks (matched against existing, deduplicated)
            │     ├── Description (playbook for AI agents)
            │     ├── Steps (narrative + screenshots)
            │     └── Agent Notes (gotchas from previous agents)
            ├── Platform Knowledge (merged with existing, gets richer)
            └── Workflow Summary (auto-names the session)
    └── Synced to cloud
            └── pgvector embeddings generated for semantic search

AI agent queries via MCP
    ├── nimbus_search_tasks → finds relevant tasks
    ├── nimbus_get_task → reads playbook + notes + steps + screenshots
    ├── nimbus_search_platforms → gets navigation knowledge
    ├── Performs the task with full context
    ├── Hits something unexpected
    └── nimbus_add_task_note → leaves a tip for the next agent
            └── Next agent sees the note → avoids the same mistake
                    └── Knowledge compounds
```

The knowledge base improves from three directions simultaneously:
1. **More recordings** → task descriptions get refined, platform knowledge gets richer, occurrence counts track importance
2. **Agent interactions** → notes accumulate, gotchas get documented, workarounds get shared across agents
3. **User answers** → clarifying questions answered during recording trigger Prompt B re-runs with better context

---

## The Bigger Picture

Agents are getting better at executing — coding, browsing, managing files, coordinating other agents. What's not keeping pace is the knowledge layer underneath. Every agent starts cold. No memory of what worked last time. No knowledge of the user's specific tools. No record of the workarounds, the gotchas, the organization-specific steps that determine whether a task actually succeeds.

The gap isn't between "AI can't do X" and "AI can do X." The gap is between "AI can do X in theory" and "AI can do X *the way you need it done, in your specific tools, with your specific configuration, avoiding the specific pitfalls that only someone who's done it before would know about.*"

Nimbus is that layer. Not another agent — a knowledge base every agent can query, contribute to, and learn from.

Record how you work. Let agents learn from it. Let them teach each other what they discover. Stop repeating yourself.

---

*Nimbus is a macOS desktop app. MCP integration works with Claude Desktop, Cursor, Windsurf, and any MCP-compatible client. The MCP server is available as a standalone npm package (`@nimbus-app/mcp`) or via remote HTTP endpoint.*
