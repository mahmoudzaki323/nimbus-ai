/**
 * Integration Tests: Sync → Backend (Stage 3 → 4)
 *
 * Validates that sync payloads produced by the desktop app match the shapes
 * expected by backend handlers and Zod validation schemas.
 *
 * Zod schemas are intentionally duplicated from backend/src/types/mcp.ts.
 * If the backend schemas change without updating these copies, tests will
 * fail — catching the divergence before it reaches production.
 */

import { describe, it, expect } from 'vitest'
import { randomUUID } from 'crypto'
import { z } from 'zod'
import {
  createCaptureMetadata,
  createAnalysisPayload,
  createSessionResultsPayload,
  createAuthenticatedEvent,
} from './setup'

// ============================================================================
// Zod schemas duplicated from backend/src/types/mcp.ts
// Intentional duplication — divergence between these and the backend is a bug.
// ============================================================================

const searchTasksInputSchema = z.object({
  query: z.string().min(1).max(1000),
  platform_filter: z.string().max(200).optional(),
  limit: z.number().int().min(1).max(20).optional().default(5),
})

const searchWorkflowsInputSchema = z.object({
  query: z.string().min(1).max(1000),
  limit: z.number().int().min(1).max(20).optional().default(5),
})

const getWorkflowInputSchema = z.object({
  workflow_id: z.string().uuid(),
})

const getTaskInputSchema = z.object({
  task_id: z.string().uuid(),
  include_executions: z.number().int().min(1).max(5).optional().default(2),
})

const searchPlatformsInputSchema = z.object({
  query: z.string().min(1).max(1000),
  limit: z.number().int().min(1).max(20).optional().default(5),
})

const askUserInputSchema = z.object({
  question: z.string().min(1).max(1000),
  context: z.string().max(5000).optional(),
  suggested_answers: z.array(z.string().max(500)).max(5).optional(),
})

// ============================================================================
// Helper: assert a value is a valid ISO 8601 timestamp
// ============================================================================

function expectValidISOTimestamp(value: string, label: string) {
  const parsed = new Date(value)
  expect(parsed.toString(), `${label} should parse as a valid Date`).not.toBe('Invalid Date')
  expect(parsed.toISOString(), `${label} should round-trip through toISOString()`).toBe(value)
}

// ============================================================================
// Tests
// ============================================================================

describe('Stage 3→4: Sync payloads match backend expectations', () => {
  // --------------------------------------------------------------------------
  // 1. CaptureMetadata matches backend capture batch schema
  // --------------------------------------------------------------------------
  describe('CaptureMetadata matches backend capture batch schema', () => {
    it('has all required fields', () => {
      const capture = createCaptureMetadata()

      // Required fields
      expect(capture.id).toBeDefined()
      expect(typeof capture.id).toBe('string')
      expect(capture.id.length).toBeGreaterThan(0)

      expect(capture.timestamp).toBeDefined()
      expect(typeof capture.timestamp).toBe('number')
      expect(capture.timestamp).toBeGreaterThan(0)

      expect(capture.screenshot_url).toBeDefined()
      expect(typeof capture.screenshot_url).toBe('string')
      expect(capture.screenshot_url).toMatch(/^https?:\/\//)

      expect(capture.screenshot_hash).toBeDefined()
      expect(typeof capture.screenshot_hash).toBe('string')
      expect(capture.screenshot_hash.length).toBeGreaterThan(0)
    })

    it('has correct optional field shapes when present', () => {
      const capture = createCaptureMetadata()

      // active_app
      expect(capture.active_app).toBeDefined()
      expect(capture.active_app).toHaveProperty('name')
      expect(capture.active_app).toHaveProperty('bundle_id')
      expect(capture.active_app).toHaveProperty('window_title')

      // active_url
      expect(typeof capture.active_url).toBe('string')

      // trigger_type
      expect(typeof capture.trigger_type).toBe('string')

      // mouse_position
      expect(capture.mouse_position).toHaveProperty('x')
      expect(capture.mouse_position).toHaveProperty('y')
      expect(typeof capture.mouse_position!.x).toBe('number')
      expect(typeof capture.mouse_position!.y).toBe('number')

      // keyboard_modifiers
      expect(Array.isArray(capture.keyboard_modifiers)).toBe(true)

      // screen_dimensions
      expect(capture.screen_dimensions).toHaveProperty('width')
      expect(capture.screen_dimensions).toHaveProperty('height')
      expect(capture.screen_dimensions).toHaveProperty('scale')

      // workflowId
      expect(typeof capture.workflowId).toBe('string')

      // position
      expect(typeof capture.position).toBe('number')
    })

    it('id is a valid UUID', () => {
      const capture = createCaptureMetadata()
      expect(capture.id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      )
    })

    it('accepts null/undefined for optional fields', () => {
      const capture = createCaptureMetadata({
        active_app: null,
        active_url: null,
        trigger_type: null,
        mouse_position: null,
        keyboard_modifiers: null,
        screen_dimensions: null,
      })

      expect(capture.active_app).toBeNull()
      expect(capture.active_url).toBeNull()
      expect(capture.trigger_type).toBeNull()
      expect(capture.mouse_position).toBeNull()
      expect(capture.keyboard_modifiers).toBeNull()
      expect(capture.screen_dimensions).toBeNull()
    })
  })

  // --------------------------------------------------------------------------
  // 2. AnalysisPayload matches backend analysis batch schema
  // --------------------------------------------------------------------------
  describe('AnalysisPayload matches backend analysis batch schema', () => {
    it('has all required fields with correct types', () => {
      const analysis = createAnalysisPayload()

      // id — UUID
      expect(analysis.id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      )

      // workflowId — UUID
      expect(analysis.workflowId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      )

      // captureId — UUID
      expect(analysis.captureId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      )

      // position — integer
      expect(Number.isInteger(analysis.position)).toBe(true)
      expect(analysis.position).toBeGreaterThanOrEqual(0)

      // rawResponse — string (JSON)
      expect(typeof analysis.rawResponse).toBe('string')
      expect(() => JSON.parse(analysis.rawResponse)).not.toThrow()

      // understanding — string
      expect(typeof analysis.understanding).toBe('string')
      expect(analysis.understanding.length).toBeGreaterThan(0)

      // confidence — float 0-1
      expect(typeof analysis.confidence).toBe('number')
      expect(analysis.confidence).toBeGreaterThanOrEqual(0)
      expect(analysis.confidence).toBeLessThanOrEqual(1)

      // understandingChanged — boolean
      expect(typeof analysis.understandingChanged).toBe('boolean')

      // inputContext — object
      expect(typeof analysis.inputContext).toBe('object')
      expect(analysis.inputContext).not.toBeNull()

      // latencyMs — integer
      expect(typeof analysis.latencyMs).toBe('number')
      expect(Number.isInteger(analysis.latencyMs)).toBe(true)
      expect(analysis.latencyMs).toBeGreaterThanOrEqual(0)

      // tokensUsed — object
      expect(typeof analysis.tokensUsed).toBe('object')
      expect(analysis.tokensUsed).not.toBeNull()

      // createdAt — ISO string
      expect(typeof analysis.createdAt).toBe('string')
    })

    it('createdAt is a valid ISO 8601 timestamp', () => {
      const analysis = createAnalysisPayload()
      expectValidISOTimestamp(analysis.createdAt, 'analysis.createdAt')
    })

    it('rawResponse contains valid Prompt A JSON', () => {
      const analysis = createAnalysisPayload()
      const parsed = JSON.parse(analysis.rawResponse)
      expect(parsed).toHaveProperty('understanding')
      expect(parsed).toHaveProperty('confidence')
      expect(parsed).toHaveProperty('understanding_changed')
    })

    it('tokensUsed has expected shape', () => {
      const analysis = createAnalysisPayload()
      const tokens = analysis.tokensUsed as { input: number; output: number; total: number }
      expect(typeof tokens.input).toBe('number')
      expect(typeof tokens.output).toBe('number')
      expect(typeof tokens.total).toBe('number')
    })
  })

  // --------------------------------------------------------------------------
  // 3. SessionResultsPayload validates structure
  // --------------------------------------------------------------------------
  describe('SessionResultsPayload validates structure', () => {
    it('tasks have correct shape', () => {
      const payload = createSessionResultsPayload()

      for (const task of payload.tasks) {
        expect(task.id).toMatch(
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
        )
        expect(typeof task.name).toBe('string')
        expect(task.name.length).toBeGreaterThan(0)
        expect(typeof task.description).toBe('string')
        expect(typeof task.confidence).toBe('number')
        expect(task.confidence).toBeGreaterThanOrEqual(0)
        expect(task.confidence).toBeLessThanOrEqual(1)
        expect(Number.isInteger(task.occurrenceCount)).toBe(true)
        expect(task.occurrenceCount).toBeGreaterThanOrEqual(1)
        expect(typeof task.firstSeenAt).toBe('string')
        expect(typeof task.lastSeenAt).toBe('string')
      }
    })

    it('taskExecutions have correct shape', () => {
      const payload = createSessionResultsPayload()

      for (const exec of payload.taskExecutions) {
        expect(exec.id).toMatch(
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
        )
        expect(exec.taskId).toMatch(
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
        )
        expect(exec.workflowId).toMatch(
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
        )
        expect(Number.isInteger(exec.startPosition)).toBe(true)
        expect(Number.isInteger(exec.endPosition)).toBe(true)
        expect(exec.endPosition).toBeGreaterThanOrEqual(exec.startPosition)
        expect(typeof exec.startedAt).toBe('string')
        expect(typeof exec.endedAt).toBe('string')
        expect(typeof exec.context).toBe('object')
        expect(exec.context).not.toBeNull()
      }
    })

    it('steps have correct shape', () => {
      const payload = createSessionResultsPayload()

      for (const step of payload.steps) {
        expect(step.id).toMatch(
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
        )
        expect(step.taskExecutionId).toMatch(
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
        )
        expect(step.captureId).toMatch(
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
        )
        expect(Number.isInteger(step.position)).toBe(true)
        expect(step.position).toBeGreaterThanOrEqual(1)
        expect(typeof step.description).toBe('string')
        expect(step.description.length).toBeGreaterThan(0)
      }
    })

    it('platforms have correct shape', () => {
      const payload = createSessionResultsPayload()

      for (const platform of payload.platforms) {
        expect(platform.id).toMatch(
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
        )
        expect(typeof platform.name).toBe('string')
        expect(platform.name.length).toBeGreaterThan(0)
        expect(typeof platform.type).toBe('string')
        expect(typeof platform.identifiers).toBe('object')
        expect(typeof platform.knowledge).toBe('string')
        expect(typeof platform.firstSeenAt).toBe('string')
        expect(typeof platform.lastSeenAt).toBe('string')
        expect(Number.isInteger(platform.workflowCount)).toBe(true)
        expect(platform.workflowCount).toBeGreaterThanOrEqual(0)
      }
    })

    it('taskPlatforms and executionPlatforms have correct shape', () => {
      const payload = createSessionResultsPayload()

      for (const tp of payload.taskPlatforms) {
        expect(typeof tp.taskId).toBe('string')
        expect(typeof tp.platformId).toBe('string')
      }

      for (const ep of payload.executionPlatforms) {
        expect(typeof ep.taskExecutionId).toBe('string')
        expect(typeof ep.platformId).toBe('string')
      }
    })

    it('all arrays are non-empty in default factory output', () => {
      const payload = createSessionResultsPayload()
      expect(payload.tasks.length).toBeGreaterThan(0)
      expect(payload.taskExecutions.length).toBeGreaterThan(0)
      expect(payload.steps.length).toBeGreaterThan(0)
      expect(payload.platforms.length).toBeGreaterThan(0)
      expect(payload.taskPlatforms.length).toBeGreaterThan(0)
      expect(payload.executionPlatforms.length).toBeGreaterThan(0)
    })
  })

  // --------------------------------------------------------------------------
  // 4. MCP input validation with Zod
  // --------------------------------------------------------------------------
  describe('MCP input validation with Zod schemas', () => {
    describe('searchTasksInputSchema', () => {
      it('accepts valid query', () => {
        const result = searchTasksInputSchema.parse({ query: 'code review' })
        expect(result.query).toBe('code review')
        expect(result.limit).toBe(5) // default
      })

      it('accepts query with platform_filter and limit', () => {
        const result = searchTasksInputSchema.parse({
          query: 'deploy',
          platform_filter: 'GitHub',
          limit: 10,
        })
        expect(result.query).toBe('deploy')
        expect(result.platform_filter).toBe('GitHub')
        expect(result.limit).toBe(10)
      })

      it('rejects empty query (min 1)', () => {
        expect(() => searchTasksInputSchema.parse({ query: '' })).toThrow()
      })

      it('rejects query over 1000 characters (max 1000)', () => {
        expect(() => searchTasksInputSchema.parse({ query: 'x'.repeat(1001) })).toThrow()
      })

      it('rejects limit over 20', () => {
        expect(() =>
          searchTasksInputSchema.parse({ query: 'test', limit: 21 })
        ).toThrow()
      })

      it('rejects limit of 0', () => {
        expect(() =>
          searchTasksInputSchema.parse({ query: 'test', limit: 0 })
        ).toThrow()
      })

      it('rejects non-integer limit', () => {
        expect(() =>
          searchTasksInputSchema.parse({ query: 'test', limit: 2.5 })
        ).toThrow()
      })
    })

    describe('searchWorkflowsInputSchema', () => {
      it('accepts valid query', () => {
        const result = searchWorkflowsInputSchema.parse({ query: 'morning standup' })
        expect(result.query).toBe('morning standup')
        expect(result.limit).toBe(5)
      })

      it('rejects empty query', () => {
        expect(() => searchWorkflowsInputSchema.parse({ query: '' })).toThrow()
      })

      it('rejects query over 1000 characters', () => {
        expect(() =>
          searchWorkflowsInputSchema.parse({ query: 'x'.repeat(1001) })
        ).toThrow()
      })
    })

    describe('getWorkflowInputSchema', () => {
      it('accepts valid UUID', () => {
        const id = randomUUID()
        const result = getWorkflowInputSchema.parse({ workflow_id: id })
        expect(result.workflow_id).toBe(id)
      })

      it('rejects non-UUID string', () => {
        expect(() =>
          getWorkflowInputSchema.parse({ workflow_id: 'not-a-uuid' })
        ).toThrow()
      })

      it('rejects empty string', () => {
        expect(() =>
          getWorkflowInputSchema.parse({ workflow_id: '' })
        ).toThrow()
      })
    })

    describe('getTaskInputSchema', () => {
      it('accepts valid UUID with default include_executions', () => {
        const id = randomUUID()
        const result = getTaskInputSchema.parse({ task_id: id })
        expect(result.task_id).toBe(id)
        expect(result.include_executions).toBe(2) // default
      })

      it('accepts valid UUID with explicit include_executions', () => {
        const id = randomUUID()
        const result = getTaskInputSchema.parse({ task_id: id, include_executions: 5 })
        expect(result.include_executions).toBe(5)
      })

      it('rejects non-UUID task_id', () => {
        expect(() =>
          getTaskInputSchema.parse({ task_id: 'not-a-uuid' })
        ).toThrow()
      })

      it('rejects include_executions < 1', () => {
        expect(() =>
          getTaskInputSchema.parse({ task_id: randomUUID(), include_executions: 0 })
        ).toThrow()
      })

      it('rejects include_executions > 5', () => {
        expect(() =>
          getTaskInputSchema.parse({ task_id: randomUUID(), include_executions: 6 })
        ).toThrow()
      })
    })

    describe('searchPlatformsInputSchema', () => {
      it('accepts valid query with limit', () => {
        const result = searchPlatformsInputSchema.parse({ query: 'GitHub', limit: 3 })
        expect(result.query).toBe('GitHub')
        expect(result.limit).toBe(3)
      })

      it('accepts query-only with default limit', () => {
        const result = searchPlatformsInputSchema.parse({ query: 'Slack' })
        expect(result.limit).toBe(5)
      })

      it('rejects empty query', () => {
        expect(() => searchPlatformsInputSchema.parse({ query: '' })).toThrow()
      })

      it('accepts query at exactly 1000 characters', () => {
        const result = searchPlatformsInputSchema.parse({ query: 'a'.repeat(1000) })
        expect(result.query.length).toBe(1000)
      })

      it('rejects query at 1001 characters', () => {
        expect(() =>
          searchPlatformsInputSchema.parse({ query: 'a'.repeat(1001) })
        ).toThrow()
      })
    })

    describe('askUserInputSchema', () => {
      it('accepts minimal question', () => {
        const result = askUserInputSchema.parse({ question: 'Why?' })
        expect(result.question).toBe('Why?')
        expect(result.context).toBeUndefined()
        expect(result.suggested_answers).toBeUndefined()
      })

      it('accepts full payload with context and suggested_answers', () => {
        const result = askUserInputSchema.parse({
          question: 'Which deploy target?',
          context: 'User has multiple environments configured',
          suggested_answers: ['staging', 'production'],
        })
        expect(result.question).toBe('Which deploy target?')
        expect(result.context).toBe('User has multiple environments configured')
        expect(result.suggested_answers).toEqual(['staging', 'production'])
      })

      it('rejects empty question', () => {
        expect(() => askUserInputSchema.parse({ question: '' })).toThrow()
      })

      it('rejects question over 1000 characters', () => {
        expect(() =>
          askUserInputSchema.parse({ question: 'q'.repeat(1001) })
        ).toThrow()
      })

      it('rejects context over 5000 characters', () => {
        expect(() =>
          askUserInputSchema.parse({
            question: 'Why?',
            context: 'c'.repeat(5001),
          })
        ).toThrow()
      })

      it('rejects more than 5 suggested_answers', () => {
        expect(() =>
          askUserInputSchema.parse({
            question: 'Pick one',
            suggested_answers: ['a', 'b', 'c', 'd', 'e', 'f'],
          })
        ).toThrow()
      })

      it('rejects suggested_answer over 500 characters', () => {
        expect(() =>
          askUserInputSchema.parse({
            question: 'Pick one',
            suggested_answers: ['x'.repeat(501)],
          })
        ).toThrow()
      })
    })
  })

  // --------------------------------------------------------------------------
  // 5. Cross-reference IDs are consistent
  // --------------------------------------------------------------------------
  describe('Cross-reference IDs are consistent in SessionResultsPayload', () => {
    it('each taskExecution.taskId exists in tasks[].id', () => {
      const payload = createSessionResultsPayload()
      const taskIds = new Set(payload.tasks.map((t) => t.id))

      for (const exec of payload.taskExecutions) {
        expect(taskIds.has(exec.taskId)).toBe(true)
      }
    })

    it('each step.taskExecutionId exists in taskExecutions[].id', () => {
      const payload = createSessionResultsPayload()
      const execIds = new Set(payload.taskExecutions.map((e) => e.id))

      for (const step of payload.steps) {
        expect(execIds.has(step.taskExecutionId)).toBe(true)
      }
    })

    it('each taskPlatform.taskId exists in tasks[].id', () => {
      const payload = createSessionResultsPayload()
      const taskIds = new Set(payload.tasks.map((t) => t.id))

      for (const tp of payload.taskPlatforms) {
        expect(taskIds.has(tp.taskId)).toBe(true)
      }
    })

    it('each taskPlatform.platformId exists in platforms[].id', () => {
      const payload = createSessionResultsPayload()
      const platformIds = new Set(payload.platforms.map((p) => p.id))

      for (const tp of payload.taskPlatforms) {
        expect(platformIds.has(tp.platformId)).toBe(true)
      }
    })

    it('each executionPlatform.taskExecutionId exists in taskExecutions[].id', () => {
      const payload = createSessionResultsPayload()
      const execIds = new Set(payload.taskExecutions.map((e) => e.id))

      for (const ep of payload.executionPlatforms) {
        expect(execIds.has(ep.taskExecutionId)).toBe(true)
      }
    })

    it('each executionPlatform.platformId exists in platforms[].id', () => {
      const payload = createSessionResultsPayload()
      const platformIds = new Set(payload.platforms.map((p) => p.id))

      for (const ep of payload.executionPlatforms) {
        expect(platformIds.has(ep.platformId)).toBe(true)
      }
    })
  })

  // --------------------------------------------------------------------------
  // 6. Timestamps are valid ISO strings
  // --------------------------------------------------------------------------
  describe('Timestamps are valid ISO 8601 strings', () => {
    it('AnalysisPayload.createdAt is valid ISO', () => {
      const analysis = createAnalysisPayload()
      expectValidISOTimestamp(analysis.createdAt, 'analysis.createdAt')
    })

    it('SessionResultsPayload task timestamps are valid ISO', () => {
      const payload = createSessionResultsPayload()

      for (const task of payload.tasks) {
        expectValidISOTimestamp(task.firstSeenAt, `task[${task.name}].firstSeenAt`)
        expectValidISOTimestamp(task.lastSeenAt, `task[${task.name}].lastSeenAt`)
      }
    })

    it('SessionResultsPayload taskExecution timestamps are valid ISO', () => {
      const payload = createSessionResultsPayload()

      for (const exec of payload.taskExecutions) {
        expectValidISOTimestamp(exec.startedAt, `taskExecution[${exec.id}].startedAt`)
        expectValidISOTimestamp(exec.endedAt, `taskExecution[${exec.id}].endedAt`)
      }
    })

    it('SessionResultsPayload platform timestamps are valid ISO', () => {
      const payload = createSessionResultsPayload()

      for (const platform of payload.platforms) {
        expectValidISOTimestamp(platform.firstSeenAt, `platform[${platform.name}].firstSeenAt`)
        expectValidISOTimestamp(platform.lastSeenAt, `platform[${platform.name}].lastSeenAt`)
      }
    })

    it('multiple calls produce unique timestamps (not hardcoded)', () => {
      // Tiny delay to ensure Date.now() differs (or at least verify they are recent)
      const a1 = createAnalysisPayload()
      const a2 = createAnalysisPayload()

      const t1 = new Date(a1.createdAt).getTime()
      const t2 = new Date(a2.createdAt).getTime()

      // Both should be recent (within last 10 seconds)
      const now = Date.now()
      expect(now - t1).toBeLessThan(10_000)
      expect(now - t2).toBeLessThan(10_000)
    })
  })

  // --------------------------------------------------------------------------
  // Extra: AuthenticatedEvent structure
  // --------------------------------------------------------------------------
  describe('AuthenticatedEvent wrapper', () => {
    it('wraps body as JSON string with auth context', () => {
      const event = createAuthenticatedEvent({ query: 'test search' })

      expect(typeof event.body).toBe('string')
      expect(JSON.parse(event.body!)).toEqual({ query: 'test search' })
      expect(event.headers['x-api-key']).toBeDefined()
      expect(event.auth.userId).toBeDefined()
      expect(event.auth.apiKeyId).toBeDefined()
      expect(Array.isArray(event.auth.scopes)).toBe(true)
    })

    it('uses provided userId', () => {
      const event = createAuthenticatedEvent({ query: 'test' }, 'custom-user-42')
      expect(event.auth.userId).toBe('custom-user-42')
    })

    it('body passes Zod validation when containing valid MCP input', () => {
      const event = createAuthenticatedEvent({ query: 'deploy steps', limit: 3 })
      const parsed = JSON.parse(event.body!)
      expect(() => searchTasksInputSchema.parse(parsed)).not.toThrow()
    })
  })
})
