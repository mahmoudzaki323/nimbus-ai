import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthenticatedEvent } from '../../types/api.js'

const mocks = vi.hoisted(() => {
  const successMock = vi.fn((data: unknown, statusCode = 200, meta?: unknown) => ({
    statusCode, headers: {},
    body: JSON.stringify({ data, ...(meta ? { meta } : {}) })
  }))

  return { successMock }
})

vi.mock('../../lib/index.js', () => ({
  withDualAuth: (handler: unknown) => handler,
  withLogging: (handler: unknown) => handler,
  success: mocks.successMock,
}))

import { handler } from './tools.js'

const ctx = { awsRequestId: 'req-1' } as never

describe('toolsHandler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns MCP tools manifest with version and server info', async () => {
    const response = await handler(
      { headers: { 'x-api-key': 'k' }, auth: { userId: 'u' } } as unknown as AuthenticatedEvent,
      ctx
    )
    expect(response.statusCode).toBe(200)
    const parsed = JSON.parse(response.body)
    expect(parsed.data.version).toBe('1.2.1')
    expect(parsed.data.server.name).toBe('nimbus-mcp')
    expect(Array.isArray(parsed.data.tools)).toBe(true)
    expect(parsed.data.tools.length).toBeGreaterThan(0)
  })

  it('includes all expected tool names', async () => {
    const response = await handler(
      { headers: { 'x-api-key': 'k' }, auth: { userId: 'u' } } as unknown as AuthenticatedEvent,
      ctx
    )
    const parsed = JSON.parse(response.body)
    const toolNames = parsed.data.tools.map((t: { name: string }) => t.name)
    expect(toolNames).toContain('nimbus_search_tasks')
    expect(toolNames).toContain('nimbus_get_task')
    expect(toolNames).toContain('nimbus_search_workflows')
    expect(toolNames).toContain('nimbus_get_workflow')
    expect(toolNames).toContain('nimbus_search_platforms')
    expect(toolNames).toContain('nimbus_ask_user')
    expect(toolNames).toContain('nimbus_get_question_status')
    expect(toolNames).toContain('nimbus_add_task_note')
    expect(toolNames).not.toContain('nimbus_get_platform')
    expect(toolNames).not.toContain('nimbus_get_workflow_steps')
  })

  it('each tool has name, description, and inputSchema', async () => {
    const response = await handler(
      { headers: { 'x-api-key': 'k' }, auth: { userId: 'u' } } as unknown as AuthenticatedEvent,
      ctx
    )
    const parsed = JSON.parse(response.body)
    for (const tool of parsed.data.tools) {
      expect(tool.name).toBeDefined()
      expect(tool.description).toBeDefined()
      expect(tool.inputSchema).toBeDefined()
      expect(tool.inputSchema.type).toBe('object')
    }
  })
})
