# Agent Instructions for Nimbus

This document provides guidance for AI coding agents working on the Nimbus codebase.

## ⚠️ CRITICAL: Update System Overview

**IMPORTANT**: Whenever you make ANY changes or fixes to the codebase, you MUST update [docs/SYSTEM-OVERVIEW.md](docs/SYSTEM-OVERVIEW.md) to reflect how the system works from a user and technical perspective:
- New user-facing features or behaviors
- Changes to how data flows through the system
- Modified timing, thresholds, or key numbers
- Architecture changes (storage, processing pipeline, APIs)
- Bug fixes that affect system behavior or user experience
- Changes to integrations (AI, cloud services, etc.)

SYSTEM-OVERVIEW.md is a conceptual document explaining HOW the system works, not a file-by-file reference. Update it to keep the behavioral documentation synchronized with the actual implementation.

## Project Overview

Nimbus is a background recorder that captures how users interact with their computer, creating a queryable memory for AI agents. See [Product_spec.md](./Product_spec.md) for full details.

**Tech Stack:**
- Desktop App: Electron + React + TypeScript
- UI: shadcn/ui + Tailwind CSS
- State: Zustand stores in [src/renderer/stores/](src/renderer/stores/)
- Animations: Framer Motion
- Backend: Node.js + AWS Lambda
- Database: PostgreSQL + S3

---

## Frontend & Design Guidelines

### CRITICAL: Always Use Context7 MCP for shadcn

Before writing ANY frontend component code, you MUST query the shadcn documentation using the Context7 MCP tool:

```
1. First, resolve the library ID:
   mcp__context7__resolve-library-id
   - libraryName: "shadcn/ui"
   - query: [what you're trying to build]

2. Then query the docs:
   mcp__context7__query-docs
   - libraryId: "/websites/ui_shadcn"
   - query: [specific component or pattern you need]
```

**Why this matters:**
- shadcn/ui updates frequently — your training data may be outdated
- The docs contain proper TypeScript types and component APIs
- You'll get production-ready code patterns, not hallucinated ones
- Nimbus uses the LATEST shadcn patterns (Sidebar component, OKLCH colors, etc.)

### Design System Reference

All design decisions are documented in **Section 9 of Product_spec.md**. Before making UI decisions, read:

- **9.1** Design Principles — calm, spacious, friendly, progressive disclosure
- **9.2** Color System — OKLCH color space, dark mode only, purple accent
- **9.3** Typography — Inter font, specific scale
- **9.4** Spacing & Layout — 8px base grid
- **9.5** Component Usage — which shadcn component for each UI element
- **9.7** Animations — Framer Motion patterns, subtle transitions
- **9.13-9.16** Empty states, micro-interactions, keyboard shortcuts, accessibility

### Component Patterns

**Always use shadcn components for:**
- Buttons, Cards, Dialogs, Dropdowns, Tooltips
- Sidebar navigation (use the official shadcn Sidebar component)
- Command palette (Command + CommandDialog)
- Forms (Input, Select, Switch, Checkbox)
- Feedback (Toast via Sonner, Progress, Skeleton)

**Query Context7 for:**
- Any component you haven't used before in this session
- Complex component compositions (Sidebar with collapsible groups)
- Form patterns and validation
- Accessibility patterns

### Styling Rules

1. **Use Tailwind classes** — no inline styles except for Electron-specific things like `WebkitAppRegion`
2. **Use CSS variables** — colors should reference `--background`, `--primary`, etc.
3. **Use OKLCH format** — the color system uses OKLCH, not hex or HSL
4. **Dark mode only** — no light mode variants needed
5. **Spacing via Tailwind** — use `p-4`, `gap-2`, etc., not arbitrary values

### Animation Guidelines

- Use Framer Motion for page transitions and complex animations
- Use Tailwind transitions for hover/focus states
- Keep animations subtle — 150-300ms duration
- Respect `prefers-reduced-motion`

---

## Code Quality

### TypeScript

- Strict mode enabled
- All components must be typed
- Use `interface` for component props
- Export types that other components need

### Component Structure

```tsx
// components/MyComponent.tsx
import { cn } from "@/lib/utils"

interface MyComponentProps {
  title: string
  className?: string
}

export function MyComponent({ title, className }: MyComponentProps) {
  return (
    <div className={cn("base-classes", className)}>
      {title}
    </div>
  )
}
```

### File Organization

```
src/
├── components/
│   ├── ui/           # shadcn components (auto-generated)
│   ├── layout/       # AppLayout, Sidebar, Titlebar
│   ├── timeline/     # Timeline-specific components
│   ├── tasks/        # Task-specific components
│   └── shared/       # Shared components (EmptyState, etc.)
├── lib/
│   ├── utils.ts      # cn() helper, etc.
│   └── animations.ts # Framer Motion presets
├── hooks/            # Custom React hooks
├── stores/           # Zustand stores (if used)
└── types/            # Shared TypeScript types
```

---

## Before You Start Coding

1. **Read the relevant section of Product_spec.md** — understand what you're building
2. **Query Context7 for shadcn patterns** — get up-to-date component APIs
3. **Check existing components** — don't duplicate, extend if needed
4. **Consider accessibility** — keyboard nav, ARIA labels, focus management
5. **Consider empty/loading states** — every view needs them

---

## Testing

### Test Setup

All tests use **Vitest** (94 test files, ~1200+ tests). There are 4 separate test suites:

| Suite | Environment | Files | Location | Command |
|-------|-------------|-------|----------|---------|
| Desktop main process | Node | 25 | `src/main/**/*.test.ts` | `npx vitest run --project main` |
| Desktop renderer | jsdom | 31 | `src/renderer/**/*.test.{ts,tsx}` | `npx vitest run --project renderer` |
| Integration | Node (30s timeout) | 6 | `tests/integration/**/*.test.ts` | `npm run test:integration` |
| Backend | Node | 32 | `backend/src/**/*.test.ts` | `cd backend && npm test` |

### Test File Map

**Main process** (`src/main/`) — 25 files covering:
- `ai/`: AI client retry/rate-limit, session state machine, Prompt A/B execution, orchestrator lifecycle, prompt building
- `capture/`: Screen capture dedup, privacy filtering, capture engine timing, event debouncing, active window tracking, URL polling
- `storage/`: Database CRUD, image compression, screenshot encryption, field encryption, backup scheduling, metrics, service orchestration
- `sync/`: Sync service, API client (all endpoints + S3 upload + retry logic), AI key manager (proxy mode, caching, quota, refresh)
- `auth/`: OAuth flow, Supabase auth (all methods + error mapping), token storage (safeStorage encryption)
- `questions/`: Question service

**Renderer** (`src/renderer/`) — 31 files covering:
- `stores/` (10): settings, task, workflow, captures, workflow-detail, sync, questions, onboarding, chat, auth
- `hooks/` (7): useDebounce, useCaptureGroups, useTaskCaptures, useTheme, useTaskSessions, useAnalytics, useGlassMode
- `components/` (14): RecordingStatus, CaptureSettings, PrivacySettings, OnboardingDialog, TasksEmpty, ChatEmpty, ChatInput, ChatMessage, TaskCard, TaskDetail, TaskFilters, QuestionPanel, AppSidebar, Titlebar

### When to Run Tests

**Always run the relevant tests after making changes, before committing.** Run the narrowest scope that covers your change:

```bash
# Single file (fastest — use this during development)
npx vitest run src/main/ai/ai-client.test.ts
npx vitest run src/renderer/stores/chat-store.test.ts

# Single directory (run after finishing changes to an area)
npx vitest run --project main src/main/ai/
npx vitest run --project main src/main/capture/
npx vitest run --project main src/main/storage/
npx vitest run --project main src/main/sync/
npx vitest run --project main src/main/auth/
npx vitest run --project renderer src/renderer/stores/
npx vitest run --project renderer src/renderer/hooks/
npx vitest run --project renderer src/renderer/components/

# Full suite per area
npx vitest run --project main        # All 25 main process tests
npx vitest run --project renderer    # All 31 renderer tests
npm run test:integration             # All 6 integration tests
cd backend && npm test               # All 32 backend tests

# Everything (pre-deploy sanity check)
npm test                             # main + renderer + integration
cd backend && npm test               # backend
```

**Which tests to run based on what you changed:**

| What you changed | Command |
|------------------|---------|
| `src/main/ai/*.ts` | `npx vitest run --project main src/main/ai/` |
| `src/main/capture/*.ts` | `npx vitest run --project main src/main/capture/` |
| `src/main/storage/*.ts` | `npx vitest run --project main src/main/storage/` |
| `src/main/sync/*.ts` | `npx vitest run --project main src/main/sync/` |
| `src/main/auth/*.ts` | `npx vitest run --project main src/main/auth/` |
| `src/renderer/stores/*.ts` | `npx vitest run --project renderer src/renderer/stores/` |
| `src/renderer/hooks/*.ts` | `npx vitest run --project renderer src/renderer/hooks/` |
| `src/renderer/components/**/*.tsx` | `npx vitest run --project renderer src/renderer/components/` |
| `backend/src/handlers/**/*.ts` | `cd backend && npm test` |
| Cross-cutting / data flow | `npm run test:integration` |
| Pre-deploy (everything) | `npm test` + `cd backend && npm test` |

### Writing Tests

- Place test files next to the source file they test (e.g., `service.ts` → `service.test.ts`)
- Desktop tests use `globals: true` so `describe`, `it`, `expect` are available without imports
- Renderer tests have a setup file at `src/renderer/test-setup.ts` (jsdom environment)
- Renderer tests mock `window.electron`/`window.api` for IPC calls
- Use `vi.mock()` for module mocking, `vi.fn()` for function mocks
- Use `vi.useFakeTimers()` for timer-sensitive code (debounce, polling, delays)
- Use `vi.hoisted()` for mock variables referenced in `vi.mock()` factories
- Backend tests: `strict: false` in tsconfig, so type assertions are more lenient

---

## Common Mistakes to Avoid

- Using `Sheet` instead of `Sidebar` for navigation (use the proper shadcn Sidebar)
- Hardcoding colors instead of using CSS variables
- Forgetting to handle loading and empty states
- Not using the `cn()` utility for conditional classes
- Writing inline styles for things Tailwind can handle
- Ignoring keyboard shortcuts and focus management
- Not querying Context7 and using outdated component patterns
- NEVER try to change the model name. you info is outdated and i am using the correct AI model. 

---

## Quick Reference: Context7 Queries

**For Sidebar:**
```
query: "sidebar navigation collapsible icon mode SidebarProvider"
```

**For Command Palette:**
```
query: "command palette dialog keyboard shortcut CommandDialog"
```

**For Forms:**
```
query: "form input validation react hook form"
```

**For Theming:**
```
query: "theming dark mode CSS variables OKLCH color"
```

**For any component:**
```
query: "[component name] examples usage props"
```
