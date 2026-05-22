#!/usr/bin/env node
/**
 * Nimbus MCP Server
 *
 * A Model Context Protocol server that provides access to your Nimbus task memory.
 * This allows AI assistants like Claude to query your captured tasks, platforms,
 * and learn how you perform tasks.
 *
 * Usage:
 *   NIMBUS_API_KEY=your_key nimbus-mcp
 *
 * Or configure in Claude Desktop:
 *   {
 *     "mcpServers": {
 *       "nimbus": {
 *         "command": "nimbus-mcp",
 *         "env": { "NIMBUS_API_KEY": "your_key" }
 *       }
 *     }
 *   }
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type Tool,
  type TextContent,
} from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { NimbusClient, NimbusAPIError } from './api-client.js'

// ============================================================================
// CONFIGURATION
// ============================================================================

const SERVER_NAME = 'nimbus'
const SERVER_VERSION = '1.2.1'

const SERVER_INSTRUCTIONS = `Nimbus is the user's task memory. It watches their screen as they complete their computer work and learns HOW they perform tasks across apps and websites. Use Nimbus tools whenever you need to do something the way the user does it, understand how they use a specific app, or find out how they've done something before.

Data hierarchy: Workflow → Tasks → Steps. A workflow contains tasks, and each task contains steps with screenshots.

**Task** — A recurring action the user performs, like "submit an expense report" or "onboard a new vendor". Built from repeated observations across multiple recordings. Has steps, associated platforms, and a confidence score that reflects how reliably Nimbus has identified this as a distinct, repeatable task (higher = seen it more times with consistent patterns).

**Workflow** — One recording session. The user pressed Record, did work on their computer, and pressed Stop. Everything they did in that window of time — the screenshots, the apps they touched, the AI analysis of what was happening — lives under that workflow.

**Platform** — An app or website (e.g., Salesforce, Google Sheets, SAP). Nimbus accumulates knowledge about how the user navigates each one over time.`

// ============================================================================
// INPUT SCHEMAS (Zod for validation)
// ============================================================================

const searchTasksSchema = z.object({
  query: z.string().max(1000).optional().default(''),
  platform_filter: z.string().max(200).optional(),
  limit: z.number().int().min(1).max(20).optional().default(5),
  after: z.string().datetime().optional(),
  before: z.string().datetime().optional(),
  last_days: z.number().int().min(1).max(365).optional(),
})

const searchWorkflowsSchema = z.object({
  query: z.string().max(1000).optional().default(''),
  limit: z.number().int().min(1).max(20).optional().default(5),
  after: z.string().datetime().optional(),
  before: z.string().datetime().optional(),
  last_days: z.number().int().min(1).max(365).optional(),
})

const getTaskSchema = z.object({
  task_id: z.string().uuid(),
  include_executions: z.number().int().min(1).max(5).optional().default(2),
})

const searchPlatformsSchema = z.object({
  query: z.string().max(1000).optional().default(''),
  limit: z.number().int().min(1).max(20).optional().default(5),
  after: z.string().datetime().optional(),
  before: z.string().datetime().optional(),
  last_days: z.number().int().min(1).max(365).optional(),
})

const getWorkflowSchema = z.object({
  workflow_id: z.string().uuid(),
})

const askUserSchema = z.object({
  question: z.string().min(1).max(1000),
  context: z.string().max(5000).optional(),
  suggested_answers: z.array(z.string().max(500)).max(5).optional(),
})

const addTaskNoteSchema = z.object({
  task_id: z.string().uuid(),
  content: z.string().min(1).max(1000),
  source: z.string().max(255).optional(),
})

const getQuestionStatusSchema = z.object({
  question_id: z.string().uuid(),
})

// ============================================================================
// TOOL DEFINITIONS (JSON Schema format for MCP protocol)
// ============================================================================

const TOOLS: Tool[] = [
  {
    name: 'nimbus_search_tasks',
    description:
      'Search how the user does something. A "task" is a recurring action the user performs — like "submit an expense report", "onboard a new vendor", or "schedule a meeting". Search by the action, NOT by the subject matter it\'s applied to. Good queries: "submit an expense report", "schedule a meeting", "update the forecast". Bad queries: "Q3 budget", "week 7 readings", "client proposal". Returns task names, descriptions, and platforms. Pass a task_id to nimbus_get_task for the full playbook with steps, screenshots, and platform knowledge. Leave query blank to browse the user\'s most recent tasks. Supports time filtering with after, before, or last_days.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'The action to search for — use a verb phrase like "submit an expense report" or "schedule a meeting", not a topic like "Q3 budget" or "week 7". Leave blank to browse recent tasks.',
        },
        platform_filter: {
          type: 'string',
          description: 'Filter results by platform name (e.g., "SAP Concur", "Salesforce")',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of results to return (default 5, max 20)',
        },
        after: {
          type: 'string',
          description: 'Only include results after this date (ISO 8601, e.g. "2026-02-20T00:00:00Z")',
        },
        before: {
          type: 'string',
          description: 'Only include results before this date (ISO 8601)',
        },
        last_days: {
          type: 'number',
          description: 'Only include results from the last N days (e.g. 7 for last week). Overrides "after" if both provided.',
        },
      },
      required: [],
    },
  },
  {
    name: 'nimbus_get_task',
    description:
      'Get the full playbook for a task. Returns everything needed to replicate or understand it: description, platform-specific knowledge (how to navigate each app), agent notes (tips from previous agents about gotchas and workarounds), and recent executions with step-by-step screenshots showing exactly how the user performed it. Includes 2 recent executions by default — set include_executions (1-5) to control how many.',
    inputSchema: {
      type: 'object',
      properties: {
        task_id: {
          type: 'string',
          description: 'UUID of the task to retrieve',
        },
        include_executions: {
          type: 'number',
          description:
            'Number of recent executions to include (1-5, default 2). Each execution includes steps with screenshot URLs.',
        },
      },
      required: ['task_id'],
    },
  },
  {
    name: 'nimbus_search_workflows',
    description:
      'Search the user\'s recording sessions. Each workflow is one recorded block of work — everything the user did between pressing Record and Stop. Use this to find a specific session (e.g., "setting up the new hire\'s accounts" or "yesterday\'s budget review") or browse recent activity with time filters. Returns session summary, capture/analysis counts, and the top tasks identified. Pass a workflow_id to nimbus_get_workflow for the full task breakdown. Supports time filtering with after, before, or last_days.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Natural language query for matching workflows (optional when using time filters)',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of results to return (default 5, max 20)',
        },
        after: {
          type: 'string',
          description: 'Only include results after this date (ISO 8601, e.g. "2026-02-20T00:00:00Z")',
        },
        before: {
          type: 'string',
          description: 'Only include results before this date (ISO 8601)',
        },
        last_days: {
          type: 'number',
          description: 'Only include results from the last N days (e.g. 7 for last week). Overrides "after" if both provided.',
        },
      },
      required: [],
    },
  },
  {
    name: 'nimbus_get_workflow',
    description:
      'Get a high-level overview of a recording session — which tasks the user performed, in what order, with brief descriptions and the platforms involved. Use this to understand what happened in a session without the fine details. To drill into a specific task\'s steps and screenshots, pass its task_id to nimbus_get_task. Requires a workflow_id from nimbus_search_workflows.',
    inputSchema: {
      type: 'object',
      properties: {
        workflow_id: {
          type: 'string',
          description: 'UUID of the workflow to retrieve',
        },
      },
      required: ['workflow_id'],
    },
  },
  {
    name: 'nimbus_search_platforms',
    description:
      'Before operating in any app or website on the user\'s behalf, check here first. Returns the full accumulated knowledge Nimbus has about the platform -- how to navigate it, where things are, UI quirks -- along with every task the user has performed on it and usage history. Even if no matching task exists for what the user is asking, the platform knowledge tells you how the app works from the user\'s perspective so you don\'t go in blind. Also useful for discovering what the user does on a given platform when you\'re unsure which task to look up. Supports time filtering with after, before, or last_days.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Platform name or natural language query (optional when using time filters)',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of results to return (default 5, max 20)',
        },
        after: {
          type: 'string',
          description: 'Only include results after this date (ISO 8601, e.g. "2026-02-20T00:00:00Z")',
        },
        before: {
          type: 'string',
          description: 'Only include results before this date (ISO 8601)',
        },
        last_days: {
          type: 'number',
          description: 'Only include results from the last N days (e.g. 7 for last week). Overrides "after" if both provided.',
        },
      },
      required: [],
    },
  },
  {
    name: 'nimbus_ask_user',
    description:
      'Ask the user a question when Nimbus data alone isn\'t enough. Delivered as a notification in the Nimbus desktop app. This is async — poll nimbus_get_question_status for their answer. Only use this after checking tasks, workflows, and platforms first.',
    inputSchema: {
      type: 'object',
      properties: {
        question: {
          type: 'string',
          description: 'Question to ask the user',
        },
        context: {
          type: 'string',
          description: "Why you're asking this question",
        },
        suggested_answers: {
          type: 'array',
          items: { type: 'string' },
          description: 'Suggested quick responses (max 5)',
        },
      },
      required: ['question'],
    },
  },
  {
    name: 'nimbus_get_question_status',
    description:
      'Poll for the user\'s answer to a question sent via nimbus_ask_user. Returns status (pending/answered/expired/dismissed) and the answer text if they responded. Pass the question_id from the nimbus_ask_user response.',
    inputSchema: {
      type: 'object',
      properties: {
        question_id: {
          type: 'string',
          description: 'Question ID from nimbus_ask_user response (UUID format)',
        },
      },
      required: ['question_id'],
    },
  },
  {
    name: 'nimbus_add_task_note',
    description:
      'Leave a note on a task for future agents. Only use this when you hit something unexpected — a workaround, a gotcha, a broken approach, or something non-obvious that would save the next agent time. Do NOT leave notes for straightforward tasks that went smoothly. Future agents see these notes via nimbus_get_task. Example: "Clipboard API is blocked in NotebookLM — use document.execCommand(\'insertText\') instead."',
    inputSchema: {
      type: 'object',
      properties: {
        task_id: {
          type: 'string',
          description: 'UUID of the task to leave a note on',
        },
        content: {
          type: 'string',
          description: 'The note content — a gotcha, workaround, or non-obvious tip (max 1000 chars)',
        },
        source: {
          type: 'string',
          description: 'Who is leaving this note (e.g. "claude-desktop", "cursor"). Auto-detected from API key if omitted.',
        },
      },
      required: ['task_id', 'content'],
    },
  },
]

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

function formatError(error: unknown): string {
  if (error instanceof NimbusAPIError) {
    return `Nimbus API Error [${error.code}]: ${error.message}`
  }
  if (error instanceof Error) {
    return error.message
  }
  return String(error)
}

function textContent(text: string): TextContent {
  return { type: 'text', text }
}

// ============================================================================
// TOOL HANDLERS
// ============================================================================

async function handleSearchTasks(
  client: NimbusClient,
  args: unknown
): Promise<{ content: TextContent[]; isError?: boolean }> {
  try {
    const input = searchTasksSchema.parse(args)
    const result = await client.searchTasks(input)

    if (result.tasks.length === 0) {
      const noResultsMsg = input.query
        ? `No tasks found matching "${input.query}". The user may not have performed this task yet, or it may be described differently.`
        : 'No tasks found. The user may not have any analyzed tasks yet, or the selected time filter excluded them.'
      return {
        content: [textContent(noResultsMsg)],
      }
    }

    const taskList = result.tasks
      .map((t, i) => {
        const platforms = t.platforms.length > 0 ? ` (${t.platforms.join(', ')})` : ''
        return `${i + 1}. **${t.name}**${platforms}
   ID: ${t.id}
   ${t.description}`
      })
      .join('\n\n')

    return {
      content: [
        textContent(
          `Found ${result.total_matches} task(s) matching "${input.query}":\n\n${taskList}\n\nUse nimbus_get_task with a task_id for the full step-by-step playbook.`
        ),
      ],
    }
  } catch (error) {
    return { content: [textContent(formatError(error))], isError: true }
  }
}

async function handleGetTask(
  client: NimbusClient,
  args: unknown
): Promise<{ content: TextContent[]; isError?: boolean }> {
  try {
    const input = getTaskSchema.parse(args)
    const result = await client.getTask(input)

    const { task } = result

    const platformsInfo =
      task.platforms.length > 0
        ? `\n\n**Platforms:**\n${task.platforms.map((p) => `- **${p.name}**: ${p.knowledge}`).join('\n')}`
        : ''

    const agentNotesInfo =
      result.agent_notes && result.agent_notes.length > 0
        ? `\n\n**Agent Notes (${result.agent_notes.length}):**\n${result.agent_notes
            .map((note) => {
              const source = note.source ? ` _(${note.source})_` : ''
              const date = new Date(note.created_at).toLocaleDateString()
              return `- ${note.content}${source} — ${date}`
            })
            .join('\n')}`
        : ''

    const executionsInfo =
      result.recent_executions.length > 0
        ? `\n\n**Recent Executions (${result.recent_executions.length}):**\n${result.recent_executions
            .map((exec) => {
              const steps = exec.steps
                .map((step) => {
                  const screenshot = step.screenshot_url ? ` [Screenshot](${step.screenshot_url})` : ''
                  return `   ${step.position}. ${step.description}${screenshot}`
                })
                .join('\n')
              return `\n- **${new Date(exec.performed_at).toLocaleDateString()}** - ${exec.context}\n${steps}`
            })
            .join('\n')}`
        : ''

    return {
      content: [
        textContent(
          `# ${task.name}\n\n${task.description}\n\nConfidence: ${(task.confidence * 100).toFixed(0)}% | Performed: ${task.occurrence_count} time(s)${platformsInfo}${agentNotesInfo}${executionsInfo}`
        ),
      ],
    }
  } catch (error) {
    return { content: [textContent(formatError(error))], isError: true }
  }
}

async function handleSearchWorkflows(
  client: NimbusClient,
  args: unknown
): Promise<{ content: TextContent[]; isError?: boolean }> {
  try {
    const input = searchWorkflowsSchema.parse(args)
    const result = await client.searchWorkflows(input)

    if (result.workflows.length === 0) {
      const noResultsMsg = input.query
        ? `No workflows found matching "${input.query}". The user may need to record additional sessions.`
        : 'No workflows found in the specified time range.'
      return {
        content: [textContent(noResultsMsg)],
      }
    }

    const workflowList = result.workflows
      .map((workflow, index) => {
        const topTasks =
          workflow.top_tasks.length > 0
            ? `\n   Top tasks: ${workflow.top_tasks.map((task) => task.name).join(', ')}`
            : ''
        const endedAt = workflow.ended_at
          ? ` | Ended: ${new Date(workflow.ended_at).toLocaleDateString()}`
          : ' | In progress'

        return `${index + 1}. **${workflow.name}**
   ID: ${workflow.id}
   Status: ${workflow.status} | Captures: ${workflow.capture_count} | Analyses: ${workflow.analysis_count}${endedAt}
   Started: ${new Date(workflow.started_at).toLocaleDateString()}${topTasks}`
      })
      .join('\n\n')

    return {
      content: [
        textContent(
          `Found ${result.total_matches} workflow(s) matching "${input.query}":\n\n${workflowList}\n\nUse nimbus_get_workflow with a workflow_id for the full task breakdown.`
        ),
      ],
    }
  } catch (error) {
    return { content: [textContent(formatError(error))], isError: true }
  }
}

async function handleSearchPlatforms(
  client: NimbusClient,
  args: unknown
): Promise<{ content: TextContent[]; isError?: boolean }> {
  try {
    const input = searchPlatformsSchema.parse(args)
    const result = await client.searchPlatforms(input)

    if (result.platforms.length === 0) {
      const noResultsMsg = input.query
        ? `No platforms found matching "${input.query}". The user may not have used this platform yet.`
        : 'No platforms found in the specified time range.'
      return {
        content: [textContent(noResultsMsg)],
      }
    }

    const platformList = result.platforms
      .map((p, i) => {
        const identifiers: string[] = []
        if (p.identifiers?.bundleIds?.length) {
          identifiers.push(`Bundle IDs: ${p.identifiers.bundleIds.join(', ')}`)
        }
        if (p.identifiers?.domains?.length) {
          identifiers.push(`Domains: ${p.identifiers.domains.join(', ')}`)
        }
        const identifiersInfo = identifiers.length > 0 ? `\n   ${identifiers.join('\n   ')}` : ''

        const tasks =
          p.related_tasks.length > 0
            ? `\n\n   **Tasks (${p.related_tasks.length}):**\n${p.related_tasks.map((t) => `   - **${t.name}** (${t.occurrence_count} time(s)) — ID: ${t.id}`).join('\n')}`
            : ''

        return `${i + 1}. **${p.name}** (${p.type})${identifiersInfo}
   First seen: ${new Date(p.first_seen).toLocaleDateString()} | Last seen: ${new Date(p.last_seen).toLocaleDateString()} | Workflows: ${p.workflow_count}

   **Knowledge:**
   ${p.knowledge}${tasks}`
      })
      .join('\n\n')

    return {
      content: [
        textContent(
          `Found ${result.total_matches} platform(s) matching "${input.query}":\n\n${platformList}`
        ),
      ],
    }
  } catch (error) {
    return { content: [textContent(formatError(error))], isError: true }
  }
}

async function handleGetWorkflow(
  client: NimbusClient,
  args: unknown
): Promise<{ content: TextContent[]; isError?: boolean }> {
  try {
    const input = getWorkflowSchema.parse(args)
    const result = await client.getWorkflow(input)

    const taskList = result.tasks.length > 0
      ? result.tasks
          .map((task, index) => {
            return `${index + 1}. **${task.name}**
   ID: ${task.id}
   ${task.description}`
          })
          .join('\n\n')
      : 'No tasks identified in this workflow.'

    return {
      content: [
        textContent(
          `# ${result.workflow.name}\n\nStatus: ${result.workflow.status} | Captures: ${result.workflow.capture_count} | Analyses: ${result.workflow.analysis_count}\nStarted: ${new Date(result.workflow.started_at).toLocaleDateString()}${result.workflow.ended_at ? ` | Ended: ${new Date(result.workflow.ended_at).toLocaleDateString()}` : ''}\n\nTasks performed (${result.tasks.length}):\n\n${taskList}\n\nUse nimbus_get_task with a task ID to get the full step-by-step playbook with screenshots.`
        ),
      ],
    }
  } catch (error) {
    return { content: [textContent(formatError(error))], isError: true }
  }
}

async function handleAskUser(
  client: NimbusClient,
  args: unknown
): Promise<{ content: TextContent[]; isError?: boolean }> {
  try {
    const input = askUserSchema.parse(args)
    const result = await client.askUser(input)

    return {
      content: [
        textContent(
          `Question queued successfully!\n\nQuestion ID: ${result.question_id}\nStatus: ${result.status}\n\nThe user will be notified via the Nimbus app. Use nimbus_get_question_status to check for their response.`
        ),
      ],
    }
  } catch (error) {
    return { content: [textContent(formatError(error))], isError: true }
  }
}

async function handleGetQuestionStatus(
  client: NimbusClient,
  args: unknown
): Promise<{ content: TextContent[]; isError?: boolean }> {
  try {
    const input = getQuestionStatusSchema.parse(args)
    const result = await client.getQuestionStatus(input.question_id)

    if (result.status === 'answered') {
      return {
        content: [
          textContent(
            `**Question:** ${result.question}\n**Status:** Answered\n**Answer:** ${result.answer}\n**Answered at:** ${result.answered_at}`
          ),
        ],
      }
    }

    const statusMessages: Record<string, string> = {
      pending: 'Waiting for user response...',
      expired: 'Question expired before user responded.',
      dismissed: 'User dismissed the question without answering.',
    }

    return {
      content: [
        textContent(
          `**Question:** ${result.question}\n**Status:** ${result.status}\n${statusMessages[result.status] || ''}`
        ),
      ],
    }
  } catch (error) {
    return { content: [textContent(formatError(error))], isError: true }
  }
}

async function handleAddTaskNote(
  client: NimbusClient,
  args: unknown
): Promise<{ content: TextContent[]; isError?: boolean }> {
  try {
    const input = addTaskNoteSchema.parse(args)
    const result = await client.addTaskNote(input)

    return {
      content: [
        textContent(
          `Note added successfully.\n\nNote ID: ${result.note_id}\nStatus: ${result.status}\n\nFuture agents will see this note when they call nimbus_get_task for this task.`
        ),
      ],
    }
  } catch (error) {
    return { content: [textContent(formatError(error))], isError: true }
  }
}

// ============================================================================
// MAIN
// ============================================================================

async function main() {
  // Validate API key
  const apiKey = process.env.NIMBUS_API_KEY
  if (!apiKey) {
    console.error('Error: NIMBUS_API_KEY environment variable is required')
    console.error('')
    console.error('Get your API key from the Nimbus app:')
    console.error('  Settings -> Account -> MCP API Key')
    console.error('')
    console.error('Then run:')
    console.error('  NIMBUS_API_KEY=your_key nimbus-mcp')
    process.exit(1)
  }

  // Initialize API client
  const client = new NimbusClient(apiKey)

  // Create MCP server
  const server = new Server(
    {
      name: SERVER_NAME,
      version: SERVER_VERSION,
    },
    {
      capabilities: {
        tools: {},
      },
      instructions: SERVER_INSTRUCTIONS,
    }
  )

  // Handle tools/list request
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    return { tools: TOOLS }
  })

  // Handle tools/call request
  server.setRequestHandler(
    CallToolRequestSchema,
    async (request: { params: { name: string; arguments?: unknown } }) => {
      const { name, arguments: args } = request.params

      switch (name) {
      case 'nimbus_search_tasks':
        return handleSearchTasks(client, args)
      case 'nimbus_get_task':
        return handleGetTask(client, args)
      case 'nimbus_search_workflows':
        return handleSearchWorkflows(client, args)
      case 'nimbus_get_workflow':
        return handleGetWorkflow(client, args)
      case 'nimbus_search_platforms':
        return handleSearchPlatforms(client, args)
      case 'nimbus_ask_user':
        return handleAskUser(client, args)
      case 'nimbus_get_question_status':
        return handleGetQuestionStatus(client, args)
      case 'nimbus_add_task_note':
        return handleAddTaskNote(client, args)
      default:
        // Return structured error for unknown tools
        return {
          content: [textContent(`Error: Unknown tool "${name}". Available tools: ${TOOLS.map(t => t.name).join(', ')}`)],
          isError: true,
        }
      }
    }
  )

  // Start server with stdio transport
  const transport = new StdioServerTransport()
  await server.connect(transport)

  // Log to stderr (stdout is for MCP protocol)
  console.error(`Nimbus MCP server v${SERVER_VERSION} started`)
}

// Run
main().catch((error) => {
  console.error('Fatal error:', error)
  process.exit(1)
})
