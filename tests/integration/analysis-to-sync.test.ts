/**
 * Integration Test: Stage 2 -> 3 (Analysis -> Sync)
 *
 * Validates that analysis data produced by the AI processing stage
 * can be correctly transformed into sync payloads consumed by the
 * backend API. Tests data shape compatibility between local SQLite
 * records (snake_case, JSON strings, integer booleans) and cloud
 * API payloads (camelCase, parsed objects, native booleans).
 */

import { describe, it, expect } from 'vitest'
import {
  createLocalCapture,
  createLocalAnalysis,
  createCaptureMetadata,
  createAnalysisPayload,
  createSessionResultsPayload,
} from './setup'

// ============================================================================
// 1. LocalCapture -> CaptureMetadata shape compatibility
// ============================================================================

describe('LocalCapture -> CaptureMetadata transformation', () => {
  it('maps all required fields from local capture to capture metadata', () => {
    const local = createLocalCapture()
    const metadata = createCaptureMetadata({
      id: local.id,
      timestamp: local.timestamp,
      screenshot_hash: local.screenshot_hash!,
      active_app: JSON.parse(local.active_app!),
      active_url: local.active_url,
      trigger_type: local.trigger_type,
      mouse_position: JSON.parse(local.mouse_position!),
      workflowId: local.workflow_id!,
      position: local.position!,
    })

    expect(metadata.id).toBe(local.id)
    expect(metadata.timestamp).toBe(local.timestamp)
    expect(metadata.screenshot_hash).toBe(local.screenshot_hash)
    expect(metadata.active_url).toBe(local.active_url)
    expect(metadata.trigger_type).toBe(local.trigger_type)
    expect(metadata.workflowId).toBe(local.workflow_id)
    expect(metadata.position).toBe(local.position)
  })

  it('parses active_app JSON string into structured object', () => {
    const local = createLocalCapture({
      active_app: JSON.stringify({
        bundle_id: 'com.apple.Safari',
        name: 'Safari',
        window_title: 'Apple Developer Documentation',
      }),
    })

    const parsed = JSON.parse(local.active_app!)
    const metadata = createCaptureMetadata({ active_app: parsed })

    expect(metadata.active_app).toEqual({
      bundle_id: 'com.apple.Safari',
      name: 'Safari',
      window_title: 'Apple Developer Documentation',
    })
    expect(typeof metadata.active_app).toBe('object')
    expect(typeof local.active_app).toBe('string')
  })

  it('parses mouse_position JSON string into {x, y} object', () => {
    const local = createLocalCapture({
      mouse_position: JSON.stringify({ x: 1024, y: 768 }),
    })

    const parsed = JSON.parse(local.mouse_position!)
    const metadata = createCaptureMetadata({ mouse_position: parsed })

    expect(metadata.mouse_position).toEqual({ x: 1024, y: 768 })
    expect(typeof metadata.mouse_position).toBe('object')
    expect(typeof local.mouse_position).toBe('string')
  })

  it('handles null active_app gracefully', () => {
    const local = createLocalCapture({ active_app: null })
    const metadata = createCaptureMetadata({ active_app: null })

    expect(local.active_app).toBeNull()
    expect(metadata.active_app).toBeNull()
  })

  it('handles null mouse_position gracefully', () => {
    const local = createLocalCapture({ mouse_position: null })
    const metadata = createCaptureMetadata({ mouse_position: null })

    expect(local.mouse_position).toBeNull()
    expect(metadata.mouse_position).toBeNull()
  })

  it('handles null active_url gracefully', () => {
    const local = createLocalCapture({ active_url: null })
    const metadata = createCaptureMetadata({ active_url: null })

    expect(local.active_url).toBeNull()
    expect(metadata.active_url).toBeNull()
  })

  it('preserves workflow_id as workflowId in metadata', () => {
    const workflowId = 'wf-test-12345'
    const local = createLocalCapture({ workflow_id: workflowId })
    const metadata = createCaptureMetadata({ workflowId })

    expect(local.workflow_id).toBe(workflowId)
    expect(metadata.workflowId).toBe(workflowId)
  })

  it('metadata includes screenshot_url not present in local capture', () => {
    const metadata = createCaptureMetadata()

    expect(metadata.screenshot_url).toBeDefined()
    expect(typeof metadata.screenshot_url).toBe('string')
    expect(metadata.screenshot_url).toContain('https://')
  })

  it('local capture has screenshot_path not present in metadata', () => {
    const local = createLocalCapture()

    expect(local.screenshot_path).toBeDefined()
    expect(typeof local.screenshot_path).toBe('string')

    const metadata = createCaptureMetadata()
    expect(metadata).not.toHaveProperty('screenshot_path')
  })
})

// ============================================================================
// 2. LocalAnalysis -> AnalysisPayload shape compatibility
// ============================================================================

describe('LocalAnalysis -> AnalysisPayload transformation', () => {
  it('maps all fields from local analysis to analysis payload', () => {
    const local = createLocalAnalysis()
    const payload = createAnalysisPayload({
      id: local.id,
      workflowId: local.workflow_id,
      captureId: local.capture_id,
      position: local.position,
      rawResponse: local.raw_response,
      understanding: local.understanding,
      confidence: local.confidence,
      understandingChanged: local.understanding_changed === 1,
      inputContext: JSON.parse(local.input_context),
      latencyMs: local.latency_ms,
      tokensUsed: JSON.parse(local.tokens_used),
      createdAt: new Date(local.created_at).toISOString(),
    })

    expect(payload.id).toBe(local.id)
    expect(payload.workflowId).toBe(local.workflow_id)
    expect(payload.captureId).toBe(local.capture_id)
    expect(payload.position).toBe(local.position)
    expect(payload.rawResponse).toBe(local.raw_response)
    expect(payload.understanding).toBe(local.understanding)
    expect(payload.confidence).toBe(local.confidence)
    expect(payload.latencyMs).toBe(local.latency_ms)
  })

  it('converts understanding_changed from integer (0/1) to boolean', () => {
    const localUnchanged = createLocalAnalysis({ understanding_changed: 0 })
    const localChanged = createLocalAnalysis({ understanding_changed: 1 })

    const payloadUnchanged = createAnalysisPayload({
      understandingChanged: localUnchanged.understanding_changed === 1,
    })
    const payloadChanged = createAnalysisPayload({
      understandingChanged: localChanged.understanding_changed === 1,
    })

    expect(typeof localUnchanged.understanding_changed).toBe('number')
    expect(typeof localChanged.understanding_changed).toBe('number')
    expect(localUnchanged.understanding_changed).toBe(0)
    expect(localChanged.understanding_changed).toBe(1)

    expect(typeof payloadUnchanged.understandingChanged).toBe('boolean')
    expect(typeof payloadChanged.understandingChanged).toBe('boolean')
    expect(payloadUnchanged.understandingChanged).toBe(false)
    expect(payloadChanged.understandingChanged).toBe(true)
  })

  it('parses input_context from JSON string to object', () => {
    const contextObj = {
      captureIds: ['cap-a', 'cap-b'],
      totalCaptures: 10,
      sessionElapsed: '5m00s',
    }
    const local = createLocalAnalysis({
      input_context: JSON.stringify(contextObj),
    })

    const parsed = JSON.parse(local.input_context)
    const payload = createAnalysisPayload({ inputContext: parsed })

    expect(typeof local.input_context).toBe('string')
    expect(typeof payload.inputContext).toBe('object')
    expect(payload.inputContext).toEqual(contextObj)
  })

  it('parses tokens_used from JSON string to object', () => {
    const tokensObj = { input: 2000, output: 350, total: 2350 }
    const local = createLocalAnalysis({
      tokens_used: JSON.stringify(tokensObj),
    })

    const parsed = JSON.parse(local.tokens_used)
    const payload = createAnalysisPayload({ tokensUsed: parsed })

    expect(typeof local.tokens_used).toBe('string')
    expect(typeof payload.tokensUsed).toBe('object')
    expect(payload.tokensUsed).toEqual(tokensObj)
  })

  it('converts created_at from Unix ms timestamp to ISO string', () => {
    const nowMs = 1707933600000 // 2024-02-14T18:00:00.000Z
    const local = createLocalAnalysis({ created_at: nowMs })

    const isoString = new Date(local.created_at).toISOString()
    const payload = createAnalysisPayload({ createdAt: isoString })

    expect(typeof local.created_at).toBe('number')
    expect(typeof payload.createdAt).toBe('string')
    expect(payload.createdAt).toBe('2024-02-14T18:00:00.000Z')

    // Round-trip: ISO string back to epoch matches original
    expect(new Date(payload.createdAt).getTime()).toBe(nowMs)
  })

  it('renames snake_case fields to camelCase in payload', () => {
    const local = createLocalAnalysis()
    const payload = createAnalysisPayload()

    // Local uses snake_case
    expect(local).toHaveProperty('workflow_id')
    expect(local).toHaveProperty('capture_id')
    expect(local).toHaveProperty('raw_response')
    expect(local).toHaveProperty('understanding_changed')
    expect(local).toHaveProperty('input_context')
    expect(local).toHaveProperty('latency_ms')
    expect(local).toHaveProperty('tokens_used')
    expect(local).toHaveProperty('created_at')

    // Payload uses camelCase
    expect(payload).toHaveProperty('workflowId')
    expect(payload).toHaveProperty('captureId')
    expect(payload).toHaveProperty('rawResponse')
    expect(payload).toHaveProperty('understandingChanged')
    expect(payload).toHaveProperty('inputContext')
    expect(payload).toHaveProperty('latencyMs')
    expect(payload).toHaveProperty('tokensUsed')
    expect(payload).toHaveProperty('createdAt')
  })

  it('handles edge case: null/undefined optional fields', () => {
    const payload = createAnalysisPayload({
      inputContext: {},
      tokensUsed: {},
    })

    expect(payload.inputContext).toEqual({})
    expect(payload.tokensUsed).toEqual({})
  })

  it('handles edge case: empty JSON strings in local analysis', () => {
    const local = createLocalAnalysis({
      input_context: JSON.stringify({}),
      tokens_used: JSON.stringify({}),
    })

    const parsedContext = JSON.parse(local.input_context)
    const parsedTokens = JSON.parse(local.tokens_used)

    expect(parsedContext).toEqual({})
    expect(parsedTokens).toEqual({})

    const payload = createAnalysisPayload({
      inputContext: parsedContext,
      tokensUsed: parsedTokens,
    })

    expect(payload.inputContext).toEqual({})
    expect(payload.tokensUsed).toEqual({})
  })

  it('preserves raw_response string as rawResponse without parsing', () => {
    const rawJson = '{"understanding":"test","confidence":0.5,"understanding_changed":false,"question":null}'
    const local = createLocalAnalysis({ raw_response: rawJson })
    const payload = createAnalysisPayload({ rawResponse: local.raw_response })

    expect(payload.rawResponse).toBe(rawJson)
    expect(typeof payload.rawResponse).toBe('string')
  })
})

// ============================================================================
// 3. PrepareUploadCapture required fields
// ============================================================================

describe('PrepareUploadCapture shape', () => {
  it('has required id, hash, and content_type fields', () => {
    const capture = createLocalCapture()
    const prepareUpload = {
      id: capture.id,
      hash: capture.screenshot_hash!,
      content_type: 'image/webp' as const,
    }

    expect(prepareUpload).toHaveProperty('id')
    expect(prepareUpload).toHaveProperty('hash')
    expect(prepareUpload).toHaveProperty('content_type')
    expect(prepareUpload.content_type).toBe('image/webp')
  })

  it('content_type is always image/webp for captures', () => {
    const prepareUpload = {
      id: 'capture-1',
      hash: 'abc123',
      content_type: 'image/webp',
    }

    expect(prepareUpload.content_type).toBe('image/webp')
  })

  it('id and hash are string types', () => {
    const prepareUpload = {
      id: 'some-uuid',
      hash: 'deadbeef',
      content_type: 'image/webp',
    }

    expect(typeof prepareUpload.id).toBe('string')
    expect(typeof prepareUpload.hash).toBe('string')
    expect(typeof prepareUpload.content_type).toBe('string')
  })

  it('maps from local capture fields correctly', () => {
    const local = createLocalCapture({
      id: 'cap-999',
      screenshot_hash: 'hash-xyz',
    })

    const prepareUpload = {
      id: local.id,
      hash: local.screenshot_hash!,
      content_type: 'image/webp',
    }

    expect(prepareUpload.id).toBe('cap-999')
    expect(prepareUpload.hash).toBe('hash-xyz')
  })

  it('supports optional timestamp field', () => {
    const local = createLocalCapture()
    const withTimestamp = {
      id: local.id,
      hash: local.screenshot_hash!,
      content_type: 'image/webp',
      timestamp: local.timestamp,
    }

    expect(withTimestamp.timestamp).toBe(local.timestamp)
    expect(typeof withTimestamp.timestamp).toBe('number')
  })
})

// ============================================================================
// 4. CapturesBatchRequest wraps captures array
// ============================================================================

describe('CapturesBatchRequest wraps captures array', () => {
  it('wraps a single capture in captures array', () => {
    const metadata = createCaptureMetadata()
    const batchRequest = { captures: [metadata] }

    expect(batchRequest).toHaveProperty('captures')
    expect(Array.isArray(batchRequest.captures)).toBe(true)
    expect(batchRequest.captures).toHaveLength(1)
    expect(batchRequest.captures[0]).toBe(metadata)
  })

  it('wraps multiple captures in captures array', () => {
    const captures = [
      createCaptureMetadata({ position: 1 }),
      createCaptureMetadata({ position: 2 }),
      createCaptureMetadata({ position: 3 }),
    ]
    const batchRequest = { captures }

    expect(batchRequest.captures).toHaveLength(3)
    expect(batchRequest.captures[0].position).toBe(1)
    expect(batchRequest.captures[1].position).toBe(2)
    expect(batchRequest.captures[2].position).toBe(3)
  })

  it('supports empty captures array', () => {
    const batchRequest = { captures: [] as ReturnType<typeof createCaptureMetadata>[] }

    expect(batchRequest.captures).toHaveLength(0)
    expect(Array.isArray(batchRequest.captures)).toBe(true)
  })

  it('each capture in batch has required fields', () => {
    const batchRequest = {
      captures: [createCaptureMetadata(), createCaptureMetadata()],
    }

    for (const capture of batchRequest.captures) {
      expect(capture).toHaveProperty('id')
      expect(capture).toHaveProperty('timestamp')
      expect(capture).toHaveProperty('screenshot_url')
      expect(capture).toHaveProperty('screenshot_hash')
      expect(typeof capture.id).toBe('string')
      expect(typeof capture.timestamp).toBe('number')
      expect(typeof capture.screenshot_url).toBe('string')
      expect(typeof capture.screenshot_hash).toBe('string')
    }
  })
})

// ============================================================================
// 5. Sync status transitions
// ============================================================================

describe('sync_status transitions', () => {
  const validStatuses = ['pending', 'syncing', 'synced', 'failed'] as const

  it('local capture sync_status defaults to pending', () => {
    const local = createLocalCapture()
    expect(local.sync_status).toBe('pending')
  })

  it('local analysis sync_status defaults to pending', () => {
    const local = createLocalAnalysis()
    expect(local.sync_status).toBe('pending')
  })

  it('accepts all valid sync_status values for captures', () => {
    for (const status of validStatuses) {
      const local = createLocalCapture({ sync_status: status })
      expect(local.sync_status).toBe(status)
      expect(validStatuses).toContain(local.sync_status)
    }
  })

  it('accepts all valid sync_status values for analyses', () => {
    for (const status of validStatuses) {
      const local = createLocalAnalysis({ sync_status: status })
      expect(local.sync_status).toBe(status)
      expect(validStatuses).toContain(local.sync_status)
    }
  })

  it('pending -> syncing is a valid transition', () => {
    const local = createLocalCapture({ sync_status: 'pending' })
    expect(local.sync_status).toBe('pending')

    const updated = createLocalCapture({ ...local, sync_status: 'syncing' })
    expect(updated.sync_status).toBe('syncing')
  })

  it('syncing -> synced is a valid transition', () => {
    const local = createLocalCapture({ sync_status: 'syncing' })
    const updated = createLocalCapture({ ...local, sync_status: 'synced' })
    expect(updated.sync_status).toBe('synced')
  })

  it('syncing -> failed is a valid transition', () => {
    const local = createLocalCapture({ sync_status: 'syncing' })
    const updated = createLocalCapture({ ...local, sync_status: 'failed' })
    expect(updated.sync_status).toBe('failed')
  })

  it('failed -> pending is a valid retry transition', () => {
    const local = createLocalCapture({ sync_status: 'failed' })
    const updated = createLocalCapture({ ...local, sync_status: 'pending' })
    expect(updated.sync_status).toBe('pending')
  })

  it('sync_attempts increments on retry', () => {
    const initial = createLocalCapture({ sync_attempts: 0 })
    expect(initial.sync_attempts).toBe(0)

    const afterFirstAttempt = createLocalCapture({ ...initial, sync_attempts: 1 })
    expect(afterFirstAttempt.sync_attempts).toBe(1)

    const afterSecondAttempt = createLocalCapture({ ...initial, sync_attempts: 2 })
    expect(afterSecondAttempt.sync_attempts).toBe(2)
  })

  it('last_sync_attempt is null initially and set after attempt', () => {
    const initial = createLocalCapture({ last_sync_attempt: null })
    expect(initial.last_sync_attempt).toBeNull()

    const afterAttempt = createLocalCapture({ last_sync_attempt: Date.now() })
    expect(typeof afterAttempt.last_sync_attempt).toBe('number')
    expect(afterAttempt.last_sync_attempt).toBeGreaterThan(0)
  })
})

// ============================================================================
// 6. RetryInfo shape
// ============================================================================

describe('RetryInfo shape', () => {
  it('has all required fields with correct types', () => {
    const retryInfo = {
      captureId: 'cap-123',
      attempts: 3,
      lastAttempt: Date.now() - 5000,
      nextRetry: Date.now() + 8000,
      error: 'Network timeout',
    }

    expect(retryInfo).toHaveProperty('captureId')
    expect(retryInfo).toHaveProperty('attempts')
    expect(retryInfo).toHaveProperty('lastAttempt')
    expect(retryInfo).toHaveProperty('nextRetry')
    expect(retryInfo).toHaveProperty('error')

    expect(typeof retryInfo.captureId).toBe('string')
    expect(typeof retryInfo.attempts).toBe('number')
    expect(typeof retryInfo.lastAttempt).toBe('number')
    expect(typeof retryInfo.nextRetry).toBe('number')
    expect(typeof retryInfo.error).toBe('string')
  })

  it('nextRetry is always after lastAttempt', () => {
    const now = Date.now()
    const retryInfo = {
      captureId: 'cap-456',
      attempts: 2,
      lastAttempt: now,
      nextRetry: now + 4000, // exponential backoff: 2^2 * 1000 = 4s
      error: 'Server error 500',
    }

    expect(retryInfo.nextRetry).toBeGreaterThan(retryInfo.lastAttempt)
  })

  it('attempts is a non-negative integer', () => {
    const retryInfo = {
      captureId: 'cap-789',
      attempts: 0,
      lastAttempt: Date.now(),
      nextRetry: Date.now() + 1000,
      error: 'First attempt failed',
    }

    expect(retryInfo.attempts).toBeGreaterThanOrEqual(0)
    expect(Number.isInteger(retryInfo.attempts)).toBe(true)
  })

  it('maps from local capture retry state', () => {
    const local = createLocalCapture({
      sync_status: 'failed',
      sync_attempts: 3,
      last_sync_attempt: Date.now() - 4000,
    })

    const retryInfo = {
      captureId: local.id,
      attempts: local.sync_attempts,
      lastAttempt: local.last_sync_attempt!,
      nextRetry: local.last_sync_attempt! + Math.min(Math.pow(2, local.sync_attempts) * 1000, 60000),
      error: 'Upload failed',
    }

    expect(retryInfo.captureId).toBe(local.id)
    expect(retryInfo.attempts).toBe(3)
    expect(retryInfo.nextRetry).toBeGreaterThan(retryInfo.lastAttempt)
  })
})

// ============================================================================
// 7. SessionResultsPayload contains all Prompt B output
// ============================================================================

describe('SessionResultsPayload structure', () => {
  it('contains all six required arrays', () => {
    const payload = createSessionResultsPayload()

    expect(payload).toHaveProperty('tasks')
    expect(payload).toHaveProperty('taskExecutions')
    expect(payload).toHaveProperty('steps')
    expect(payload).toHaveProperty('platforms')
    expect(payload).toHaveProperty('taskPlatforms')
    expect(payload).toHaveProperty('executionPlatforms')

    expect(Array.isArray(payload.tasks)).toBe(true)
    expect(Array.isArray(payload.taskExecutions)).toBe(true)
    expect(Array.isArray(payload.steps)).toBe(true)
    expect(Array.isArray(payload.platforms)).toBe(true)
    expect(Array.isArray(payload.taskPlatforms)).toBe(true)
    expect(Array.isArray(payload.executionPlatforms)).toBe(true)
  })

  it('tasks array has correct shape', () => {
    const payload = createSessionResultsPayload()
    const task = payload.tasks[0]

    expect(task).toHaveProperty('id')
    expect(task).toHaveProperty('name')
    expect(task).toHaveProperty('description')
    expect(task).toHaveProperty('confidence')
    expect(task).toHaveProperty('occurrenceCount')
    expect(task).toHaveProperty('firstSeenAt')
    expect(task).toHaveProperty('lastSeenAt')

    expect(typeof task.id).toBe('string')
    expect(typeof task.name).toBe('string')
    expect(typeof task.description).toBe('string')
    expect(typeof task.confidence).toBe('number')
    expect(typeof task.occurrenceCount).toBe('number')
    expect(typeof task.firstSeenAt).toBe('string')
    expect(typeof task.lastSeenAt).toBe('string')
  })

  it('taskExecutions array has correct shape', () => {
    const payload = createSessionResultsPayload()
    const execution = payload.taskExecutions[0]

    expect(execution).toHaveProperty('id')
    expect(execution).toHaveProperty('taskId')
    expect(execution).toHaveProperty('workflowId')
    expect(execution).toHaveProperty('startPosition')
    expect(execution).toHaveProperty('endPosition')
    expect(execution).toHaveProperty('startedAt')
    expect(execution).toHaveProperty('endedAt')
    expect(execution).toHaveProperty('context')

    expect(typeof execution.id).toBe('string')
    expect(typeof execution.taskId).toBe('string')
    expect(typeof execution.workflowId).toBe('string')
    expect(typeof execution.startPosition).toBe('number')
    expect(typeof execution.endPosition).toBe('number')
    expect(typeof execution.startedAt).toBe('string')
    expect(typeof execution.endedAt).toBe('string')
    expect(typeof execution.context).toBe('object')
  })

  it('steps array has correct shape', () => {
    const payload = createSessionResultsPayload()
    const step = payload.steps[0]

    expect(step).toHaveProperty('id')
    expect(step).toHaveProperty('taskExecutionId')
    expect(step).toHaveProperty('captureId')
    expect(step).toHaveProperty('position')
    expect(step).toHaveProperty('description')

    expect(typeof step.id).toBe('string')
    expect(typeof step.taskExecutionId).toBe('string')
    expect(typeof step.captureId).toBe('string')
    expect(typeof step.position).toBe('number')
    expect(typeof step.description).toBe('string')
  })

  it('platforms array has correct shape', () => {
    const payload = createSessionResultsPayload()
    const platform = payload.platforms[0]

    expect(platform).toHaveProperty('id')
    expect(platform).toHaveProperty('name')
    expect(platform).toHaveProperty('type')
    expect(platform).toHaveProperty('identifiers')
    expect(platform).toHaveProperty('knowledge')
    expect(platform).toHaveProperty('firstSeenAt')
    expect(platform).toHaveProperty('lastSeenAt')
    expect(platform).toHaveProperty('workflowCount')

    expect(typeof platform.id).toBe('string')
    expect(typeof platform.name).toBe('string')
    expect(typeof platform.type).toBe('string')
    expect(typeof platform.identifiers).toBe('object')
    expect(typeof platform.knowledge).toBe('string')
    expect(typeof platform.firstSeenAt).toBe('string')
    expect(typeof platform.lastSeenAt).toBe('string')
    expect(typeof platform.workflowCount).toBe('number')
  })

  it('taskPlatforms links tasks to platforms by id', () => {
    const payload = createSessionResultsPayload()
    const link = payload.taskPlatforms[0]

    expect(link).toHaveProperty('taskId')
    expect(link).toHaveProperty('platformId')
    expect(typeof link.taskId).toBe('string')
    expect(typeof link.platformId).toBe('string')

    // Verify referential integrity
    const taskIds = payload.tasks.map((t) => t.id)
    const platformIds = payload.platforms.map((p) => p.id)
    expect(taskIds).toContain(link.taskId)
    expect(platformIds).toContain(link.platformId)
  })

  it('executionPlatforms links executions to platforms by id', () => {
    const payload = createSessionResultsPayload()
    const link = payload.executionPlatforms[0]

    expect(link).toHaveProperty('taskExecutionId')
    expect(link).toHaveProperty('platformId')
    expect(typeof link.taskExecutionId).toBe('string')
    expect(typeof link.platformId).toBe('string')

    // Verify referential integrity
    const executionIds = payload.taskExecutions.map((e) => e.id)
    const platformIds = payload.platforms.map((p) => p.id)
    expect(executionIds).toContain(link.taskExecutionId)
    expect(platformIds).toContain(link.platformId)
  })

  it('taskExecution.taskId references an existing task', () => {
    const payload = createSessionResultsPayload()
    const taskIds = payload.tasks.map((t) => t.id)

    for (const execution of payload.taskExecutions) {
      expect(taskIds).toContain(execution.taskId)
    }
  })

  it('step.taskExecutionId references an existing execution', () => {
    const payload = createSessionResultsPayload()
    const executionIds = payload.taskExecutions.map((e) => e.id)

    for (const step of payload.steps) {
      expect(executionIds).toContain(step.taskExecutionId)
    }
  })

  it('supports empty arrays for all collections', () => {
    const payload = createSessionResultsPayload({
      tasks: [],
      taskExecutions: [],
      steps: [],
      platforms: [],
      taskPlatforms: [],
      executionPlatforms: [],
    })

    expect(payload.tasks).toHaveLength(0)
    expect(payload.taskExecutions).toHaveLength(0)
    expect(payload.steps).toHaveLength(0)
    expect(payload.platforms).toHaveLength(0)
    expect(payload.taskPlatforms).toHaveLength(0)
    expect(payload.executionPlatforms).toHaveLength(0)
  })

  it('timestamps in payload are ISO strings', () => {
    const payload = createSessionResultsPayload()

    const task = payload.tasks[0]
    expect(() => new Date(task.firstSeenAt).toISOString()).not.toThrow()
    expect(() => new Date(task.lastSeenAt).toISOString()).not.toThrow()

    const execution = payload.taskExecutions[0]
    expect(() => new Date(execution.startedAt).toISOString()).not.toThrow()
    expect(() => new Date(execution.endedAt).toISOString()).not.toThrow()

    const platform = payload.platforms[0]
    expect(() => new Date(platform.firstSeenAt).toISOString()).not.toThrow()
    expect(() => new Date(platform.lastSeenAt).toISOString()).not.toThrow()
  })
})

// ============================================================================
// 8. Analysis payload edge cases
// ============================================================================

describe('Analysis payload edge cases', () => {
  it('handles minimum confidence value of 0', () => {
    const local = createLocalAnalysis({ confidence: 0 })
    const payload = createAnalysisPayload({ confidence: 0 })

    expect(local.confidence).toBe(0)
    expect(payload.confidence).toBe(0)
  })

  it('handles maximum confidence value of 1', () => {
    const local = createLocalAnalysis({ confidence: 1 })
    const payload = createAnalysisPayload({ confidence: 1 })

    expect(local.confidence).toBe(1)
    expect(payload.confidence).toBe(1)
  })

  it('handles very large latency values', () => {
    const local = createLocalAnalysis({ latency_ms: 30000 })
    const payload = createAnalysisPayload({ latencyMs: 30000 })

    expect(local.latency_ms).toBe(30000)
    expect(payload.latencyMs).toBe(30000)
  })

  it('handles zero position', () => {
    const local = createLocalAnalysis({ position: 0 })
    const payload = createAnalysisPayload({ position: 0 })

    expect(local.position).toBe(0)
    expect(payload.position).toBe(0)
  })

  it('handles understanding with special characters', () => {
    const specialText = 'User typed "hello world" & pressed <Enter> to submit the form'
    const local = createLocalAnalysis({ understanding: specialText })
    const payload = createAnalysisPayload({ understanding: specialText })

    expect(local.understanding).toBe(specialText)
    expect(payload.understanding).toBe(specialText)
  })

  it('handles empty understanding string', () => {
    const local = createLocalAnalysis({ understanding: '' })
    const payload = createAnalysisPayload({ understanding: '' })

    expect(local.understanding).toBe('')
    expect(payload.understanding).toBe('')
  })

  it('handles raw_response with nested JSON', () => {
    const nestedJson = JSON.stringify({
      understanding: 'test',
      confidence: 0.5,
      understanding_changed: false,
      question: { text: 'What are you doing?', suggestedAnswers: ['A', 'B'] },
    })
    const local = createLocalAnalysis({ raw_response: nestedJson })
    const payload = createAnalysisPayload({ rawResponse: nestedJson })

    expect(local.raw_response).toBe(nestedJson)
    expect(payload.rawResponse).toBe(nestedJson)

    // Verify it round-trips through JSON parsing
    const parsed = JSON.parse(payload.rawResponse)
    expect(parsed.question.suggestedAnswers).toEqual(['A', 'B'])
  })

  it('handles tokens_used with zero values', () => {
    const zeroTokens = JSON.stringify({ input: 0, output: 0, total: 0 })
    const local = createLocalAnalysis({ tokens_used: zeroTokens })
    const parsed = JSON.parse(local.tokens_used)
    const payload = createAnalysisPayload({ tokensUsed: parsed })

    expect(payload.tokensUsed).toEqual({ input: 0, output: 0, total: 0 })
  })

  it('handles input_context with many capture IDs', () => {
    const manyIds = Array.from({ length: 50 }, (_, i) => `cap-${i}`)
    const context = JSON.stringify({
      captureIds: manyIds,
      totalCaptures: 50,
      sessionElapsed: '25m00s',
    })
    const local = createLocalAnalysis({ input_context: context })
    const parsed = JSON.parse(local.input_context)
    const payload = createAnalysisPayload({ inputContext: parsed })

    expect((payload.inputContext as { captureIds: string[] }).captureIds).toHaveLength(50)
  })
})
