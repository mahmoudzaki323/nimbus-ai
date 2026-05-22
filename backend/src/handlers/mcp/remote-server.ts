/**
 * MCP Remote Server — Streamable HTTP Endpoint
 *
 * POST /mcp
 *
 * Implements the MCP JSON-RPC 2.0 protocol over HTTP for Claude Desktop's
 * "custom connector" feature. Stateless mode — each request creates a fresh
 * context, ideal for Lambda.
 *
 * Auth: Bearer token (JWT issued by our OAuth flow). Returns 401 to
 * trigger the OAuth discovery + authorization flow in Claude Desktop.
 *
 * Supported methods:
 *   - initialize: Returns server capabilities and info
 *   - notifications/initialized: Client ack (no response)
 *   - tools/list: Returns all 8 MCP tools
 *   - tools/call: Dispatches to business logic
 *   - ping: Health check
 */

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda'
import { withLogging } from '../../lib/logger.js'
import { verifyMcpAccessToken } from '../../lib/mcp-jwt.js'
import { MCP_TOOLS } from '../../types/mcp.js'
import {
  searchTasksInputSchema,
  getTaskInputSchema,
  searchWorkflowsInputSchema,
  getWorkflowInputSchema,
  searchPlatformsInputSchema,
  askUserInputSchema,
  addTaskNoteInputSchema,
} from '../../types/mcp.js'
import {
  executeSearchTasks,
  executeGetTask,
  executeSearchWorkflows,
  executeGetWorkflow,
  executeSearchPlatforms,
  executeAskUser,
  executeAddTaskNote,
  executeGetQuestionStatus,
} from '../../lib/mcp-tools-logic.js'
import { trackMCPUsage } from '../../lib/mcp-usage.js'

// ============================================================================
// CONSTANTS
// ============================================================================

const SERVER_NAME = 'nimbus'
const SERVER_VERSION = '1.2.1'
const PROTOCOL_VERSION = '2025-03-26'

const SERVER_INSTRUCTIONS = `Nimbus is the user's task memory. It watches their screen as they complete their computer work and learns HOW they perform tasks across apps and websites. Use Nimbus tools whenever you need to do something the way the user does it, understand how they use a specific app, or find out how they've done something before.

Data hierarchy: Workflow > Tasks > Steps. A workflow contains tasks, and each task contains steps with screenshots.

**Task** — A recurring action the user performs, like "submit an expense report" or "onboard a new vendor". Built from repeated observations across multiple recordings. Has steps, associated platforms, and a confidence score.

**Workflow** — One recording session. The user pressed Record, did work on their computer, and pressed Stop.

**Platform** — An app or website (e.g., Salesforce, Google Sheets, SAP). Nimbus accumulates knowledge about how the user navigates each one over time.`

// ============================================================================
// JSON-RPC TYPES
// ============================================================================

interface JsonRpcRequest {
  jsonrpc: '2.0'
  id?: string | number | null
  method: string
  params?: Record<string, unknown>
}

interface JsonRpcResponse {
  jsonrpc: '2.0'
  id: string | number | null
  result?: unknown
  error?: { code: number; message: string; data?: unknown }
}

// ============================================================================
// CORS HEADERS (broader for MCP clients)
// ============================================================================

const MCP_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Mcp-Session-Id',
  'Access-Control-Allow-Methods': 'POST, GET, DELETE, OPTIONS',
  'Access-Control-Expose-Headers': 'Mcp-Session-Id',
}

// ============================================================================
// HANDLER
// ============================================================================

async function mcpRemoteHandler(
  event: APIGatewayProxyEvent,
): Promise<APIGatewayProxyResult> {
  // Handle CORS preflight
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers: MCP_CORS_HEADERS, body: '' }
  }

  // GET /mcp — for SSE streaming (not supported in Lambda, return 405)
  if (event.httpMethod === 'GET') {
    return {
      statusCode: 405,
      headers: { ...MCP_CORS_HEADERS, 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: 'SSE streaming not supported. Use POST for JSON-RPC.' }),
    }
  }

  // DELETE /mcp — session termination (stateless, just return 200)
  if (event.httpMethod === 'DELETE') {
    return { statusCode: 200, headers: MCP_CORS_HEADERS, body: '' }
  }

  // Only POST from here
  if (event.httpMethod !== 'POST') {
    return {
      statusCode: 405,
      headers: { ...MCP_CORS_HEADERS, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Use POST' } }),
    }
  }

  // ===================== AUTH =====================
  const authHeader = event.headers.Authorization || event.headers.authorization
  let auth: Awaited<ReturnType<typeof verifyMcpAccessToken>>

  try {
    auth = await verifyMcpAccessToken(authHeader)
  } catch {
    // Return 401 so Claude Desktop triggers OAuth flow
    return {
      statusCode: 401,
      headers: {
        ...MCP_CORS_HEADERS,
        'WWW-Authenticate': 'Bearer',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ error: 'unauthorized', error_description: 'Valid Bearer token required' }),
    }
  }

  // ===================== PARSE JSON-RPC =====================
  let body: JsonRpcRequest | JsonRpcRequest[]
  try {
    body = JSON.parse(event.body || '{}')
  } catch {
    return {
      statusCode: 400,
      headers: { ...MCP_CORS_HEADERS, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }),
    }
  }

  const requests = Array.isArray(body) ? body : [body]
  const responses: JsonRpcResponse[] = []

  for (const req of requests) {
    if (!req || req.jsonrpc !== '2.0') {
      if (req?.id !== undefined) {
        responses.push({ jsonrpc: '2.0', id: req?.id ?? null, error: { code: -32600, message: 'Invalid JSON-RPC' } })
      }
      continue
    }

    const response = await handleMethod(req, auth)
    if (response) responses.push(response)
  }

  // Return single or batch response
  const isBatch = Array.isArray(body)
  const responseBody = isBatch ? responses : (responses[0] || '')

  return {
    statusCode: 200,
    headers: { ...MCP_CORS_HEADERS, 'Content-Type': 'application/json' },
    body: typeof responseBody === 'string' ? responseBody : JSON.stringify(responseBody),
  }
}

// ============================================================================
// METHOD DISPATCHER
// ============================================================================

async function handleMethod(
  req: JsonRpcRequest,
  auth: Awaited<ReturnType<typeof verifyMcpAccessToken>>
): Promise<JsonRpcResponse | null> {
  // Notifications (no id) get no response per JSON-RPC spec
  const isNotification = req.id === undefined || req.id === null
  if (isNotification && req.method.startsWith('notifications/')) return null

  const id = req.id ?? null

  switch (req.method) {
  case 'initialize':
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
        instructions: SERVER_INSTRUCTIONS,
      },
    }

  case 'notifications/initialized':
    return null // Notification, no response

  case 'tools/list':
    return {
      jsonrpc: '2.0',
      id,
      result: {
        tools: MCP_TOOLS.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
        })),
      },
    }

  case 'tools/call':
    return handleToolCall(id, req.params || {}, auth)

  case 'ping':
    return { jsonrpc: '2.0', id, result: {} }

  default:
    if (isNotification) return null
    return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${req.method}` } }
  }
}

// ============================================================================
// TOOL CALL DISPATCHER
// ============================================================================

async function handleToolCall(
  id: string | number | null,
  params: Record<string, unknown>,
  auth: Awaited<ReturnType<typeof verifyMcpAccessToken>>
): Promise<JsonRpcResponse> {
  const toolName = params.name as string
  const args = (params.arguments || {}) as Record<string, unknown>
  const startTime = Date.now()
  const userId = auth.userId

  try {
    let content: Array<{ type: string; text: string }>

    switch (toolName) {
    case 'nimbus_search_tasks': {
      const input = searchTasksInputSchema.parse(args)
      const result = await executeSearchTasks(userId, input)
      if (result.tasks.length === 0) {
        content = [{ type: 'text', text: input.query
          ? `No tasks found matching "${input.query}".`
          : 'No tasks found. The user may not have any analyzed tasks yet, or the selected time filter excluded them.' }]
      } else {
        const list = result.tasks
          .map((t, i) => {
            const platforms = t.platforms.length > 0 ? ` (${t.platforms.join(', ')})` : ''
            return `${i + 1}. **${t.name}**${platforms}\n   ID: ${t.id}\n   ${t.description}`
          })
          .join('\n\n')
        content = [{ type: 'text', text: `Found ${result.total_matches} task(s):\n\n${list}\n\nUse nimbus_get_task with a task_id for the full step-by-step playbook.` }]
      }
      break
    }

    case 'nimbus_get_task': {
      const input = getTaskInputSchema.parse(args)
      const result = await executeGetTask(userId, input)
      const { task } = result
      const platformsInfo = task.platforms.length > 0
        ? `\n\n**Platforms:**\n${task.platforms.map((p) => `- **${p.name}**: ${p.knowledge}`).join('\n')}`
        : ''
      const notesInfo = result.agent_notes.length > 0
        ? `\n\n**Agent Notes (${result.agent_notes.length}):**\n${result.agent_notes
            .map((note) => {
              const source = note.source ? ` _(${note.source})_` : ''
              const date = new Date(note.created_at).toLocaleDateString()
              return `- ${note.content}${source} — ${date}`
            })
            .join('\n')}`
        : ''
      const executionsInfo = result.recent_executions.length > 0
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
      content = [{ type: 'text', text: `# ${task.name}\n\n${task.description}\n\nConfidence: ${(task.confidence * 100).toFixed(0)}% | Performed: ${task.occurrence_count} time(s)${platformsInfo}${notesInfo}${executionsInfo}` }]
      break
    }

    case 'nimbus_search_workflows': {
      const input = searchWorkflowsInputSchema.parse(args)
      const result = await executeSearchWorkflows(userId, input)
      if (result.workflows.length === 0) {
        content = [{ type: 'text', text: input.query
          ? `No workflows found matching "${input.query}".`
          : 'No workflows found in the specified time range.' }]
      } else {
        const list = result.workflows
          .map((w, i) => {
            const topTasks = w.top_tasks.length > 0 ? `\n   Top tasks: ${w.top_tasks.map((t) => t.name).join(', ')}` : ''
            const endedAt = w.ended_at ? ` | Ended: ${new Date(w.ended_at).toLocaleDateString()}` : ' | In progress'
            return `${i + 1}. **${w.name}**\n   ID: ${w.id}\n   Status: ${w.status} | Captures: ${w.capture_count} | Analyses: ${w.analysis_count}${endedAt}\n   Started: ${new Date(w.started_at).toLocaleDateString()}${topTasks}`
          })
          .join('\n\n')
        content = [{ type: 'text', text: `Found ${result.total_matches} workflow(s):\n\n${list}\n\nUse nimbus_get_workflow with a workflow_id for the full task breakdown.` }]
      }
      break
    }

    case 'nimbus_get_workflow': {
      const input = getWorkflowInputSchema.parse(args)
      const result = await executeGetWorkflow(userId, input)
      const taskList = result.tasks.length > 0
        ? result.tasks.map((task, i) => `${i + 1}. **${task.name}**\n   ID: ${task.id}\n   ${task.description}`).join('\n\n')
        : 'No tasks identified in this workflow.'
      content = [{ type: 'text', text: `# ${result.workflow.name}\n\nStatus: ${result.workflow.status} | Captures: ${result.workflow.capture_count} | Analyses: ${result.workflow.analysis_count}\nStarted: ${new Date(result.workflow.started_at).toLocaleDateString()}${result.workflow.ended_at ? ` | Ended: ${new Date(result.workflow.ended_at).toLocaleDateString()}` : ''}\n\nTasks performed (${result.tasks.length}):\n\n${taskList}\n\nUse nimbus_get_task with a task ID to get the full step-by-step playbook with screenshots.` }]
      break
    }

    case 'nimbus_search_platforms': {
      const input = searchPlatformsInputSchema.parse(args)
      const result = await executeSearchPlatforms(userId, input)
      if (result.platforms.length === 0) {
        content = [{ type: 'text', text: input.query
          ? `No platforms found matching "${input.query}".`
          : 'No platforms found in the specified time range.' }]
      } else {
        const list = result.platforms
          .map((p, i) => {
            const ids: string[] = []
            if (p.identifiers?.bundleIds?.length) ids.push(`Bundle IDs: ${p.identifiers.bundleIds.join(', ')}`)
            if (p.identifiers?.domains?.length) ids.push(`Domains: ${p.identifiers.domains.join(', ')}`)
            const idsInfo = ids.length > 0 ? `\n   ${ids.join('\n   ')}` : ''
            const tasks = p.related_tasks.length > 0
              ? `\n\n   **Tasks (${p.related_tasks.length}):**\n${p.related_tasks.map((t) => `   - **${t.name}** (${t.occurrence_count} time(s)) - ID: ${t.id}`).join('\n')}`
              : ''
            return `${i + 1}. **${p.name}** (${p.type})${idsInfo}\n   First seen: ${new Date(p.first_seen).toLocaleDateString()} | Last seen: ${new Date(p.last_seen).toLocaleDateString()} | Workflows: ${p.workflow_count}\n\n   **Knowledge:**\n   ${p.knowledge}${tasks}`
          })
          .join('\n\n')
        content = [{ type: 'text', text: `Found ${result.total_matches} platform(s):\n\n${list}` }]
      }
      break
    }

    case 'nimbus_ask_user': {
      const input = askUserInputSchema.parse(args)
      const result = await executeAskUser(userId, input)
      content = [{ type: 'text', text: `Question queued successfully!\n\nQuestion ID: ${result.question_id}\nStatus: ${result.status}\n\nThe user will be notified via the Nimbus app. Use nimbus_get_question_status to check for their response.` }]
      break
    }

    case 'nimbus_get_question_status': {
      const questionId = args.question_id as string
      if (!questionId) {
        return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: 'Error: question_id is required' }], isError: true } }
      }
      const result = await executeGetQuestionStatus(userId, questionId)
      if (result.status === 'answered') {
        content = [{ type: 'text', text: `**Question:** ${result.question}\n**Status:** Answered\n**Answer:** ${result.answer}\n**Answered at:** ${result.answered_at}` }]
      } else {
        const statusMessages: Record<string, string> = {
          pending: 'Waiting for user response...',
          expired: 'Question expired before user responded.',
          dismissed: 'User dismissed the question without answering.',
        }
        content = [{ type: 'text', text: `**Question:** ${result.question}\n**Status:** ${result.status}\n${statusMessages[result.status] || ''}` }]
      }
      break
    }

    case 'nimbus_add_task_note': {
      const input = addTaskNoteInputSchema.parse(args)
      const result = await executeAddTaskNote(userId, input, {
        sourceName: auth.apiKeyName,
      })
      content = [{
        type: 'text',
        text: `Note added successfully.\n\nNote ID: ${result.note_id}\nStatus: ${result.status}\n\nFuture agents will see this note when they call nimbus_get_task for this task.`,
      }]
      break
    }

    default:
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: `Error: Unknown tool "${toolName}". Available tools: ${MCP_TOOLS.map((t) => t.name).join(', ')}` }],
          isError: true,
        },
      }
    }

    trackMCPUsage({
      userId,
      tool: toolName,
      responseTimeMs: Date.now() - startTime,
      success: true,
    })

    return { jsonrpc: '2.0', id, result: { content } }
  } catch (error) {
    trackMCPUsage({
      userId,
      tool: toolName,
      responseTimeMs: Date.now() - startTime,
      success: false,
      errorCode: (error as { code?: string }).code || 'UNKNOWN',
    })

    return {
      jsonrpc: '2.0',
      id,
      result: {
        content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}` }],
        isError: true,
      },
    }
  }
}

export const handler = withLogging(mcpRemoteHandler, 'mcpRemoteServer')
