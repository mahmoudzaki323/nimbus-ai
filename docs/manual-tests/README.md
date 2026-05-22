# Manual Tests

This folder contains manual test checklists for the Nimbus app. Run the relevant tests after making changes that affect user-visible behavior.

| Document | Covers |
|----------|--------|
| [recording-and-capture.md](recording-and-capture.md) | Recording lifecycle, capture engine, floating panel, privacy filter, power management |
| [ai-and-questions.md](ai-and-questions.md) | AI processing pipeline, question system, task/platform matching |
| [sync-and-data.md](sync-and-data.md) | Cloud sync, storage, data retention, offline behavior |
| [auth-and-account.md](auth-and-account.md) | Authentication flows, account management, API keys, billing |
| [navigation-and-ui.md](navigation-and-ui.md) | Dashboard, library, chat, settings, sidebar, tray, windows, onboarding |
| [mcp-tools.md](mcp-tools.md) | MCP tool testing from an AI agent perspective |

## How agents use this

When an agent makes changes that affect app behavior, it tells you which specific manual tests to run. See the "When to Suggest Manual Tests" section in CLAUDE.md for the routing table.
