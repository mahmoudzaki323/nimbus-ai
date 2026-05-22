# Reasoning Engine

This folder contains the design documentation for enhancing Nimbus's understanding capabilities.

## Core Insight

> The system must understand that observable context (like "CS101" in a page header) is what scopes a task. The same app, the same general action, but different contexts = different workflows.

## Documents

| Document | Description |
|----------|-------------|
| [IMPROVEMENT-PLAN.md](./IMPROVEMENT-PLAN.md) | Complete improvement plan with priorities, phases, and success metrics |
| [SCHEMA-CHANGES.md](./SCHEMA-CHANGES.md) | Prisma schema changes for context discriminators and reusable subtasks |
| [MCP-API-ENHANCEMENTS.md](./MCP-API-ENHANCEMENTS.md) | Enhanced MCP API specifications with context-aware search |

## Key Concepts

### Context Discriminators
Observable elements that differentiate one workflow from another:
- Course codes (CS101, MATH200)
- Project names, client names
- Account identifiers
- Environment indicators

### Context-Aware MCP
Agents can send their current screen context to get better workflow matches:
```json
{
  "query": "submit homework",
  "current_context": {
    "visible_text_sample": "CS101 - Introduction to Computer Science",
    "url": "canvas.university.edu/courses/12345"
  }
}
```

### Reusable Subtasks
Common patterns shared across multiple tasks:
- "Navigate to Canvas" used by Submit Homework, Check Grades, Download Syllabus
- Reduces redundancy, improves cross-task intelligence

### Verification UI
Zero effort to capture, full visibility to verify:
- Users see how Nimbus interpreted their recordings
- Can correct misinterpretations before they affect agents
- Corrections feed back to improve AI

## Implementation Phases

1. **Context Extraction** - Extract discriminators from captures
2. **Task Context Scoping** - Scope tasks to specific contexts
3. **MCP API Enhancement** - Context-aware search and identification
4. **Verification UI** - User review and correction flows
5. **Cross-Task Intelligence** - Reusable subtask detection

## Success Metrics

| Metric | Target |
|--------|--------|
| Context detection accuracy | >90% |
| Task scope correctness | >85% |
| Agent task success rate | >80% |
| User corrections needed | <5% of tasks |
