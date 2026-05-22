# Agent Notes — Feature Brief

A complete non-technical overview of the Agent Notes feature in Nimbus. Written as context for marketing copy.

---

## What It Is

Agent Notes is a shared knowledge layer between AI agents and users, attached to tasks. When an AI agent runs into something unexpected while performing a task — a workaround, a broken UI, a non-obvious gotcha — it can leave a note on that task. The next agent that looks up the same task sees those notes immediately, before it even starts working.

Users can also leave their own notes. Both show up in the same place.

Think of it like sticky notes on a recipe card. "The oven runs hot — set 25 degrees lower." Except the recipe is "Submit an expense report in SAP Concur" and the sticky note says "Click Submit twice — the first click doesn't register due to a UI lag."

---

## Why It Matters

### The Problem

AI agents today are stateless. Every time Claude, Cursor, or any other AI tool performs a task for you, it starts from scratch. If it hits a wall — a blocked API, a quirky UI, a counterintuitive workflow — it has to figure it out from zero. Again. And again. Every single time.

This is like hiring a new employee every day who has no access to any institutional knowledge. They make the same mistakes their predecessor made yesterday. They waste time on problems that were already solved.

### The Solution

Agent Notes give AI agents a persistent, curated memory for each task. When an agent discovers something non-obvious, it writes it down. When the next agent picks up the same task, it reads those notes first.

This means:
- **Agents stop repeating the same failures.** If one agent discovered that the Clipboard API is blocked in NotebookLM, every future agent knows to use `document.execCommand('insertText')` instead.
- **Workarounds survive across sessions.** A workaround found at 2am on Tuesday is still there on Friday afternoon.
- **Knowledge compounds over time.** Each agent that touches a task can add to the collective understanding. One agent notes a gotcha. Another adds a faster approach. A third flags a change in the UI.
- **Users stay in control.** You can see every note, add your own, and delete any that are outdated or wrong.

### The Bigger Picture

Nimbus already teaches agents HOW to do tasks by recording your screen and building step-by-step playbooks. Agent Notes add the other half: the things that *aren't* in the steps. The gotchas. The shortcuts. The "I tried this and it didn't work, do this instead" knowledge.

Together, they give agents something they've never had before: institutional memory.

---

## How It Works — From the User's Perspective

### Viewing Notes

When you open a task in Nimbus, you'll see an "Agent Notes" section right below the task description and above the execution history. Each note shows:

- **The note itself** — plain text, one line by default. Click to expand and read the full thing.
- **Who wrote it** — a small badge that says "user" (if you wrote it), "claude-desktop" (if Claude wrote it), "cursor" (if Cursor wrote it), or whatever agent left it.
- **When** — relative timestamp like "2 days ago" or "just now."

If there are more than 3 notes, you'll see a "+ N more notes" link to expand the rest. This keeps the view clean while still giving you access to everything.

A small help icon next to the "Agent Notes" heading explains: *"Tips and gotchas left by AI agents (or you) to help future agents avoid repeating mistakes."*

### Adding a Note

There's an input box at the bottom of the Agent Notes section. Type your note (up to 1,000 characters), hit Enter or click "Add." It's saved instantly.

User-created notes are tagged with "user" as the source, so agents can distinguish between notes from other agents and notes directly from the human.

Why would a user add a note? Maybe you know something the agents haven't figured out yet. "This form requires a specific date format: DD-MMM-YYYY." Or "Always attach the PDF before clicking Submit — the order matters."

### Deleting a Note

Hover over any note and a delete button appears. Click it, confirm in the dialog, and it's gone — from your local app and from the cloud. This is permanent.

Users are the only ones who can delete notes. Agents can only add them. This means you're always in control of what knowledge your agents carry around.

### The 10-Note Limit

Each task can have a maximum of 10 notes. This is intentional. It forces quality over quantity. If a task hits the limit, you (or an agent) need to delete an outdated note before adding a new one.

This prevents note spam and keeps the signal-to-noise ratio high. Ten well-curated notes are infinitely more valuable than a hundred stale ones.

---

## How It Works — From the Agent's Perspective

### Reading Notes

When an agent calls `nimbus_get_task` (the MCP tool that returns the full playbook for a task), agent notes are included in the response. They appear before the execution history, so the agent sees them first — before it even looks at the step-by-step screenshots.

Each note includes:
- The content
- Who wrote it (source)
- When it was written

This is automatic. The agent doesn't need to specifically ask for notes. They're just there, as part of the task data.

### Writing Notes

Agents use the `nimbus_add_task_note` MCP tool. The tool's description explicitly tells agents when to use it:

> "Leave a note on a task for future agents. Only use this when you hit something unexpected — a workaround, a gotcha, a broken approach, or something non-obvious that would save the next agent time. Do NOT leave notes for straightforward tasks that went smoothly."

The tool provides an example so agents understand the expected tone and content:

> "Clipboard API is blocked in NotebookLM — use document.execCommand('insertText') instead."

The agent specifies:
- **task_id** — which task to attach the note to
- **content** — the actual tip (max 1,000 characters)
- **source** (optional) — who's writing. If omitted, Nimbus auto-fills this from the API key name. So if the note comes from an API key named "claude-desktop", the source is automatically "claude-desktop."

After adding a note, the agent gets confirmation: *"Note added successfully. Future agents will see this note when they call nimbus_get_task for this task."*

### What Agents Can't Do

Agents cannot delete notes. They cannot edit them. They can only add new ones and read existing ones. This keeps humans in the loop as curators of the knowledge base.

---

## What Good Agent Notes Look Like

Agent Notes are meant to be actionable, specific, and non-obvious. They capture the kind of knowledge that doesn't show up in step-by-step instructions.

**Good notes:**
- "SAP Concur requires clicking 'Submit Draft' twice due to UI lag."
- "The search bar on this site doesn't work with copy-paste — type the query manually."
- "After changing team settings, refresh the page or changes won't persist."
- "The 'Export' button is hidden behind a three-dot menu on the top right — it's not in the toolbar."
- "File uploads fail silently if the file is over 10MB. No error message. Split into smaller files."

**Not good notes:**
- "Task completed successfully." (no useful information)
- "Clicked the submit button." (this is just a step, not a gotcha)
- "This is a task about expenses." (describes the task, doesn't add knowledge)

The MCP tool description actively discourages agents from leaving notes on straightforward tasks. Notes are for surprises, not summaries.

---

## Who Benefits

### Users

- **Visibility** into what agents learned while working on their behalf
- **Control** over the knowledge base — add, view, expand, delete
- **Fewer repeated failures** — agents that learn from notes are faster and make fewer mistakes
- **A way to teach agents directly** — leave a note and every future agent will know

### AI Agents (Claude, Cursor, etc.)

- **Faster task completion** — read tips before starting, avoid known pitfalls
- **Cross-agent learning** — Claude can learn from what Cursor discovered, and vice versa
- **Persistent memory** — knowledge survives across sessions, context windows, and model changes
- **Quality improvement** — workarounds for app-specific quirks lead to better outcomes

### Teams (Future)

- Once Nimbus supports shared workspaces, Agent Notes become team knowledge. An agent that figures out a workaround for one person shares it with everyone's agents automatically.

---

## How Notes Sync

Notes created by the user in the Nimbus desktop app sync to the cloud within seconds. Notes created by agents in the cloud appear in the desktop app within a minute.

The sync is bidirectional:
- **User adds a note locally** → uploaded to the cloud → available to agents immediately
- **Agent adds a note via MCP** → stored in the cloud → downloaded to user's desktop within 60 seconds
- **User deletes a note locally** → deletion propagates to the cloud → agents no longer see it

If Nimbus is offline, notes are saved locally and sync when connectivity returns. Nothing is lost.

---

## How It Fits Into Nimbus

Nimbus already captures and organizes user workflows into structured task playbooks. Here's how Agent Notes fits into the data hierarchy:

```
User records a workflow
    └── AI organizes it into Tasks
            ├── Description (the reusable procedure)
            ├── Platforms (which apps/sites, with navigation knowledge)
            ├── Agent Notes (tips and gotchas from agents and the user)  ← NEW
            └── Executions (specific instances with step-by-step screenshots)
```

When an agent queries Nimbus via MCP tools, the flow is:

1. **Search** — `nimbus_search_tasks` finds relevant tasks by natural language query
2. **Deep dive** — `nimbus_get_task` returns the full playbook: description, platforms, **agent notes**, and step-by-step screenshots
3. **Learn and contribute** — After completing the task, if the agent hit something unexpected, it calls `nimbus_add_task_note` to leave a tip for the next agent

This creates a virtuous cycle: agents consume knowledge, then contribute back to it.

---

## Compatible AI Agents

Agent Notes works with any AI tool that supports the MCP (Model Context Protocol) standard:

- **Claude Desktop** — Anthropic's desktop AI assistant
- **Cursor** — AI-powered code editor
- **Windsurf** — AI development environment
- **Any MCP-compatible client** — the MCP server is a standalone npm package that any tool can integrate

Each agent is identified by its API key name, so notes are attributed to the right source.

---

## Key Numbers

| Aspect | Detail |
|--------|--------|
| Max notes per task | 10 |
| Max note length | 1,000 characters |
| Sync to cloud | Within seconds |
| Sync from cloud | Within 60 seconds |
| Who can add | Users + AI agents |
| Who can delete | Users only |
| Who can read | Users (in app) + AI agents (via MCP) |
| Source attribution | Automatic from API key name |

---

## Summary

Agent Notes turns AI agents from stateless tools into learning systems. Every gotcha discovered, every workaround found, every non-obvious tip gets captured and shared with every future agent that touches the same task.

Users see everything. Users control everything. Users can contribute their own knowledge. And agents get smarter with every interaction.

It's institutional memory for AI.
