# Schema Changes for Reasoning Engine

**Status:** Proposed
**Depends On:** IMPROVEMENT-PLAN.md

---

## Overview

This document details the specific Prisma schema changes required to implement the reasoning engine improvements.

---

## Phase 1: Context Discriminators

### Capture Model Additions

```prisma
model Capture {
  // ... existing fields ...

  // NEW: Extracted context discriminators from this capture
  // Example: {"class_code": "CS101", "assignment": "HW3", "platform": "Canvas"}
  extractedContext  Json?  @map("extracted_context") @db.JsonB

  // NEW: Context extraction status
  // pending, processing, completed, failed
  contextExtractionStatus  String?  @map("context_extraction_status") @db.VarChar(20)
  contextExtractedAt       DateTime? @map("context_extracted_at") @db.Timestamptz
}
```

### Task Model Additions

```prisma
model Task {
  // ... existing fields ...

  // NEW: What context this task is scoped to
  // Example: {"class_code": "CS101"} means this task is ONLY for CS101
  // Null means task applies universally (no context restriction)
  contextScope      Json?  @map("context_scope") @db.JsonB

  // NEW: What discriminators uniquely identify this task vs similar ones
  // Example: ["class_code"] means class_code differentiates this from similar tasks
  discriminators    Json?  @db.JsonB

  // NEW: Confidence that context scope is correct (0-1)
  contextConfidence Float? @map("context_confidence")
}
```

### New Index

```prisma
@@index([userId, contextScope], name: "tasks_user_context")
```

---

## Phase 2: Context Values Registry

Track known context values for better matching and autocomplete.

```prisma
// Registry of known context values for a user
model ContextValue {
  id            String   @id @default(uuid()) @db.Uuid
  userId        String   @map("user_id") @db.Uuid

  // What type of context? e.g., "class_code", "project_name", "client_name"
  contextType   String   @map("context_type") @db.VarChar(100)

  // The actual value
  value         String   @db.VarChar(500)

  // Display name (may differ from raw value)
  displayName   String?  @map("display_name") @db.VarChar(255)

  // Where is this context typically seen?
  appBundleIds  Json?    @map("app_bundle_ids") @db.JsonB   // Array of bundle IDs
  urlPatterns   Json?    @map("url_patterns") @db.JsonB     // Array of URL patterns

  // Detection info
  extractionHint String? @map("extraction_hint") @db.Text   // Where to look for this
  confidence     Float?

  // Usage stats
  occurrenceCount  Int      @default(1) @map("occurrence_count")
  firstSeenAt      DateTime @default(now()) @map("first_seen_at") @db.Timestamptz
  lastSeenAt       DateTime @default(now()) @map("last_seen_at") @db.Timestamptz

  // Relations
  user           User     @relation(fields: [userId], references: [id], onDelete: Cascade)

  // Unique constraint: one value per type per user
  @@unique([userId, contextType, value], name: "context_values_unique")
  @@index([userId, contextType], name: "context_values_user_type")
  @@map("context_values")
}
```

---

## Phase 3: Reusable Subtasks

```prisma
// Subtasks that can be shared across multiple parent tasks
model ReusableSubtask {
  id             String   @id @default(uuid()) @db.Uuid
  userId         String   @map("user_id") @db.Uuid

  // Identity
  name           String   @db.VarChar(255)
  description    String?  @db.Text

  // The generalized steps (abstracted from specific instances)
  // Structure matches SequenceStep but with optional variable placeholders
  // Example: [{action: {type: "click", target: "{COURSE_NAME} in sidebar"}}]
  abstractSteps  Json     @map("abstract_steps") @db.JsonB

  // Variables that can be substituted per-use
  // Example: ["COURSE_NAME", "ASSIGNMENT_TYPE"]
  variables      Json?    @db.JsonB

  // What contexts this subtask works in
  applicableApps    Json?  @map("applicable_apps") @db.JsonB   // Array of bundle IDs
  applicableUrls    Json?  @map("applicable_urls") @db.JsonB   // Array of URL patterns
  applicableContextTypes Json? @map("applicable_context_types") @db.JsonB

  // Quality metrics
  usageCount     Int      @default(0) @map("usage_count")
  lastUsedAt     DateTime? @map("last_used_at") @db.Timestamptz
  confidence     Float?

  // Status
  status         String   @default("active") @db.VarChar(20)  // active, deprecated, merged

  // Timestamps
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz
  updatedAt      DateTime @updatedAt @map("updated_at") @db.Timestamptz

  // Relations
  user           User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  taskUsages     TaskSubtaskUsage[]

  @@index([userId], name: "reusable_subtasks_user")
  @@index([userId, status], name: "reusable_subtasks_user_status")
  @@map("reusable_subtasks")
}

// Junction table: which tasks use which reusable subtasks
model TaskSubtaskUsage {
  id               String   @id @default(uuid()) @db.Uuid
  taskId           String   @map("task_id") @db.Uuid
  subtaskId        String   @map("subtask_id") @db.Uuid
  sequenceId       String?  @map("sequence_id") @db.Uuid

  // Where in the sequence does this subtask appear?
  positionStart    Int      @map("position_start")
  positionEnd      Int      @map("position_end")

  // Variable values for this specific usage
  // Example: {"COURSE_NAME": "CS101", "ASSIGNMENT_TYPE": "homework"}
  variableValues   Json?    @map("variable_values") @db.JsonB

  // Quality
  matchConfidence  Float?   @map("match_confidence")

  // Timestamps
  createdAt        DateTime @default(now()) @map("created_at") @db.Timestamptz

  // Relations
  task             Task     @relation(fields: [taskId], references: [id], onDelete: Cascade)
  subtask          ReusableSubtask @relation(fields: [subtaskId], references: [id], onDelete: Cascade)
  sequence         Sequence? @relation(fields: [sequenceId], references: [id], onDelete: SetNull)

  @@unique([taskId, subtaskId, positionStart], name: "task_subtask_usage_unique")
  @@index([subtaskId], name: "task_subtask_usage_subtask")
  @@map("task_subtask_usage")
}
```

---

## Phase 4: User Corrections

Track user corrections to improve AI over time.

```prisma
// Track user corrections to Nimbus interpretations
model Correction {
  id             String   @id @default(uuid()) @db.Uuid
  userId         String   @map("user_id") @db.Uuid

  // What was corrected?
  entityType     String   @map("entity_type") @db.VarChar(50)  // task, sequence_step, context_scope
  entityId       String   @map("entity_id") @db.Uuid

  // What was wrong?
  field          String   @db.VarChar(100)  // e.g., "contextScope", "name", "action.target"
  originalValue  Json?    @map("original_value") @db.JsonB
  correctedValue Json?    @map("corrected_value") @db.JsonB

  // User feedback
  reason         String?  @db.Text  // Why was this wrong?

  // Timestamps
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz

  // Relations
  user           User     @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, entityType], name: "corrections_user_type")
  @@index([entityType, entityId], name: "corrections_entity")
  @@map("corrections")
}
```

---

## Migration Strategy

### Step 1: Add nullable columns
All new columns are nullable to avoid breaking existing data.

### Step 2: Backfill context extraction
Run context extraction on existing captures (can be done in background).

### Step 3: Recalculate task scopes
After context extraction, recalculate task context scopes.

### Step 4: Enable new features
Once data is populated, enable new MCP API features.

---

## Updated Model Relations

Add these relations to existing models:

```prisma
model User {
  // ... existing relations ...
  contextValues     ContextValue[]
  reusableSubtasks  ReusableSubtask[]
  corrections       Correction[]
}

model Task {
  // ... existing relations ...
  subtaskUsages     TaskSubtaskUsage[]
}

model Sequence {
  // ... existing relations ...
  subtaskUsages     TaskSubtaskUsage[]
}
```

---

## Full Schema Diff

```diff
model Capture {
  // ... existing fields ...
+  extractedContext          Json?     @map("extracted_context") @db.JsonB
+  contextExtractionStatus   String?   @map("context_extraction_status") @db.VarChar(20)
+  contextExtractedAt        DateTime? @map("context_extracted_at") @db.Timestamptz
}

model Task {
  // ... existing fields ...
+  contextScope      Json?   @map("context_scope") @db.JsonB
+  discriminators    Json?   @db.JsonB
+  contextConfidence Float?  @map("context_confidence")
+  subtaskUsages     TaskSubtaskUsage[]
+
+  @@index([userId, contextScope], name: "tasks_user_context")
}

model Sequence {
  // ... existing fields ...
+  subtaskUsages     TaskSubtaskUsage[]
}

model User {
  // ... existing fields ...
+  contextValues     ContextValue[]
+  reusableSubtasks  ReusableSubtask[]
+  corrections       Correction[]
}

+ model ContextValue { ... }
+ model ReusableSubtask { ... }
+ model TaskSubtaskUsage { ... }
+ model Correction { ... }
```
