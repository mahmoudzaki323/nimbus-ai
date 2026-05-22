# COMPLETE
# Order: 2
# Depends on: MCP server package built and published (or at minimum, locally buildable)
# Parallel group: 02-user-setup-guide, 02-troubleshooting-guide

## Summary
Create user-facing documentation for setting up the Nimbus MCP server so Claude Desktop can query a user's recorded task memory.

## Why This Matters
The MCP server (`packages/mcp-server/`) is built and functional, but there are zero user-facing setup instructions. Without clear documentation, users cannot connect Claude Desktop to their Nimbus data -- which is the primary value proposition of the product. MCP configuration is non-obvious (editing a JSON file in a hidden Application Support directory), and debugging connection issues is difficult without a troubleshooting section.

## Current State

**MCP server exists and works:**
- Package: `packages/mcp-server/` with `package.json` name `@nimbus-app/mcp`
- Binary entry point: `"nimbus-mcp": "./dist/index.js"` (`packages/mcp-server/package.json:29`)
- Source: `packages/mcp-server/src/index.ts` (743 lines)
- API client: `packages/mcp-server/src/api-client.ts`
- Types: `packages/mcp-server/src/types.ts`
- Requires `NIMBUS_API_KEY` environment variable
- Requires Node.js >= 18.0.0 (`packages/mcp-server/package.json:51`)

**Configuration location for Claude Desktop:**
- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- The MCP server expects a config block like:
  ```json
  {
    "mcpServers": {
      "nimbus": {
        "command": "nimbus-mcp",
        "env": { "NIMBUS_API_KEY": "your_key" }
      }
    }
  }
  ```
  (From `packages/mcp-server/src/index.ts:13-19`)

**Available tools (9 total, from `packages/mcp-server/src/index.ts:97-283`):**
- `nimbus_search_tasks` -- Search task patterns by natural language
- `nimbus_get_task` -- Full task details with executions and screenshots
- `nimbus_search_workflows` -- Search recorded workflow sessions
- `nimbus_search_platforms` -- Search platforms (apps/websites) by name or knowledge
- `nimbus_get_platform` -- Full platform details with linked tasks
- `nimbus_get_workflow_steps` -- Step-by-step execution history for a workflow
- `nimbus_search_analyses` -- Search real-time AI analysis text
- `nimbus_ask_user` -- Queue a question for the user (async)
- `nimbus_get_question_status` -- Check status of a queued question

**API key generation:**
- Settings -> Account -> MCP API Key section in the desktop app
- Keys are SHA-256 hashed in the database
- Error message on missing key: "Get your API key from the Nimbus app: Settings -> Account -> MCP API Key" (`packages/mcp-server/src/index.ts:666-671`)

**No user docs exist:**
- No `docs/MCP-SETUP.md`
- No `packages/mcp-server/README.md` (listed in `files` array but does not exist)

## Steps

1. **Create `/Users/mahmoudabouzeid/Desktop/Nimbus/docs/MCP-SETUP.md`** as the primary user-facing guide.

2. **Prerequisites section:**
   - Node.js 18 or later (`node --version` to check)
   - Claude Desktop installed (link to download page)
   - A Nimbus account with at least one recorded session (the MCP tools return data from recordings)

3. **Installation section** with two paths:
   - **Option A -- npm global install** (for published package):
     ```bash
     npm install -g @nimbus-app/mcp
     ```
   - **Option B -- local build** (for development or pre-publish):
     ```bash
     cd packages/mcp-server
     npm install
     npm run build
     ```
     Note the absolute path to `packages/mcp-server/dist/index.js` will be needed for the config.

4. **Get your API key** section:
   - Open Nimbus desktop app
   - Go to Settings (gear icon or Cmd+4)
   - Navigate to Account tab
   - Find the "MCP API Key" section
   - Click "Generate API Key"
   - Copy the key immediately (it is shown only once; the database stores only the hash)
   - If you lose it, generate a new one (the old one is revoked)

5. **Configure Claude Desktop** section:
   - Open Claude Desktop
   - Go to Settings -> Developer -> Edit Config (or manually edit the file)
   - Config file location: `~/Library/Application Support/Claude/claude_desktop_config.json`
   - **For global install**, add:
     ```json
     {
       "mcpServers": {
         "nimbus": {
           "command": "nimbus-mcp",
           "env": {
             "NIMBUS_API_KEY": "nmbs_your_key_here"
           }
         }
       }
     }
     ```
   - **For local build**, add:
     ```json
     {
       "mcpServers": {
         "nimbus": {
           "command": "node",
           "args": ["/absolute/path/to/nimbus/packages/mcp-server/dist/index.js"],
           "env": {
             "NIMBUS_API_KEY": "nmbs_your_key_here"
           }
         }
       }
     }
     ```
   - Restart Claude Desktop after saving the config file.

6. **Available tools** section -- for each of the 9 tools, include:
   - Tool name
   - One-line description
   - Example natural-language prompt that would trigger it
   - Example: "Ask Claude: 'How do I usually create a pull request?' -- Claude will use `nimbus_search_tasks` to find your recorded PR workflows."

7. **Troubleshooting** section covering:
   - **"NIMBUS_API_KEY environment variable is required"**: Key is missing or empty in config. Double-check the `env` block.
   - **401 Unauthorized / "Invalid or expired API key"**: Key was revoked or is stale. Generate a new one in Settings -> Account.
   - **Connection refused / server not starting**: Check Node.js version (`node --version` must be >= 18). Check the `command` path is correct. Check Claude Desktop logs.
   - **"No tasks found" for all queries**: You need to record at least one session in Nimbus first. Verify sync completed (check Nimbus app for sync status).
   - **Tools not appearing in Claude**: Restart Claude Desktop. Check the config JSON is valid (no trailing commas, proper quoting).
   - **Slow responses**: The backend API has rate limiting. If you hit 429 errors, wait a moment and retry.

8. **Also create `/Users/mahmoudabouzeid/Desktop/Nimbus/packages/mcp-server/README.md`** with a shorter version focused on npm package consumers (description, install, configure, link to full docs).

## Verification
1. `/Users/mahmoudabouzeid/Desktop/Nimbus/docs/MCP-SETUP.md` exists and renders correctly.
2. `/Users/mahmoudabouzeid/Desktop/Nimbus/packages/mcp-server/README.md` exists (it is listed in `package.json` `files` array and will be published to npm).
3. Following the guide from scratch on a machine with Node.js and Claude Desktop results in working MCP tools.
4. All 9 tool names match the actual tool names in `packages/mcp-server/src/index.ts`.
5. The Claude Desktop config JSON examples are valid JSON (test with `jq`).

## Estimated Effort
2-3 hours (including testing the full setup flow end-to-end).
