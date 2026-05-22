# MCP API Enhancements

**Status:** Proposed
**Depends On:** IMPROVEMENT-PLAN.md, SCHEMA-CHANGES.md

---

## Overview

This document specifies the enhanced MCP API endpoints that enable context-aware workflow retrieval.

---

## Enhanced Tools

### 1. `nimbus_search_workflows` (Enhanced)

Search for workflows with context awareness.

#### Request Schema

```typescript
interface SearchWorkflowsInput {
  // Natural language query (required)
  query: string;

  // NEW: Current screen context for better matching
  current_context?: {
    // Sample of visible text (first ~500 chars)
    visible_text_sample?: string;

    // Current app bundle ID
    app?: string;

    // Current URL (if browser)
    url?: string;

    // Window title
    window_title?: string;
  };

  // Existing filters
  limit?: number;           // 1-50, default 5
  app_filter?: string;      // Filter by app
  time_range?: {
    start: string;          // ISO 8601
    end: string;
  };

  // NEW: Context filters
  context_filter?: {
    // Filter by specific context type/value
    // e.g., {"class_code": "CS101"}
    [key: string]: string;
  };

  // NEW: Include context analysis in response
  include_context_detection?: boolean;  // default true
}
```

#### Response Schema

```typescript
interface SearchWorkflowsOutput {
  workflows: WorkflowResult[];
  total_matches: number;

  // NEW: Detected context from current_context input
  context_detected?: {
    [key: string]: {
      value: string;
      confidence: number;
      source: 'visible_text' | 'url' | 'window_title' | 'inferred';
    };
  };
}

interface WorkflowResult {
  task_id: string;
  name: string;
  description: string | null;
  relevance_score: number;
  step_count: number;
  last_performed: string | null;
  apps_involved: string[];
  preview_url: string | null;

  // NEW: Context matching info
  context_match?: {
    // What context this task is scoped to
    scope: Record<string, string> | null;

    // How well current context matches this task
    confidence: number;

    // Explanation of why this matched
    why_matched: string;

    // Is this an exact context match or general match?
    match_type: 'exact' | 'partial' | 'general';
  };

  // NEW: Alternative workflows for different contexts
  alternatives?: {
    task_id: string;
    name: string;
    context_scope: Record<string, string>;
    relevance_score: number;
  }[];
}
```

#### Example Request

```json
{
  "query": "submit homework",
  "current_context": {
    "visible_text_sample": "CS101 - Introduction to Computer Science\nAssignment 3: Data Structures\nDue: February 10, 2026",
    "app": "com.google.Chrome",
    "url": "https://canvas.university.edu/courses/12345/assignments/789"
  },
  "limit": 5,
  "include_context_detection": true
}
```

#### Example Response

```json
{
  "workflows": [
    {
      "task_id": "a1b2c3d4-...",
      "name": "Submit Homework",
      "description": "Submit assignment on Canvas LMS",
      "relevance_score": 0.95,
      "step_count": 6,
      "last_performed": "2026-02-03T14:30:00Z",
      "apps_involved": ["com.google.Chrome"],
      "preview_url": "https://cdn.nimbusai.cloud/screenshots/...",
      "context_match": {
        "scope": {"class_code": "CS101"},
        "confidence": 0.95,
        "why_matched": "Screen shows 'CS101' which matches this task's context scope",
        "match_type": "exact"
      },
      "alternatives": [
        {
          "task_id": "e5f6g7h8-...",
          "name": "Submit Homework",
          "context_scope": {"class_code": "MATH200"},
          "relevance_score": 0.70
        }
      ]
    }
  ],
  "total_matches": 3,
  "context_detected": {
    "class_code": {
      "value": "CS101",
      "confidence": 0.98,
      "source": "visible_text"
    },
    "assignment": {
      "value": "Assignment 3",
      "confidence": 0.85,
      "source": "visible_text"
    },
    "platform": {
      "value": "Canvas",
      "confidence": 1.0,
      "source": "url"
    }
  }
}
```

---

### 2. `nimbus_get_workflow_steps` (Enhanced)

Get detailed workflow steps with adaptation hints.

#### Request Schema

```typescript
interface GetWorkflowStepsInput {
  task_id: string;
  include_screenshots?: boolean;   // default true
  include_reasoning?: boolean;     // default true

  // NEW: Include adaptation hints
  include_adaptation_hints?: boolean;  // default true

  // NEW: Include reusable subtask info
  include_subtasks?: boolean;  // default true

  // NEW: Current context for context-specific notes
  current_context?: {
    visible_text_sample?: string;
    app?: string;
    url?: string;
  };
}
```

#### Response Schema

```typescript
interface GetWorkflowStepsOutput {
  task: {
    id: string;
    name: string;
    intent: string | null;

    // NEW: Context scope
    context_scope: Record<string, string> | null;
  };

  steps: WorkflowStep[];

  // Existing subtask info (renamed for clarity)
  subtasks: WorkflowSubtask[];

  // NEW: Reusable subtask references
  reusable_subtasks?: ReusableSubtaskRef[];
}

interface WorkflowStep {
  position: number;
  screenshot_url?: string;
  action: WorkflowAction;
  intent?: string;
  reasoning?: string;
  expected_screen?: string;

  ui_hints: {
    look_for: string[];
    avoid: string[];
    alternative_paths?: string[];
  };

  // NEW: Enhanced adaptation hints
  adaptation_hints?: {
    // What to do if target not found
    if_not_found?: string[];

    // Alternative ways to achieve same result
    alternative_paths?: string[];

    // Visual elements to look for
    visual_anchors?: string[];

    // What to wait for after action
    wait_for?: string;

    // Conditions where this step might differ
    conditional_notes?: {
      condition: string;
      note: string;
    }[];
  };

  // NEW: Context-specific notes
  context_notes?: {
    [contextKey: string]: string;
  };
}

interface ReusableSubtaskRef {
  subtask_id: string;
  name: string;
  description?: string;
  step_range: [number, number];  // Start and end positions

  // Other tasks that use this subtask
  also_used_by: {
    task_id: string;
    task_name: string;
  }[];

  // Variables filled in for this usage
  variable_values?: Record<string, string>;
}
```

#### Example Response

```json
{
  "task": {
    "id": "a1b2c3d4-...",
    "name": "Submit Homework",
    "intent": "Submit completed assignment to Canvas LMS",
    "context_scope": {"class_code": "CS101"}
  },
  "steps": [
    {
      "position": 1,
      "screenshot_url": "https://cdn.nimbusai.cloud/screenshots/...",
      "action": {
        "type": "navigate",
        "target": "Canvas website",
        "value": "https://canvas.university.edu"
      },
      "intent": "Open Canvas to access course",
      "expected_screen": "Canvas dashboard or login page",
      "ui_hints": {
        "look_for": ["Canvas logo", "Dashboard", "Courses list"],
        "avoid": [],
        "alternative_paths": ["Use bookmark", "Search 'canvas' in browser"]
      },
      "adaptation_hints": {
        "if_not_found": [
          "Check if already on Canvas - may not need to navigate",
          "Try canvas.edu if .university.edu doesn't work"
        ],
        "wait_for": "Page title contains 'Canvas' or 'Dashboard'"
      }
    },
    {
      "position": 2,
      "screenshot_url": "https://cdn.nimbusai.cloud/screenshots/...",
      "action": {
        "type": "click",
        "target": "CS101 course tile"
      },
      "intent": "Navigate to the specific course",
      "reasoning": "User clicked CS101 tile because that's the course with homework due",
      "expected_screen": "CS101 course page with navigation menu",
      "ui_hints": {
        "look_for": ["CS101", "Introduction to Computer Science", "Course card"],
        "avoid": ["Other course tiles"],
        "alternative_paths": ["Use sidebar if courses aren't on dashboard"]
      },
      "adaptation_hints": {
        "if_not_found": [
          "Course may be on second page - scroll or paginate",
          "Use 'All Courses' link if not favorited",
          "Search for 'CS101' using Canvas search"
        ],
        "visual_anchors": ["Blue course card", "Star icon if favorited"],
        "conditional_notes": [
          {
            "condition": "If course cards are in list view instead of grid",
            "note": "Look for CS101 row instead of tile"
          }
        ]
      },
      "context_notes": {
        "CS101": "Course is usually first in favorites list",
        "MATH200": "Course is in 'All Courses', not favorites"
      }
    }
  ],
  "subtasks": [
    {
      "id": "sub-1",
      "name": "Navigate to Assignment",
      "steps_range": [1, 3]
    }
  ],
  "reusable_subtasks": [
    {
      "subtask_id": "reuse-1",
      "name": "Navigate to Canvas Course",
      "description": "Open Canvas and navigate to a specific course page",
      "step_range": [1, 2],
      "also_used_by": [
        {"task_id": "xyz...", "task_name": "Check Grades"},
        {"task_id": "abc...", "task_name": "Download Syllabus"},
        {"task_id": "def...", "task_name": "Post Discussion"}
      ],
      "variable_values": {
        "COURSE_NAME": "CS101"
      }
    }
  ]
}
```

---

### 3. `nimbus_identify_context` (NEW)

Identify context from current screen state.

#### Purpose

Agent sends what it currently sees, Nimbus identifies:
1. What context values are present (class code, project, etc.)
2. What tasks are relevant for this context
3. User patterns for this context

#### Request Schema

```typescript
interface IdentifyContextInput {
  // What the agent sees (at least one required)
  screenshot_description?: string;  // AI description of screenshot
  visible_text?: string[];          // Extracted text elements
  window_title?: string;
  app?: string;                     // Bundle ID
  url?: string;

  // What the agent is trying to do (optional, improves relevance)
  intent_hint?: string;
}
```

#### Response Schema

```typescript
interface IdentifyContextOutput {
  // Detected context values
  detected_context: {
    [key: string]: {
      value: string;
      confidence: number;
      source: 'visible_text' | 'url' | 'window_title' | 'screenshot' | 'inferred';
      location_hint?: string;  // Where on screen it was found
    };
  };

  // Tasks relevant to this context
  relevant_tasks: {
    task_id: string;
    name: string;
    match_score: number;
    context_match: 'exact' | 'partial' | 'general';
    suggested_next_action?: string;
  }[];

  // User patterns for this context
  user_patterns?: {
    summary: string;
    common_actions?: string[];
    timing_patterns?: string;
    preferences?: string[];
  };

  // Suggested questions if context is ambiguous
  clarification_needed?: {
    question: string;
    options: string[];
  };
}
```

#### Example Request

```json
{
  "visible_text": [
    "CS101 - Introduction to Computer Science",
    "Assignment 3: Data Structures",
    "Due: February 10, 2026",
    "Submit Assignment",
    "Upload File"
  ],
  "app": "com.google.Chrome",
  "url": "https://canvas.university.edu/courses/12345/assignments/789",
  "intent_hint": "I want to submit homework"
}
```

#### Example Response

```json
{
  "detected_context": {
    "platform": {
      "value": "Canvas",
      "confidence": 1.0,
      "source": "url"
    },
    "class_code": {
      "value": "CS101",
      "confidence": 0.98,
      "source": "visible_text",
      "location_hint": "Page header"
    },
    "assignment_name": {
      "value": "Assignment 3: Data Structures",
      "confidence": 0.92,
      "source": "visible_text"
    },
    "page_type": {
      "value": "assignment_submission",
      "confidence": 0.95,
      "source": "inferred"
    }
  },
  "relevant_tasks": [
    {
      "task_id": "a1b2c3d4-...",
      "name": "Submit Homework",
      "match_score": 0.95,
      "context_match": "exact",
      "suggested_next_action": "Click 'Submit Assignment' button"
    }
  ],
  "user_patterns": {
    "summary": "For CS101 assignments, user typically uploads a PDF file and adds a comment about the submission.",
    "common_actions": [
      "Upload PDF file",
      "Add submission comment",
      "Verify file uploaded correctly"
    ],
    "timing_patterns": "Usually submits 1-2 days before due date",
    "preferences": [
      "Prefers to preview submission before confirming",
      "Always names files with format 'CS101_HW{number}_{lastname}.pdf'"
    ]
  }
}
```

---

### 4. `nimbus_get_context` (Enhanced)

Enhanced to include context-specific patterns.

#### Enhanced Response

```typescript
interface GetContextOutput {
  relevant_captures: ContextCapture[];
  summary: string;

  // NEW: Context-specific patterns
  context_patterns?: {
    detected_context: Record<string, string>;

    // Patterns specific to this context
    for_this_context: {
      common_actions: string[];
      typical_sequence: string[];
      things_to_avoid: string[];
    };

    // How this differs from similar contexts
    differs_from?: {
      context: Record<string, string>;
      differences: string[];
    }[];
  };
}
```

---

## Error Handling

### New Error Codes

```typescript
enum MCPErrorCode {
  // Existing
  INVALID_INPUT = 'INVALID_INPUT',
  NOT_FOUND = 'NOT_FOUND',
  RATE_LIMITED = 'RATE_LIMITED',
  UNAUTHORIZED = 'UNAUTHORIZED',

  // NEW
  CONTEXT_AMBIGUOUS = 'CONTEXT_AMBIGUOUS',      // Multiple contexts detected
  NO_CONTEXT_MATCH = 'NO_CONTEXT_MATCH',        // No tasks match detected context
  CONTEXT_EXTRACTION_FAILED = 'CONTEXT_EXTRACTION_FAILED',
}
```

### Ambiguous Context Response

When multiple contexts are possible:

```json
{
  "error": {
    "code": "CONTEXT_AMBIGUOUS",
    "message": "Multiple contexts detected. Please clarify.",
    "details": {
      "possible_contexts": [
        {"class_code": "CS101", "confidence": 0.6},
        {"class_code": "CS102", "confidence": 0.5}
      ],
      "clarification_question": "Which course is this assignment for?",
      "suggested_actions": [
        "Look for course code in page header",
        "Check URL for course identifier"
      ]
    }
  }
}
```

---

## Rate Limits

No changes to existing rate limits. New endpoints share the same limits:

| Time Window | Request Limit |
|-------------|---------------|
| Per minute | 100 requests |
| Per hour | 1,000 requests |
| Per day | 10,000 requests |

---

## Migration Notes

### Backward Compatibility

- All new fields are optional
- Existing integrations continue to work unchanged
- New features are opt-in via request parameters

### Recommended Migration Path

1. **Phase 1**: Add `current_context` to `search_workflows` calls
2. **Phase 2**: Use `identify_context` for screen analysis
3. **Phase 3**: Enable `include_adaptation_hints` and `include_subtasks`
