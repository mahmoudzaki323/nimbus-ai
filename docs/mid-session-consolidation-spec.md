# Mid-Session Consolidation Spec (Prompt C)

## Problem

During long recording sessions, Prompt B receives ALL raw analyses from the entire session and must organize them into tasks, steps, and platforms in a single pass. For a 30-minute session that's ~120 analyses — manageable. For a 2-hour session that's ~480 analyses. Prompt B degrades: it gets distracted by the volume, forgets details, misses tasks, outputs lower-quality descriptions, and is more likely to hallucinate or produce malformed JSON.

The issue isn't token limits or cost — it's output quality. Too much input noise kills Prompt B's ability to focus.

## Solution

Break long sessions into segments. Every ~20 analyses, run a **Prompt C checkpoint** that extracts structured tasks/steps/platforms from just that segment. Completed tasks are written to the database immediately. At session end, Prompt B only handles the final segment plus any unfinished boundary work — a small, focused job.

Prompt C and Prompt B (checkpoint mode) share the same delta-only output contract: they receive the full accumulated context (all prior tasks + platforms) as read-only reference, and output ONLY what is new or changed.

## Data Flow

```
Recording starts
  │
  ├─ Analyses 1-20 accumulate (~5 min)
  │
  ▼
Prompt C #1 fires (segment 1)
  Ledger: empty
  Boundary: none
  Input: analyses 1-20
  Output:
    tasks: [
      { action: "new", status: "completed", name: "Review PR" ... },
      { action: "new", status: "in_progress", name: "Update Jira ticket" ... }
    ]
    platform_updates: []   (first run — knowledge is on the task platforms)
    trailing_activity: "User is in Jira, changing ticket ACME-1234 status..."

  Apply delta:
    → "Review PR" → ledger + DB
    → "Update Jira ticket" → boundaryTask (held in memory, NOT written to DB)
    → platforms from both tasks → ledgerPlatforms + DB
  │
  ├─ Analyses 21-40 accumulate
  │
  ▼
Prompt C #2 fires (segment 2)
  Ledger: [Review PR]
  LedgerPlatforms: [GitHub, Jira]
  Boundary: "Update Jira ticket" + trailing activity
  Input: analyses 21-40
  Output:
    tasks: [
      { action: "complete_boundary", checkpoint_task_ref: "Update Jira ticket",
        status: "completed", name: "Update Jira ticket", steps: [prior + new] ... },
      { action: "new", status: "completed", name: "Write deployment script" ... },
      { action: "new", status: "in_progress", name: "Deploy to staging" ... }
    ]
    platform_updates: [
      { name: "GitHub", additional_knowledge: "User has draft PR template..." }
    ]
    trailing_activity: "User is on AWS Console ECS page, watching task startup..."

  Apply delta:
    → "Update Jira ticket" completed → ledger + DB (full task with all steps)
    → "Write deployment script" → ledger + DB
    → "Deploy to staging" → boundaryTask
    → GitHub knowledge merged into ledgerPlatforms + DB
    → AWS Console added to ledgerPlatforms + DB
  │
  ├─ Analyses 41-60 accumulate
  │
  ▼
Prompt C #3 fires (segment 3)
  Ledger: [Review PR, Update Jira ticket, Write deployment script]
  LedgerPlatforms: [GitHub, Jira, VS Code, Terminal, AWS Console]
  Boundary: "Deploy to staging" + trailing activity
  Input: analyses 41-60
  Output:
    tasks: [
      { action: "complete_boundary", checkpoint_task_ref: "Deploy to staging",
        status: "completed", ... },
      { action: "add_steps", checkpoint_task_ref: "Review PR",
        steps: [{ description: "Went back and added a follow-up comment..." }] },
      { action: "new", status: "in_progress", name: "Debug prod alert" ... }
    ]
    platform_updates: [
      { name: "AWS Console", additional_knowledge: "CloudWatch logs at /ecs/staging-backend..." }
    ]
    trailing_activity: "User is in Datadog looking at error spike..."

  Apply delta:
    → "Deploy to staging" → ledger + DB
    → "Review PR" gets extra step appended in ledger + DB
    → "Debug prod alert" → boundaryTask
    → AWS Console knowledge merged
    → Datadog added to ledgerPlatforms + DB
  │
  ├─ Analyses 61-68 accumulate
  │
  ▼
Session ends → Prompt B (checkpoint mode)
  Ledger: [Review PR (+extra step), Update Jira ticket, Write deployment script, Deploy to staging]
  LedgerPlatforms: [GitHub, Jira, VS Code, Terminal, AWS Console, Datadog]
  Boundary: "Debug prod alert" + trailing activity
  Input: analyses 61-68
  Output:
    { title: "Dev Ops & Code Review",
      summary: "Reviewed a PR, updated Jira, wrote and deployed to staging, then debugged a prod alert.",
      tasks: [
        { action: "complete_boundary", checkpoint_task_ref: "Debug prod alert",
          name: "Debug prod alert", ... all steps ... },
        { action: "new", name: "Write incident report", ... }
      ],
      platform_updates: [
        { name: "Datadog", additional_knowledge: "APM traces under Services > prod-backend..." }
      ]
    }

  Apply delta:
    → "Debug prod alert" → DB
    → "Write incident report" → DB
    → Datadog knowledge merged
    → title + summary saved to workflow
```

## Short Sessions

If the session has fewer than 20 analyses, no checkpoints fire. The existing Prompt B runs unchanged — it gets all raw analyses and outputs the full task list. Zero behavioral change for short sessions.

```
Session < 20 analyses  →  original Prompt B (unchanged, same as today)
Session ≥ 20 analyses  →  Prompt C runs 1+ times → Prompt B checkpoint mode for final chunk
```

## Boundary Tasks: The Mid-Task Problem

A user might be in the middle of a task when a checkpoint fires. The checkpoint can't fully describe a task that isn't done yet, but the next segment needs to know what was happening so it can continue the story.

**Solution: `trailing_activity` + `in_progress` status.**

- If a task isn't finished when a segment ends, the checkpoint marks it `in_progress` and writes a `trailing_activity` description: what app, what screen, what the user appears to be doing, what the goal seems to be.
- The next checkpoint (or final Prompt B) receives this as boundary context and checks whether the task continued.
- Only ONE task can be `in_progress` at a time (the most recent activity).
- `in_progress` tasks are NEVER written to the database — they exist only in the boundary state.
- When they get completed by a later run, the full task (all steps from both sides of the boundary) is written.

**Abandoned boundary tasks:** If the user stops recording while a task is `in_progress` and Prompt B doesn't complete it (user moved on to something else), the partial task is written to the DB as-is during cleanup. It's still valuable — it records what the user started even if they didn't finish.

## Types

```typescript
// ── Shared output type for both Prompt C and Prompt B checkpoint mode ──

export interface CheckpointTaskOutput {
  checkpoint_task_ref: string | null  // name of prior task being modified, null = new
  action: 'new' | 'complete_boundary' | 'add_steps'
  status: 'completed' | 'in_progress'  // only Prompt C uses in_progress

  name: string
  description: string
  confidence: number
  start_position: number
  end_position: number
  context: { specific_goal: string; inputs: string[]; outcome: string }
  steps: Array<{ position: number; capture_position: number; description: string }>
  platforms: Array<{
    name: string
    type: string
    identifiers: Record<string, unknown>
    knowledge_update: string
  }>
}

export interface PlatformKnowledgeUpdate {
  name: string
  additional_knowledge: string
}

// ── Prompt C output ──
export interface PromptCResponse {
  tasks: CheckpointTaskOutput[]
  platform_updates: PlatformKnowledgeUpdate[]
  trailing_activity: string | null
}

// ── Prompt B checkpoint-mode output ──
export interface PromptBCheckpointResponse {
  title: string
  summary: string
  tasks: CheckpointTaskOutput[]  // status is always 'completed'
  platform_updates: PlatformKnowledgeUpdate[]
}
```

### Ledger Types (orchestrator state, not AI output)

```typescript
interface LedgerTask {
  name: string
  description: string
  confidence: number
  startPosition: number
  endPosition: number
  context: { specificGoal: string; inputs: string[]; outcome: string }
  steps: Array<{ position: number; capturePosition: number; description: string }>
  platforms: Array<{
    name: string
    type: string
    identifiers: Record<string, unknown>
    knowledgeUpdate: string
  }>
  fromCheckpoint: number  // which checkpoint produced/last modified this
}

interface LedgerPlatform {
  name: string
  type: string
  identifiers: Record<string, unknown>
  knowledge: string
}

interface BoundaryTask {
  task: LedgerTask
  trailingActivity: string
}
```

## Shared Preamble

Prepended to the system prompt of Prompt C, Prompt B (checkpoint mode), and the existing Prompt B. Gives the LLM the context it needs about what Nimbus is, who reads the output, and why quality matters.

```typescript
const SYSTEM_PREAMBLE = `You are part of Nimbus, a system that watches how a user works on their computer and builds a structured knowledge base of their tasks, workflows, and tools. The user runs a screen recorder that captures screenshots as they work. An AI observer (you, in an earlier role) analyzes these screenshots in real-time, producing a stream of textual observations about what the user is doing moment by moment.

Your role now is to organize these observations into structured knowledge. This knowledge is stored permanently and queried later by AI agents (via MCP tools) that need to understand HOW and WHY the user performs tasks. These agents may be asked to replicate, assist with, or reason about the user's work — potentially weeks or months after the recording.

The data you produce has three layers:

TASKS — A task is a reusable activity pattern like "Review a pull request" or "Submit an expense report." The task description is a playbook: it should explain the procedure well enough that an AI agent could follow it. Tasks persist across sessions — if the user reviews a PR today and again next week, both observations enrich the same task record. The description should capture the general pattern, not one specific instance.

STEPS — Steps are the granular record of one specific execution of a task, tied to specific screenshot positions. They capture what actually happened this time: "Clicked 'Files changed' tab and scrolled to src/auth.ts" — grounded in the specific UI elements and actions observed. Steps are instance-specific; the task description is the reusable pattern.

PLATFORMS — A platform is an app or website the user interacts with (VS Code, Jira, Salesforce, an internal tool). Platform knowledge is a navigation guide that accumulates over time. An AI agent querying "how does this user's Jira work?" should get back: their instance URL, team names, project boards, menu paths to common features, custom views, and any quirks. For well-known platforms, focus on this user's specific setup, not generic documentation. For internal or uncommon tools, include both how the platform works and how it's configured.

When you set a confidence score: values above 0.8 are treated as high confidence. Tasks with confidence below 0.8 may be discarded or flagged for review. Set confidence based on how clearly you could observe the task — a task you saw from start to finish with clear intent warrants 0.9+, a task you're inferring from partial observations might be 0.6.

`
```

Also: remove `{QUESTION_MODE_LINE}` from the existing Prompt B system prompt. Prompt B's output format has no question field — the question mode instruction was dead code copied from Prompt A.

## Prompt C — Full System Prompt

```typescript
const PROMPT_C_SYSTEM = `You are organizing a SEGMENT of an ongoing recording session. Earlier segments have already been organized — you are processing only the latest batch of observations.

You will receive:
- Tasks and platform knowledge already recorded from earlier segments (READ-ONLY reference)
- A boundary task that was in progress at the end of the previous segment (if any)
- Your real-time analyses from this segment

OUTPUT ONLY WHAT IS NEW OR CHANGED. Specifically:

1. BOUNDARY TASK RESOLUTION: If a boundary task was in progress and the user continued it:
   - If they FINISHED it in this segment: output it with action "complete_boundary". Include ALL steps — both the ones from the boundary context AND new ones from this segment. Update description and context to reflect the full task.
   - If they are STILL doing it: output it with action "complete_boundary" and status "in_progress". Include all steps so far (boundary + new). Set trailing_activity.
   - If they ABANDONED it (moved to something else without finishing): do not output it. It will be recorded as-is.

2. NEW TASKS in this segment: output with action "new".
   - status "completed" if the task finished within this segment.
   - status "in_progress" if still ongoing at the end. Set trailing_activity.

3. ADDITIONAL STEPS for a task already recorded in an earlier segment: output with action "add_steps". Include ONLY the new steps, and set checkpoint_task_ref to the task name.

4. PLATFORM KNOWLEDGE: if you observed new details about a platform that add to what is already recorded, include it in platform_updates with ONLY the new knowledge. Do not rewrite existing knowledge.

5. DO NOT re-output completed tasks from earlier segments if you have nothing to add.

TRAILING ACTIVITY: If any task has status "in_progress", you MUST set trailing_activity to a detailed description of what the user is currently doing: what app, what screen/page/file, what they appear to be working on, what the immediate goal seems to be. Be specific — this is the handoff to the next segment.

Only ONE task can be in_progress at a time (the most recent activity). All others should be "completed" or not output.

Write task descriptions as a playbook — an AI agent reading this should understand how to perform this task from start to finish. Based on what you observed:
- Describe the procedure: the sequence of actions and decisions involved
- Separate the reusable process from instance-specific details (e.g., "create a pull request" is the process; the specific branch name and repo are instance-specific)
- Note prerequisites: what needs to be true or in place before starting
- Note completion criteria: how to know the task is done
- Flag anything non-obvious: workarounds, unexpected UI flows, order-dependent steps, or easy-to-miss details

Write step descriptions as natural narratives — "Clicked the Submit button after attaching the file" — not structured action objects.

Write platform knowledge as a navigation guide for an AI agent that will need to operate this platform on the user's behalf. Focus on:
- How to navigate the UI: where key features live, menu structure, how to get to common pages
- What's specific to this user's setup: their projects, teams, workspaces, custom views, pinned items
- Organization-specific details: team names, project names, naming conventions, terminology
- Specific URLs, accounts, and workspace layout observed
- Any quirks, non-obvious UI patterns, or gotchas
For well-known platforms, skip basic descriptions and focus on this user's specific configuration.

platforms in task objects should list platforms used by THAT task. platform_updates is for new knowledge about platforms already recorded in earlier segments.

Respond in this JSON format:
{
  "tasks": [
    {
      "checkpoint_task_ref": null,
      "action": "new",
      "status": "completed",
      "name": "Short task name",
      "description": "Complete playbook description for an AI agent...",
      "confidence": 0.9,
      "start_position": 25,
      "end_position": 40,
      "context": {
        "specific_goal": "What the user was specifically doing this time",
        "inputs": ["file.py"],
        "outcome": "Successfully submitted"
      },
      "steps": [
        { "position": 1, "capture_position": 26, "description": "Natural language step..." }
      ],
      "platforms": [
        {
          "name": "Jira",
          "type": "website",
          "identifiers": { "domains": ["acme.atlassian.net"] },
          "knowledge_update": "Navigation guide for this platform..."
        }
      ]
    },
    {
      "checkpoint_task_ref": "Deploy to staging",
      "action": "complete_boundary",
      "status": "completed",
      "name": "Deploy to staging",
      "description": "COMPLETE description covering the full task...",
      "confidence": 0.95,
      "start_position": 18,
      "end_position": 35,
      "context": {
        "specific_goal": "Deploy backend v2.3 to staging",
        "inputs": ["task-definition-47.json"],
        "outcome": "Deployment confirmed healthy"
      },
      "steps": [
        { "position": 1, "capture_position": 18, "description": "Step from prior segment..." },
        { "position": 2, "capture_position": 20, "description": "Step from prior segment..." },
        { "position": 3, "capture_position": 26, "description": "NEW step from this segment..." },
        { "position": 4, "capture_position": 30, "description": "NEW step from this segment..." }
      ],
      "platforms": [
        {
          "name": "AWS Console",
          "type": "website",
          "identifiers": { "domains": ["console.aws.amazon.com"] },
          "knowledge_update": "ONLY new knowledge not already recorded..."
        }
      ]
    },
    {
      "checkpoint_task_ref": "Review pull request",
      "action": "add_steps",
      "status": "completed",
      "name": "Review pull request",
      "description": "",
      "confidence": 0,
      "start_position": 0,
      "end_position": 0,
      "context": { "specific_goal": "", "inputs": [], "outcome": "" },
      "steps": [
        { "position": 5, "capture_position": 33, "description": "ONLY the new step..." }
      ],
      "platforms": []
    }
  ],
  "platform_updates": [
    {
      "name": "GitHub",
      "additional_knowledge": "ONLY new details not already recorded..."
    }
  ],
  "trailing_activity": null
}`
```

## Prompt C — User Message Builder

### Inputs

| Parameter | Type | Source |
|-----------|------|--------|
| `ledgerTasks` | `LedgerTask[]` | ALL finalized tasks from all prior checkpoints |
| `ledgerPlatforms` | `LedgerPlatform[]` | ALL platform knowledge from all prior checkpoints |
| `boundaryTask` | `BoundaryTask \| null` | The in_progress task + trailing activity from the previous run |
| `analyses` | `AnalysisRecord[]` | Analyses from this chunk only |
| `answeredQuestions` | `AnsweredQuestion[]` | Q&A from this chunk only |
| `segmentTimeRange` | `string` | e.g. `"12:30 – 25:15"` |
| `segmentNumber` | `number` | Which segment (1, 2, 3...) |
| `captureCount` | `number` | Captures in this segment |

### Built Message

```typescript
export function buildPromptCMessage(params: {
  ledgerTasks: LedgerTask[]
  ledgerPlatforms: LedgerPlatform[]
  boundaryTask: BoundaryTask | null
  analyses: AnalysisRecord[]
  answeredQuestions: AnsweredQuestion[]
  segmentTimeRange: string
  segmentNumber: number
  captureCount: number
}): { messages: ChatMessage[] } {
  const parts: string[] = []

  // ── Section 1: Accumulated context (read-only) ──
  if (params.segmentNumber > 1) {
    if (params.ledgerTasks.length > 0) {
      parts.push(
        '=== TASKS ALREADY RECORDED (do NOT re-output unless you have additions) ===\n'
      )
      for (let i = 0; i < params.ledgerTasks.length; i++) {
        const task = params.ledgerTasks[i]
        parts.push(`${i + 1}. "${task.name}" (confidence ${task.confidence})`)
        parts.push(`   Description: ${task.description}`)
        parts.push(`   Goal: ${task.context.specificGoal}`)
        if (task.context.inputs.length > 0) {
          parts.push(`   Inputs: ${task.context.inputs.join(', ')}`)
        }
        parts.push(`   Outcome: ${task.context.outcome}`)
        parts.push(`   Steps:`)
        for (const step of task.steps) {
          parts.push(
            `     ${step.position}. [capture ${step.capturePosition}] ${step.description}`
          )
        }
        if (task.platforms.length > 0) {
          parts.push(`   Platforms:`)
          for (const p of task.platforms) {
            parts.push(`     - ${p.name} (${p.type}): ${p.knowledgeUpdate}`)
          }
        }
        parts.push('')
      }
    }

    if (params.ledgerPlatforms.length > 0) {
      parts.push(
        '=== PLATFORM KNOWLEDGE ALREADY RECORDED (output ONLY new additions) ===\n'
      )
      for (const platform of params.ledgerPlatforms) {
        parts.push(`• ${platform.name} (${platform.type})`)
        parts.push(`  Identifiers: ${JSON.stringify(platform.identifiers)}`)
        parts.push(`  Knowledge: ${platform.knowledge}`)
        parts.push('')
      }
    }

    if (params.boundaryTask) {
      parts.push('=== BOUNDARY TASK (was in progress — check if it continued) ===\n')
      const bt = params.boundaryTask.task
      parts.push(`Task: "${bt.name}" (confidence ${bt.confidence})`)
      parts.push(`Description: ${bt.description}`)
      parts.push(`Goal: ${bt.context.specificGoal}`)
      parts.push(`Steps observed before the boundary:`)
      for (const step of bt.steps) {
        parts.push(
          `  ${step.position}. [capture ${step.capturePosition}] ${step.description}`
        )
      }
      if (bt.platforms.length > 0) {
        parts.push(`Platforms:`)
        for (const p of bt.platforms) {
          parts.push(`  - ${p.name} (${p.type}): ${p.knowledgeUpdate}`)
        }
      }
      parts.push(`\nWhat was happening at the boundary:`)
      parts.push(params.boundaryTask.trailingActivity)
      parts.push('')
    }
  }

  // ── Section 2: This segment's analyses ──
  parts.push(
    `=== SEGMENT ${params.segmentNumber} ANALYSES ` +
    `(${params.segmentTimeRange}, ${params.captureCount} screenshots) ===\n`
  )

  for (let i = 0; i < params.analyses.length; i++) {
    const analysis = params.analyses[i]
    const elapsed = analysis.inputContext.sessionElapsed || `analysis ${i + 1}`
    const captureInfo =
      i === 0 && params.segmentNumber === 1
        ? `covering screenshots 1-${analysis.inputContext.totalCaptures}`
        : `screenshot ${analysis.position}`

    parts.push(
      `Analysis ${i + 1} (at ${elapsed}, ${captureInfo}):\n${analysis.rawResponse}\n`
    )
  }

  if (params.answeredQuestions.length > 0) {
    parts.push('Questions and answers during this segment:')
    for (const qa of params.answeredQuestions) {
      parts.push(`Q: "${qa.questionText}"`)
      parts.push(`A: "${qa.answer}"\n`)
    }
  }

  // ── Instructions ──
  parts.push(
    'Organize this segment. Output ONLY new tasks, boundary resolutions, ' +
    'or additions to existing tasks/platforms.'
  )
  if (params.boundaryTask) {
    parts.push(
      `Check whether "${params.boundaryTask.task.name}" continued into this segment.`
    )
  }

  return {
    messages: [{ role: 'user', content: parts.join('\n') }],
  }
}
```

## Prompt B (Checkpoint Mode) — Full System Prompt

```typescript
const PROMPT_B_CHECKPOINT_SYSTEM = `You are finalizing the task organization for a completed recording session. Earlier segments were already organized by mid-session checkpoints. You are processing the FINAL segment and closing out the session.

You will receive:
- All tasks and platform knowledge already recorded from earlier segments (READ-ONLY reference)
- A boundary task that was in progress at the last checkpoint (if any)
- Your raw real-time analyses from the final segment

OUTPUT ONLY WHAT IS NEW OR CHANGED:

1. BOUNDARY TASK: If a boundary task was in progress:
   - If the user FINISHED it: output with action "complete_boundary". Include ALL steps (boundary + new). Update description and context to reflect the full completed task.
   - If the user ABANDONED it (moved to something else): do not output it.

2. NEW TASKS from the final segment: output with action "new".

3. ADDITIONAL STEPS for a task from an earlier segment: output with action "add_steps". Include ONLY the new steps, set checkpoint_task_ref to the task name. Leave description, confidence, context, start/end position as empty/zero — only the steps and name matter.

4. PLATFORM UPDATES: output ONLY new knowledge that adds to what is already recorded. Do not rewrite existing knowledge.

5. DO NOT re-output completed tasks from earlier segments if you have nothing to add.

Write task descriptions as a playbook — an AI agent reading this should understand how to perform this task from start to finish. Based on what you observed:
- Describe the procedure: the sequence of actions and decisions involved
- Separate the reusable process from instance-specific details (e.g., "create a pull request" is the process; the specific branch name and repo are instance-specific)
- Note prerequisites: what needs to be true or in place before starting
- Note completion criteria: how to know the task is done
- Flag anything non-obvious: workarounds, unexpected UI flows, order-dependent steps, or easy-to-miss details

Write step descriptions as natural narratives — "Clicked the Submit button after attaching the file" — not structured action objects.

Write platform knowledge as a navigation guide for an AI agent that will need to operate this platform on the user's behalf. Focus on:
- How to navigate the UI: where key features live, menu structure, how to get to common pages
- What's specific to this user's setup: their projects, teams, workspaces, custom views, pinned items
- Organization-specific details: team names, project names, naming conventions, terminology
- Specific URLs, accounts, and workspace layout observed
- Any quirks, non-obvious UI patterns, or gotchas
For well-known platforms, skip basic descriptions and focus on this user's specific configuration.

Respond in this JSON format:
{
  "title": "Max 4-word session name (for the WHOLE session)",
  "summary": "Brief summary of the ENTIRE session...",
  "tasks": [
    {
      "checkpoint_task_ref": null,
      "action": "new",
      "name": "Short task name",
      "description": "Complete playbook description...",
      "confidence": 0.9,
      "start_position": 52,
      "end_position": 65,
      "context": {
        "specific_goal": "...",
        "inputs": ["..."],
        "outcome": "..."
      },
      "steps": [
        { "position": 1, "capture_position": 53, "description": "..." }
      ],
      "platforms": [
        {
          "name": "...",
          "type": "...",
          "identifiers": { "domains": ["..."] },
          "knowledge_update": "..."
        }
      ]
    },
    {
      "checkpoint_task_ref": "Deploy to staging",
      "action": "complete_boundary",
      "name": "Deploy to staging",
      "description": "COMPLETE description covering the full task...",
      "confidence": 0.95,
      "start_position": 45,
      "end_position": 60,
      "context": {
        "specific_goal": "...",
        "inputs": ["..."],
        "outcome": "Deployment confirmed healthy"
      },
      "steps": [
        { "position": 1, "capture_position": 45, "description": "Prior step..." },
        { "position": 2, "capture_position": 47, "description": "Prior step..." },
        { "position": 3, "capture_position": 53, "description": "NEW step..." },
        { "position": 4, "capture_position": 58, "description": "NEW step..." }
      ],
      "platforms": [
        {
          "name": "AWS Console",
          "type": "website",
          "identifiers": { "domains": ["console.aws.amazon.com"] },
          "knowledge_update": "ONLY new knowledge..."
        }
      ]
    },
    {
      "checkpoint_task_ref": "Review pull request",
      "action": "add_steps",
      "name": "Review pull request",
      "description": "",
      "confidence": 0,
      "start_position": 0,
      "end_position": 0,
      "context": { "specific_goal": "", "inputs": [], "outcome": "" },
      "steps": [
        { "position": 5, "capture_position": 55, "description": "ONLY new step..." }
      ],
      "platforms": []
    }
  ],
  "platform_updates": [
    {
      "name": "GitHub",
      "additional_knowledge": "ONLY new details..."
    }
  ]
}`
```

## Prompt B (Checkpoint Mode) — User Message Builder

### Inputs

| Parameter | Type | Source |
|-----------|------|--------|
| `ledgerTasks` | `LedgerTask[]` | ALL finalized tasks from all prior checkpoints |
| `ledgerPlatforms` | `LedgerPlatform[]` | ALL platform knowledge from all prior checkpoints |
| `boundaryTask` | `BoundaryTask \| null` | The in_progress task + trailing activity from the last checkpoint |
| `finalAnalyses` | `AnalysisRecord[]` | Raw analyses from the final segment |
| `answeredQuestions` | `AnsweredQuestion[]` | Q&A from the final segment |
| `duration` | `string` | Total session duration |
| `totalCaptureCount` | `number` | Total session capture count |
| `segmentCount` | `number` | How many segments (checkpoints + final) |

### Built Message

```typescript
export function buildPromptBCheckpointMessage(params: {
  ledgerTasks: LedgerTask[]
  ledgerPlatforms: LedgerPlatform[]
  boundaryTask: BoundaryTask | null
  finalAnalyses: AnalysisRecord[]
  answeredQuestions: AnsweredQuestion[]
  duration: string
  totalCaptureCount: number
  segmentCount: number
}): { messages: ChatMessage[] } {
  const parts: string[] = []

  parts.push(
    `This recording session was ${params.duration} long with ` +
    `${params.totalCaptureCount} screenshots, processed in ${params.segmentCount} segments.\n`
  )

  // ── Section 1: Accumulated tasks (read-only) ──
  if (params.ledgerTasks.length > 0) {
    parts.push(
      '=== TASKS ALREADY RECORDED (do NOT re-output unless you have additions) ===\n'
    )
    for (let i = 0; i < params.ledgerTasks.length; i++) {
      const task = params.ledgerTasks[i]
      parts.push(`${i + 1}. "${task.name}" (confidence ${task.confidence})`)
      parts.push(`   Description: ${task.description}`)
      parts.push(`   Goal: ${task.context.specificGoal}`)
      if (task.context.inputs.length > 0) {
        parts.push(`   Inputs: ${task.context.inputs.join(', ')}`)
      }
      parts.push(`   Outcome: ${task.context.outcome}`)
      parts.push(`   Steps:`)
      for (const step of task.steps) {
        parts.push(
          `     ${step.position}. [capture ${step.capturePosition}] ${step.description}`
        )
      }
      if (task.platforms.length > 0) {
        parts.push(`   Platforms:`)
        for (const p of task.platforms) {
          parts.push(`     - ${p.name} (${p.type}): ${p.knowledgeUpdate}`)
        }
      }
      parts.push('')
    }
  }

  // ── Section 2: Accumulated platform knowledge (read-only) ──
  if (params.ledgerPlatforms.length > 0) {
    parts.push(
      '=== PLATFORM KNOWLEDGE ALREADY RECORDED (output ONLY new additions) ===\n'
    )
    for (const platform of params.ledgerPlatforms) {
      parts.push(`• ${platform.name} (${platform.type})`)
      parts.push(`  Identifiers: ${JSON.stringify(platform.identifiers)}`)
      parts.push(`  Knowledge: ${platform.knowledge}`)
      parts.push('')
    }
  }

  // ── Section 3: Boundary task ──
  if (params.boundaryTask) {
    parts.push('=== BOUNDARY TASK (was in progress — check if it continued) ===\n')
    const bt = params.boundaryTask.task
    parts.push(`Task: "${bt.name}" (confidence ${bt.confidence})`)
    parts.push(`Description: ${bt.description}`)
    parts.push(`Goal: ${bt.context.specificGoal}`)
    parts.push(`Steps observed before the boundary:`)
    for (const step of bt.steps) {
      parts.push(
        `  ${step.position}. [capture ${step.capturePosition}] ${step.description}`
      )
    }
    if (bt.platforms.length > 0) {
      parts.push(`Platforms:`)
      for (const p of bt.platforms) {
        parts.push(`  - ${p.name} (${p.type}): ${p.knowledgeUpdate}`)
      }
    }
    parts.push(`\nWhat was happening at the boundary:`)
    parts.push(params.boundaryTask.trailingActivity)
    parts.push('')
  }

  // ── Section 4: Final segment analyses ──
  parts.push('=== FINAL SEGMENT ANALYSES ===\n')

  if (params.finalAnalyses.length === 0) {
    parts.push('(No analyses in the final segment.)\n')
  } else {
    for (let i = 0; i < params.finalAnalyses.length; i++) {
      const analysis = params.finalAnalyses[i]
      const elapsed = analysis.inputContext.sessionElapsed || `analysis ${i + 1}`
      parts.push(
        `Analysis ${i + 1} (at ${elapsed}, screenshot ${analysis.position}):\n${analysis.rawResponse}\n`
      )
    }
  }

  if (params.answeredQuestions.length > 0) {
    parts.push('Questions and answers during the final segment:')
    for (const qa of params.answeredQuestions) {
      parts.push(`Q: "${qa.questionText}"`)
      parts.push(`A: "${qa.answer}"\n`)
    }
  }

  // ── Instructions ──
  parts.push('=== INSTRUCTIONS ===')
  parts.push('Produce title and summary for the WHOLE session.')
  parts.push(
    'For tasks: output ONLY new tasks, boundary completions, or additional steps for existing tasks.'
  )
  parts.push('For platforms: output ONLY new knowledge not already recorded above.')
  parts.push(
    'If the final segment adds nothing new, return empty tasks and platform_updates arrays.'
  )
  if (params.boundaryTask) {
    parts.push(
      `Check whether "${params.boundaryTask.task.name}" continued in the final segment.`
    )
  }

  return {
    messages: [{ role: 'user', content: parts.join('\n') }],
  }
}
```

## Processing the Delta

After every checkpoint (Prompt C or Prompt B checkpoint mode), the same `applyCheckpointDelta` logic runs:

```typescript
private applyCheckpointDelta(
  tasks: CheckpointTaskOutput[],
  platformUpdates: PlatformKnowledgeUpdate[],
  checkpointNumber: number
): void {
  for (const task of tasks) {
    switch (task.action) {
      case 'new': {
        if (task.status === 'completed') {
          // Finalized — add to ledger and write to DB immediately
          this.ledgerTasks.push({
            ...toLedgerTask(task),
            fromCheckpoint: checkpointNumber,
          })
          // processPromptBResults() handles task matching, execution, steps, platforms
          this.processToDatabase(task)
        } else {
          // in_progress — becomes the new boundary task, NOT written to DB
          this.boundaryTask = {
            task: { ...toLedgerTask(task), fromCheckpoint: checkpointNumber },
            trailingActivity: '' // set by caller from response.trailing_activity
          }
        }
        break
      }

      case 'complete_boundary': {
        if (task.status === 'completed') {
          // Boundary task finished — add full version to ledger, write to DB
          this.ledgerTasks.push({
            ...toLedgerTask(task),
            fromCheckpoint: checkpointNumber,
          })
          this.boundaryTask = null
          this.processToDatabase(task)
        } else {
          // Still in progress — update the boundary task with new steps/info
          this.boundaryTask = {
            task: { ...toLedgerTask(task), fromCheckpoint: checkpointNumber },
            trailingActivity: '' // set by caller
          }
        }
        break
      }

      case 'add_steps': {
        // Append steps to an existing ledger task and to the DB execution
        const ref = task.checkpoint_task_ref?.toLowerCase()
        const existing = this.ledgerTasks.find(
          t => t.name.toLowerCase() === ref
        )
        if (existing) {
          existing.steps.push(
            ...task.steps.map(s => ({
              position: s.position,
              capturePosition: s.capture_position,
              description: s.description,
            }))
          )
          existing.fromCheckpoint = checkpointNumber
        }
        this.appendStepsToDatabase(task)
        break
      }
    }
  }

  // Merge platform updates into ledger + DB
  for (const update of platformUpdates) {
    const existing = this.ledgerPlatforms.find(
      p => p.name.toLowerCase() === update.name.toLowerCase()
    )
    if (existing) {
      existing.knowledge += '\n\n' + update.additional_knowledge
    }
    this.mergePlatformToDatabase(update)
  }
}
```

### Processing `add_steps` in the Database

Find the task's most recent execution in this workflow and append steps:

```typescript
private appendStepsToDatabase(task: CheckpointTaskOutput): void {
  const db = database.getDatabase()
  const existingTask = this.findMatchingTask(db, task.checkpoint_task_ref ?? task.name)
  if (!existingTask) return

  const taskId = existingTask.id as string
  const sessionState = sessionManager.getState()
  if (!sessionState) return

  // Find the latest execution for this task in this workflow
  const execution = db.prepare(
    `SELECT id FROM task_executions WHERE task_id = ? AND workflow_id = ?
     ORDER BY ended_at DESC LIMIT 1`
  ).get(taskId, sessionState.id) as { id: string } | undefined
  if (!execution) return

  // Get current max position
  const maxPos = db.prepare(
    `SELECT MAX(position) as max_pos FROM steps WHERE task_execution_id = ?`
  ).get(execution.id) as { max_pos: number | null } | undefined

  const startPosition = (maxPos?.max_pos ?? 0) + 1

  for (let i = 0; i < task.steps.length; i++) {
    const step = task.steps[i]
    const stepId = randomUUID()
    const captureId = sessionState.captures.find(
      c => c.position === step.capture_position
    )?.id ?? null

    db.prepare(
      `INSERT INTO steps (id, task_execution_id, capture_id, position, description, sync_status)
       VALUES (?, ?, ?, ?, ?, 'pending')`
    ).run(stepId, execution.id, captureId, startPosition + i, step.description)
  }
}
```

### Processing `complete_boundary` in the Database

The output contains the full task with ALL steps (prior boundary + new). Since in_progress tasks are never written to DB, this is the first write. It goes through `processPromptBResults()` — the existing task matching logic handles finding or creating the task record, creating the execution, and writing all steps.

### Abandoned Boundary Tasks

At session end, after Prompt B checkpoint mode runs, if `this.boundaryTask` is still set (Prompt B didn't complete it), process the partial task as-is:

```typescript
// At the end of firePromptBWithCheckpoints():
if (this.boundaryTask) {
  await this.processPromptBResults(
    [toPromptBTask(this.boundaryTask.task)],
    sessionState
  )
  this.boundaryTask = null
}
```

## Orchestration State in SessionAIService

### New Fields

```typescript
// In SessionAIService:

/** All finalized tasks across all checkpoints. Grows after each run. */
private ledgerTasks: LedgerTask[] = []

/** All finalized platform knowledge. Merged after each run. */
private ledgerPlatforms: LedgerPlatform[] = []

/** The one boundary task currently in progress (if any). */
private boundaryTask: BoundaryTask | null = null

/** Analyses accumulated since last checkpoint. */
private currentChunkAnalyses: AnalysisRecord[] = []

/** Questions answered since last checkpoint. */
private currentChunkQuestions: AnsweredQuestion[] = []

/** Which checkpoint we're on. */
private checkpointCount = 0
```

All reset in `resetState()`.

### Trigger Logic

Before each `processPromptA()`, check if consolidation is needed:

```typescript
private async processPromptA(): Promise<void> {
  const state = sessionManager.getState()
  if (!state || state.captures.length === 0) return
  if (!this.aiClient) return
  if (this.isPaused) return

  // Check consolidation trigger
  if (this.currentChunkAnalyses.length >= CONSOLIDATION_ANALYSIS_THRESHOLD) {
    await this.runConsolidation()
  }

  // ... rest of existing processPromptA ...
}
```

After each analysis is recorded, it also gets pushed to `currentChunkAnalyses`.

### Session End Branching

```typescript
private async firePromptB(sessionId: string): Promise<void> {
  // ...existing state/client checks...

  if (this.checkpointCount > 0) {
    await this.firePromptBWithCheckpoints(sessionId)
  } else {
    await this.firePromptBOriginal(sessionId)  // existing code, unchanged
  }
}
```

## Configuration

```typescript
/** Number of analyses per chunk before triggering a checkpoint. */
const CONSOLIDATION_ANALYSIS_THRESHOLD = 20
```

At 3s capture interval + 5 captures per analysis = ~15s per analysis. 20 analyses ≈ 5 minutes per chunk. A 1-hour session produces ~12 chunks. A 3-hour session produces ~36 chunks. Each Prompt C processes ~20 analyses (focused), and the final Prompt B handles a small tail.

## Edge Cases

| Scenario | Handling |
|----------|---------|
| Session < 20 analyses | No checkpoints. Original Prompt B, zero change. |
| Prompt C AI call fails | Skip it. Bump threshold by 10, try again next time. If it never succeeds, all analyses accumulate and final Prompt B gets raw analyses (original behavior). |
| Session ends right after checkpoint | Final chunk has very few analyses. Prompt B gets rich ledger + small tail. Best case. |
| Session ends with empty final chunk | Skip Prompt B if no boundary tasks. Everything already processed. |
| Multiple boundary tasks across checkpoints | Only ONE task can be in_progress at a time. Each checkpoint resolves the previous boundary and may create a new one. |
| App crash mid-session | Ledger is in-memory, lost on crash. Recovery loads all analyses from SQLite and runs original Prompt B. Same as today. |
| Prompt A context also growing large | Separate concern. Prompt A's sliding window (5 screenshots + all analyses text) still grows with session length. The existing window-size reduction handles token limits. Consolidation only affects the structured extraction (C/B), not Prompt A. |

## File Changes

| File | Changes |
|------|---------|
| `src/main/ai/prompts.ts` | Add `SYSTEM_PREAMBLE`. Prepend to existing `buildPromptBSystem()`. Remove `{QUESTION_MODE_LINE}` from `PROMPT_B_SYSTEM`. Add `CheckpointTaskOutput`, `PlatformKnowledgeUpdate`, `PromptCResponse`, `PromptBCheckpointResponse`. Add `LedgerTask`, `LedgerPlatform`, `BoundaryTask`. Add `PROMPT_C_SYSTEM`, `buildPromptCMessage()`, `parsePromptCResponse()`. Add `PROMPT_B_CHECKPOINT_SYSTEM`, `buildPromptBCheckpointMessage()`, `parsePromptBCheckpointResponse()`. |
| `src/main/ai/session-ai.ts` | Add `ledgerTasks`, `ledgerPlatforms`, `boundaryTask`, `currentChunkAnalyses`, `currentChunkQuestions`, `checkpointCount`. Add `CONSOLIDATION_ANALYSIS_THRESHOLD = 20`. Add `runConsolidation()`, `applyCheckpointDelta()`, `appendStepsToDatabase()`. Hook trigger into `processPromptA()`. Branch `firePromptB()` on `checkpointCount > 0`. Add `firePromptBWithCheckpoints()`. Handle abandoned boundary tasks at session end. Reset new state in `resetState()`. Push analyses to `currentChunkAnalyses` after each Prompt A. |
| `src/main/ai/session.ts` | No changes. |
| `docs/SYSTEM-OVERVIEW.md` | Document consolidation behavior. |

No schema changes. No new SQLite tables. No backend changes. All checkpoint state is in-memory only. The database artifacts (tasks, executions, steps, platforms) are written through the existing `processPromptBResults()` path.
