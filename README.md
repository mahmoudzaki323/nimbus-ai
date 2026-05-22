# Nimbus AI

Background screen recorder that turns real desktop work into structured memory for AI agents.

This repository is a public portfolio-safe snapshot of Nimbus. It keeps the product code, core architecture documentation, and MCP integration pieces while excluding internal planning docs, private operational runbooks, and local-only artifacts.

## What It Does

- Captures desktop activity in the background on macOS
- Applies privacy filters before screenshots are stored or processed
- Uses AI to infer tasks, workflows, steps, and platform knowledge
- Syncs workflow data to a cloud backend
- Exposes that memory to AI agents through an MCP server

## Repo Structure

- `src/` — Electron desktop app (main process, preload, renderer)
- `backend/` — AWS Lambda backend and API handlers
- `packages/mcp-server/` — MCP server package for AI agent integrations
- `docs/SYSTEM-OVERVIEW.md` — best entry point for product and technical architecture
- `docs/MCP-SETUP.md` — MCP integration setup details

## Local Development

Prerequisites:

- macOS
- Node.js 18+
- npm

Setup:

```bash
git clone https://github.com/mahmoudzaki323/nimbus-ai.git
cd nimbus-ai
npm install
cp .env.example .env
npm run dev
```

Useful commands:

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Electron app |
| `npm run build` | Build the desktop app |
| `npm run test` | Run the desktop test suite |
| `cd backend && npm test` | Run the backend test suite |
| `npm run audit:public` | Check tracked files for secrets before publishing |

## Documentation

- [System Overview](docs/SYSTEM-OVERVIEW.md)
- [MCP Setup](docs/MCP-SETUP.md)
- [MCP Server README](packages/mcp-server/README.md)
- [Security Policy](SECURITY.md)

## Notes

- Real environment values are intentionally excluded. Use `.env.example` as the template.
- This repo is shared for review and discussion, not as a production deployment package.

## License

See [LICENSE](LICENSE). This public snapshot is not MIT-licensed.
