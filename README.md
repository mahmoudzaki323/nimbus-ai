# Nimbus

**Background screen recorder that teaches AI agents how you work.**

![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
![Platform: macOS](https://img.shields.io/badge/platform-macOS-lightgrey.svg)
![Electron 40](https://img.shields.io/badge/Electron-40-47848F.svg)
![Version 0.1.0](https://img.shields.io/badge/version-0.1.0-green.svg)

<!-- TODO: Add screenshot or GIF demo of Nimbus in action -->

## Features

- **Background screen capture** with configurable intervals (1-10s) and event-driven triggers
- **AI-powered analysis** using Gemini — real-time understanding of *what* you're doing and *why*
- **Privacy-first** — block apps, block URLs, detect private browsing, filter sensitive content
- **Task & platform knowledge extraction** — automatically identifies recurring workflows
- **MCP server** for Claude Desktop integration — AI agents query your workflow history
- **Cloud sync** with offline resilience — works without internet, syncs when connected
- **Keyboard shortcut-driven** workflow for fast recording control

## Installation

### Requirements

- macOS 13+ (macOS 26+ for Liquid Glass visual effects)
- Screen Recording permission
- Accessibility permission

### Download

<!-- TODO: Add DMG download link when available -->

Download the latest `.dmg` from the [Releases](https://github.com/nimbus-app/nimbus/releases) page.

After installing, grant the required permissions when prompted:
1. **Screen Recording** — System Settings > Privacy & Security > Screen Recording
2. **Accessibility** — System Settings > Privacy & Security > Accessibility

## Development Setup

### Prerequisites

- macOS
- Node.js 18+
- npm

### Getting Started

```bash
# Clone the repository
git clone https://github.com/nimbus-app/nimbus.git
cd nimbus

# Install dependencies
npm install

# Copy environment config
cp .env.example .env
# Fill in your Supabase, AWS, and API values (see .env.example for details)

# Start the app
npm run dev
```

### Key Commands

| Command | Description |
|---------|-------------|
| `npm run dev` | Start Electron app (main + renderer) |
| `npm run dev:renderer` | Start React renderer only (for UI work) |
| `npm run build` | Build for production |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | TypeScript type checking |
| `npm run format` | Prettier format |
| `npm run audit:public` | Fail if tracked files contain secrets or committed env files |

## Public Sharing

If you want to publish a portfolio-safe copy of Nimbus:

1. Keep real credentials in ignored local files only. The repo intentionally tracks `.env.example` and ignores other `.env*` files.
2. Run `npm run audit:public` before pushing to any public remote.
3. Publish from the sanitized tracked tree, not from a local zip that includes ignored files.

The audit script checks tracked files for committed env files, common token formats, private key blocks, and non-placeholder values for sensitive environment variables.

### Backend Setup

```bash
cd backend
npm install
npm run build
```

### MCP Server

```bash
cd packages/mcp-server
npm install
npm run build
```

## Architecture

Nimbus is organized into three codebases:

**Desktop App** (root `/`) — An Electron application that captures your screen, tracks app context, and runs AI analysis locally using Gemini. All AI processing happens on your machine, not in the cloud.

**Backend** (`backend/`) — AWS Lambda functions that store synced data in PostgreSQL and S3. Serves the MCP API for AI agent queries. Contains zero AI processing logic.

**MCP Server** (`packages/mcp-server/`) — A standalone npm package (`@nimbus-app/mcp`) that connects Claude Desktop to the Nimbus backend, giving AI agents access to your workflow memory.

```
Electron App              Cloud                    AI Agents
┌─────────────────┐       ┌──────────────────┐     ┌──────────────┐
│  Screen Capture  │──────▶│  API Gateway     │◀────│  Claude      │
│  + Gemini AI     │ sync  │  + Lambda        │ MCP │  Desktop     │
│  + Local SQLite  │       │  + PostgreSQL/S3 │     │  (via MCP)   │
└─────────────────┘       └──────────────────┘     └──────────────┘
```

See [docs/SYSTEM-OVERVIEW.md](docs/SYSTEM-OVERVIEW.md) for full architectural details.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Desktop | Electron 40, React 18, TypeScript |
| UI | shadcn/ui, Tailwind CSS, Framer Motion |
| State | Zustand |
| AI | Gemini via Google AI SDK |
| Local DB | Better-SQLite3 |
| Cloud DB | PostgreSQL (Supabase, via Prisma) |
| Storage | AWS S3 + CloudFront |
| Auth | Supabase Auth |
| Backend | AWS Lambda, Serverless Framework v4 |
| MCP | `@nimbus-app/mcp` npm package |

## MCP Integration

Nimbus exposes your workflow knowledge to AI agents through the [Model Context Protocol](https://modelcontextprotocol.io/). Claude Desktop can query what you've done, how you did it, and on which platforms.

Available tools:

| Tool | Description |
|------|-------------|
| `nimbus_search_tasks` | Search task patterns by natural language |
| `nimbus_get_task` | Full task playbook with executions, steps, screenshots, and platform knowledge |
| `nimbus_search_workflows` | Search recording sessions by query |
| `nimbus_get_workflow` | High-level task breakdown for a workflow |
| `nimbus_search_platforms` | Search platforms with full details and related tasks |
| `nimbus_ask_user` | Queue a clarification question for the user |
| `nimbus_get_question_status` | Poll for user's answer to a question |

<!-- TODO: Link to docs/MCP-SETUP.md once created -->

## Contributing

1. Read [CLAUDE.md](CLAUDE.md) for development guidelines and architecture details
2. Read [AGENTS.md](AGENTS.md) before any UI work
3. Update [docs/SYSTEM-OVERVIEW.md](docs/SYSTEM-OVERVIEW.md) after making any changes
4. Submit a PR with a clear description of your changes

## License

This project is licensed under the MIT License.
