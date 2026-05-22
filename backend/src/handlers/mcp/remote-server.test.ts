import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { APIGatewayProxyEvent } from 'aws-lambda'

const mocks = vi.hoisted(() => ({
  verifyMcpAccessTokenMock: vi.fn(),
  executeSearchTasksMock: vi.fn(),
  executeGetTaskMock: vi.fn(),
  executeSearchWorkflowsMock: vi.fn(),
  executeGetWorkflowMock: vi.fn(),
  executeSearchPlatformsMock: vi.fn(),
  executeAskUserMock: vi.fn(),
  executeAddTaskNoteMock: vi.fn(),
  executeGetQuestionStatusMock: vi.fn(),
  trackMCPUsageMock: vi.fn(),
}))

vi.mock('../../lib/logger.js', () => ({
  withLogging: (handler: unknown) => handler,
}))

vi.mock('../../lib/mcp-jwt.js', () => ({
  verifyMcpAccessToken: mocks.verifyMcpAccessTokenMock,
}))

vi.mock('../../lib/mcp-tools-logic.js', () => ({
  executeSearchTasks: mocks.executeSearchTasksMock,
  executeGetTask: mocks.executeGetTaskMock,
  executeSearchWorkflows: mocks.executeSearchWorkflowsMock,
  executeGetWorkflow: mocks.executeGetWorkflowMock,
  executeSearchPlatforms: mocks.executeSearchPlatformsMock,
  executeAskUser: mocks.executeAskUserMock,
  executeAddTaskNote: mocks.executeAddTaskNoteMock,
  executeGetQuestionStatus: mocks.executeGetQuestionStatusMock,
}))

vi.mock('../../lib/mcp-usage.js', () => ({
  trackMCPUsage: mocks.trackMCPUsageMock,
}))

import { handler } from './remote-server.js'

function createEvent(body: unknown): APIGatewayProxyEvent {
  return {
    httpMethod: 'POST',
    headers: { authorization: 'Bearer test-token' },
    body: JSON.stringify(body),
  } as unknown as APIGatewayProxyEvent
}

const ctx = { awsRequestId: 'req-1' } as never

describe('mcpRemoteServer', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.verifyMcpAccessTokenMock.mockResolvedValue({
      userId: 'user-1',
      email: 'user@test.com',
      apiKeyName: 'claude-desktop',
    })
  })

  it('lists the new add-task-note tool', async () => {
    const response = await handler(createEvent({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
    }), ctx)

    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    const toolNames = parsed.result.tools.map((tool: { name: string }) => tool.name)
    expect(toolNames).toContain('nimbus_add_task_note')
  })

  it('returns agent notes in nimbus_get_task tool output', async () => {
    mocks.executeGetTaskMock.mockResolvedValue({
      task: {
        id: 'task-1',
        name: 'Deploy',
        description: 'Deploy to prod',
        confidence: 0.85,
        occurrence_count: 2,
        platforms: [],
      },
      agent_notes: [
        {
          id: 'note-1',
          content: 'Use the fallback flow',
          source: 'claude-desktop',
          created_at: '2026-03-14T10:00:00.000Z',
        },
      ],
      recent_executions: [],
    })

    const response = await handler(createEvent({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'nimbus_get_task',
        arguments: {
          task_id: '11111111-1111-4111-8111-111111111111',
          include_executions: 1,
        },
      },
    }), ctx)

    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.result.content[0].text).toContain('Agent Notes (1)')
    expect(parsed.result.content[0].text).toContain('Use the fallback flow')
  })

  it('supports nimbus_add_task_note via tools/call', async () => {
    mocks.executeAddTaskNoteMock.mockResolvedValue({
      note_id: 'note-1',
      status: 'created',
    })

    const response = await handler(createEvent({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'nimbus_add_task_note',
        arguments: {
          task_id: '11111111-1111-4111-8111-111111111111',
          content: 'Use the fallback flow',
        },
      },
    }), ctx)

    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(mocks.executeAddTaskNoteMock).toHaveBeenCalledWith(
      'user-1',
      {
        task_id: '11111111-1111-4111-8111-111111111111',
        content: 'Use the fallback flow',
      },
      {
        sourceName: 'claude-desktop',
      }
    )
    expect(parsed.result.content[0].text).toContain('Note added successfully.')
    expect(parsed.result.content[0].text).toContain('note-1')
  })
})
