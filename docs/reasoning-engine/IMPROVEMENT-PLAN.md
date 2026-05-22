# Reasoning Engine Improvement Plan

**Date:** February 2026
**Status:** Proposal
**Goal:** Enable AI agents to reliably execute user workflows by capturing the nuanced context that makes each task unique.

---

## Executive Summary

The current Nimbus system captures WHAT users do but lacks the depth to understand the contextual nuances that differentiate similar tasks. For example, "Submit homework on Canvas" is treated as one task, when in reality "Submit CS101 homework" and "Submit MATH200 homework" may require completely different steps.

This plan introduces **Context Discriminators**, **Context-Aware MCP APIs**, and **Cross-Task Intelligence** to solve this problem—all while requiring zero user effort for capture and full visibility for verification.

---

## Core Insight

> "Different classes require things to be submitted in different ways. That's the whole point of this system—capturing the nuances of what the user is doing. You can see the class code at the top and the agent should understand that these steps are for THIS class, not for Canvas as a whole."

The system must understand that observable context (like "CS101" in the page header) is what scopes a task. The same app, the same general action, but different contexts = different workflows.

---

## Current Gaps

### 1. No Context Discrimination
- Current: Tasks are grouped by app + general intent ("Submit on Canvas")
- Problem: Doesn't distinguish CS101 vs MATH200 vs ENG101
- Impact: Agent gets generic steps that may not work for specific context

### 2. MCP Search is Context-Blind
- Current: `nimbus_search_workflows` matches by query text only
- Problem: Agent can't say "I'm on the CS101 page, what do I do?"
- Impact: Returns generic matches, not context-specific ones

### 3. No Reusable Subtask Recognition
- Current: Each task is isolated
- Problem: "Navigate to Canvas" is re-detected for every task
- Impact: Missed opportunity for cross-task intelligence

### 4. No Verification UI
- Current: Users can see tasks but can't verify interpretations
- Problem: Incorrect AI interpretations can corrupt agent behavior
- Impact: Users have no way to catch errors before agents use bad data

---

## Proposed Improvements

### Priority 1: Context Discriminators (Data Foundation)

#### What Are Context Discriminators?

Observable elements in screenshots that differentiate one workflow execution from another:
- **Course codes**: CS101, MATH200, ENG101
- **Project names**: "Q4 Marketing Campaign", "Website Redesign"
- **Client names**: "Acme Corp", "Beta Inc"
- **Account identifiers**: Different Slack workspaces, GitHub orgs
- **Environment indicators**: Production vs Staging vs Development

#### Schema Changes

```prisma
// Add to Capture model
model Capture {
  // ... existing fields ...

  // NEW: Extracted context discriminators from this capture
  // e.g., {"class_code": "CS101", "assignment": "HW3", "platform": "Canvas"}
  extractedContext  Json?  @map("extracted_context") @db.JsonB
}

// Add to Task model
model Task {
  // ... existing fields ...

  // NEW: What context this task is scoped to
  // e.g., {"class_code": "CS101"} means this task is ONLY for CS101
  contextScope      Json?  @map("context_scope") @db.JsonB

  // NEW: What discriminators uniquely identify this task vs similar ones
  // e.g., ["class_code"] means class_code is what differentiates this task
  discriminators    Json?  @db.JsonB
}
```

#### Processing Pipeline

```
Capture
  → OCR Text Extraction
  → Context Extraction (AI identifies discriminators)
  → Pattern Matching (match to known discriminator types)
  → Task Scoping (group captures by context + intent)
```

#### Context Extraction Worker

Uses Grok to analyze OCR text and identify potential discriminators:

```typescript
interface ExtractedContext {
  // Detected context values
  values: {
    [key: string]: {
      value: string;
      confidence: number;
      source: 'ocr' | 'url' | 'title' | 'inferred';
      location?: string; // Where on screen it was found
    };
  };

  // Suggested discriminator type
  suggestedType?: 'class' | 'project' | 'client' | 'account' | 'custom';
}
```

---

### Priority 2: Context-Aware MCP API

#### Enhanced `nimbus_search_workflows`

**Request:**
```json
{
  "query": "submit homework",
  "current_context": {
    "visible_text_sample": "CS101 - Introduction to Computer Science\nAssignment 3: Data Structures",
    "app": "com.google.Chrome",
    "url": "https://canvas.university.edu/courses/12345/assignments"
  },
  "limit": 5
}
```

**Response:**
```json
{
  "workflows": [
    {
      "task_id": "uuid-1",
      "name": "Submit Homework",
      "context_match": {
        "scope": {"class_code": "CS101"},
        "confidence": 0.95,
        "why_matched": "Screen shows 'CS101' which matches this task's context scope"
      },
      "relevance_score": 0.95,
      "step_count": 6,
      "last_performed": "2026-02-03T14:30:00Z",
      "apps_involved": ["Chrome"],
      "preview_url": "https://..."
    }
  ],
  "context_detected": {
    "class_code": {"value": "CS101", "confidence": 0.98},
    "assignment": {"value": "Assignment 3", "confidence": 0.85},
    "platform": {"value": "Canvas", "confidence": 1.0}
  },
  "total_matches": 3
}
```

#### New Tool: `nimbus_identify_context`

**Purpose:** Agent sends current screen state, Nimbus identifies context and suggests relevant tasks.

**Request:**
```json
{
  "screenshot_description": "Canvas page with course header and assignment list",
  "visible_text": ["CS101", "Assignment 3", "Due: Feb 10", "Submit Assignment"],
  "app": "com.google.Chrome",
  "url": "canvas.university.edu/courses/12345/assignments/789"
}
```

**Response:**
```json
{
  "detected_context": {
    "class_code": {"value": "CS101", "confidence": 0.98},
    "assignment_name": {"value": "Assignment 3", "confidence": 0.85},
    "platform": {"value": "Canvas", "confidence": 1.0},
    "page_type": {"value": "assignment_detail", "confidence": 0.9}
  },
  "relevant_tasks": [
    {
      "task_id": "uuid-1",
      "name": "Submit CS101 Homework",
      "match_score": 0.95,
      "next_likely_action": "Click 'Submit Assignment' button"
    }
  ],
  "user_patterns": {
    "for_cs101": "User typically uploads PDF, adds comment about late submission if past due",
    "typical_timing": "Usually submits 1-2 days before due date"
  }
}
```

#### Enhanced `nimbus_get_workflow_steps`

Add adaptation intelligence to steps:

```json
{
  "task": {
    "id": "uuid-1",
    "name": "Submit CS101 Homework",
    "intent": "Submit completed assignment to Canvas LMS for CS101",
    "context_scope": {"class_code": "CS101"}
  },
  "steps": [
    {
      "position": 1,
      "action": {
        "type": "click",
        "target": "Assignments link in sidebar"
      },
      "intent": "Navigate to assignments list",
      "screenshot_url": "https://...",
      "adaptation_hints": {
        "if_not_found": [
          "Sidebar may be collapsed - click hamburger menu first",
          "On mobile, scroll down to find Assignments in stacked layout"
        ],
        "alternative_paths": [
          "Use Cmd+K to open command palette, type 'Assignments'",
          "Click course title, then Assignments tab"
        ],
        "visual_anchors": [
          "Blue sidebar on left",
          "Assignment icon (clipboard with checkmark)"
        ],
        "wait_for": "Page title should contain 'Assignments'"
      },
      "context_specific_notes": {
        "for_cs101": "CS101 assignments are always under 'Homework' category"
      }
    }
  ],
  "reusable_subtasks": [
    {
      "subtask_id": "uuid-sub-1",
      "name": "Navigate to Canvas Course Page",
      "step_range": [1, 2],
      "also_used_by": ["Check Grades", "Download Syllabus", "Post Discussion"]
    }
  ]
}
```

---

### Priority 3: Cross-Task Intelligence (Reusable Subtasks)

#### Schema Additions

```prisma
// Subtasks that can be shared across multiple parent tasks
model ReusableSubtask {
  id             String   @id @default(uuid()) @db.Uuid
  userId         String   @map("user_id") @db.Uuid

  // Identity
  name           String   @db.VarChar(255)
  description    String?  @db.Text

  // The generalized steps (abstracted from specific instances)
  // May contain variables like {COURSE_NAME} that get filled per-use
  abstractSteps  Json     @map("abstract_steps") @db.JsonB

  // Variables in this pattern
  // e.g., ["COURSE_NAME", "ASSIGNMENT_TYPE"]
  variables      Json?    @db.JsonB

  // What contexts this subtask works in
  applicableApps    Json?  @map("applicable_apps") @db.JsonB
  applicableUrls    Json?  @map("applicable_urls") @db.JsonB

  // Usage metrics
  usageCount     Int      @default(0) @map("usage_count")
  lastUsedAt     DateTime? @map("last_used_at") @db.Timestamptz

  // Confidence that this is a valid reusable pattern
  confidence     Float?

  // Relations
  user           User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  taskUsages     TaskSubtaskUsage[]

  @@index([userId], name: "reusable_subtasks_user")
  @@map("reusable_subtasks")
}

// Link table: which tasks use which reusable subtasks
model TaskSubtaskUsage {
  id               String   @id @default(uuid()) @db.Uuid
  taskId           String   @map("task_id") @db.Uuid
  subtaskId        String   @map("subtask_id") @db.Uuid

  // Where in the task's sequence does this subtask appear?
  positionStart    Int      @map("position_start")
  positionEnd      Int      @map("position_end")

  // Variable values for this specific usage
  // e.g., {"COURSE_NAME": "CS101"}
  variableValues   Json?    @map("variable_values") @db.JsonB

  // Relations
  task             Task     @relation(fields: [taskId], references: [id], onDelete: Cascade)
  subtask          ReusableSubtask @relation(fields: [subtaskId], references: [id], onDelete: Cascade)

  @@unique([taskId, subtaskId, positionStart])
  @@map("task_subtask_usage")
}
```

#### Pattern Detection Worker

Analyzes completed sequences to identify reusable patterns:

```typescript
interface PatternCandidate {
  // Steps that form the pattern
  steps: SequenceStep[];

  // Tasks where this pattern appears
  occurrences: {
    taskId: string;
    sequenceId: string;
    positionRange: [number, number];
  }[];

  // Similarity score across occurrences
  similarity: number;

  // Suggested abstraction
  abstractPattern: {
    name: string;
    description: string;
    variables: string[];
  };
}
```

---

### Priority 4: Verification UI (Tasks View Enhancement)

**Core Principle:** Zero effort to capture, full visibility to verify.

#### Task Detail Panel

Shows Nimbus's interpretation with full transparency:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ Task: Submit Homework                                                        │
│ ─────────────────────────────────────────────────────────────────────────── │
│                                                                              │
│ 📍 Context Scope                                                             │
│ ┌─────────────────────────────────────────────────────────────────────────┐ │
│ │ This task applies to: CS101                                              │ │
│ │ Detected from: Course header in 5 screenshots                           │ │
│ │ Confidence: 95%                                                          │ │
│ │                                                                          │ │
│ │ [Change Scope] [This is Wrong]                                          │ │
│ └─────────────────────────────────────────────────────────────────────────┘ │
│                                                                              │
│ 📋 Steps (6 total)                                                           │
│ ┌─────────────────────────────────────────────────────────────────────────┐ │
│ │ 1. Navigate to Canvas          [Screenshot] [Edit] [Delete]             │ │
│ │    └─ Part of: "Navigate to Course" (shared with 4 other tasks)         │ │
│ │                                                                          │ │
│ │ 2. Click Assignments           [Screenshot] [Edit] [Delete]             │ │
│ │    └─ Part of: "Navigate to Course" (shared with 4 other tasks)         │ │
│ │                                                                          │ │
│ │ 3. Select Assignment 3         [Screenshot] [Edit] [Delete]             │ │
│ │    └─ Intent: Find the specific assignment to submit                     │ │
│ │                                                                          │ │
│ │ 4. Click Submit Assignment     [Screenshot] [Edit] [Delete]             │ │
│ │ 5. Upload File                 [Screenshot] [Edit] [Delete]             │ │
│ │ 6. Confirm Submission          [Screenshot] [Edit] [Delete]             │ │
│ └─────────────────────────────────────────────────────────────────────────┘ │
│                                                                              │
│ ⚠️ Potential Issues                                                          │
│ ┌─────────────────────────────────────────────────────────────────────────┐ │
│ │ • Step 3 may vary by assignment - consider making this more general     │ │
│ │ • No error recovery captured - what if upload fails?                     │ │
│ └─────────────────────────────────────────────────────────────────────────┘ │
│                                                                              │
│ [Delete Task] [Merge with Another] [Split into Multiple] [Export]           │
└─────────────────────────────────────────────────────────────────────────────┘
```

#### Correction Flows

1. **"This is Wrong"** → Opens modal to correct context scope
2. **"Split into Multiple"** → Select steps to create separate task
3. **"Merge with Another"** → Search for task to combine with
4. **Step Edit** → Modify action, intent, or adaptation hints

#### Visual Diff for Similar Tasks

Compare related tasks side-by-side to understand differences:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ Compare: Submit Homework (CS101) vs Submit Homework (MATH200)               │
│ ─────────────────────────────────────────────────────────────────────────── │
│                                                                              │
│   CS101                           │    MATH200                              │
│ ────────────────────────────────────────────────────────────────────────── │
│ 1. Navigate to Canvas       ═══════  1. Navigate to Canvas                 │
│ 2. Click Assignments        ═══════  2. Click Assignments                  │
│ 3. Select from list         ≠≠≠≠≠≠  3. Use search bar                      │
│ 4. Click Submit             ═══════  4. Click Submit                       │
│ 5. Upload PDF               ≠≠≠≠≠≠  5. Paste text directly                 │
│ 6. Confirm                  ═══════  6. Confirm                             │
│                                                                              │
│ Legend: ═══ Same step  ≠≠≠ Different step                                   │
│                                                                              │
│ Key Differences:                                                             │
│ • CS101 uses file upload, MATH200 uses inline text                          │
│ • CS101 browses list, MATH200 searches by name                              │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## Implementation Phases

### Phase 1: Context Extraction (Weeks 1-2)

**Goal:** Start capturing context discriminators from new recordings.

- [ ] Add `extractedContext` column to Capture model
- [ ] Create context extraction worker (Lambda)
- [ ] Integrate Grok prompt for discriminator detection
- [ ] Store extracted context with each capture
- [ ] Add basic logging/monitoring

**Deliverable:** New captures have context discriminators extracted.

### Phase 2: Task Context Scoping (Weeks 3-4)

**Goal:** Tasks understand their context scope.

- [ ] Add `contextScope` and `discriminators` to Task model
- [ ] Modify task detection logic to use context for grouping
- [ ] Build task scoping service
- [ ] Backfill existing tasks with context (if possible)

**Deliverable:** Tasks are scoped to specific contexts (e.g., "Submit Homework - CS101").

### Phase 3: MCP API Enhancement (Weeks 5-6)

**Goal:** Agents can search with context awareness.

- [ ] Enhance `nimbus_search_workflows` to accept current_context
- [ ] Implement context matching logic
- [ ] Add `nimbus_identify_context` tool
- [ ] Update MCP types and documentation
- [ ] Add context info to `nimbus_get_workflow_steps` response

**Deliverable:** MCP API returns context-aware results.

### Phase 4: Verification UI (Weeks 7-8)

**Goal:** Users can verify and correct Nimbus's interpretations.

- [ ] Redesign Tasks view to show context scope
- [ ] Add task detail panel with interpretation transparency
- [ ] Implement correction flows (change scope, split, merge)
- [ ] Add step editing capability
- [ ] Build visual diff for comparing similar tasks

**Deliverable:** Users can review and correct task interpretations.

### Phase 5: Cross-Task Intelligence (Weeks 9-10)

**Goal:** System recognizes reusable subtasks.

- [ ] Add ReusableSubtask and TaskSubtaskUsage models
- [ ] Build pattern detection worker
- [ ] Surface shared subtasks in task detail view
- [ ] Add subtask info to MCP responses
- [ ] Enable subtask reuse suggestions

**Deliverable:** Shared patterns are detected and surfaced.

---

## Success Metrics

| Metric | Current | Target |
|--------|---------|--------|
| Context detection accuracy | N/A | >90% |
| Task scope correctness | Unknown | >85% verified correct |
| Agent task success rate | Unknown | >80% |
| User corrections needed | N/A | <5% of tasks need correction |
| Cross-task pattern reuse | 0% | >30% of steps are shared |

---

## Open Questions

1. **How to handle conflicting contexts?** (e.g., user does same task for CS101 in two different ways)
2. **When to ask for user confirmation?** (high-impact corrections vs. silent learning)
3. **How to handle UI changes?** (Canvas redesign breaks all stored steps)
4. **Privacy implications of context storage?** (course codes may reveal personal info)

---

## Related Documents

- [MCP-DATA-ACCESS.md](../MCP-DATA-ACCESS.md) - Current MCP API documentation
- [Product_spec.md](../Product_spec.md) - Product specification
- [SYSTEM-OVERVIEW.md](../SYSTEM-OVERVIEW.md) - System architecture overview
