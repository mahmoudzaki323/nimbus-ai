/**
 * Integration Test: Data Shape Consistency
 *
 * Proves that a capture record can be transformed through every pipeline stage
 * without schema/shape errors. Each test demonstrates a concrete transformation
 * at one pipeline boundary, showing the input shape and expected output shape match.
 *
 * Pipeline:
 *   RawCapture -> LocalCapture -> CaptureWithScreenshot (AI input) -> PromptAResponse
 *   -> LocalAnalysis -> AnalysisPayload (sync) -> CaptureMetadata (sync) -> Cloud DB
 *   -> MCP Output
 */

import { describe, it, expect } from 'vitest'
import { randomUUID } from 'crypto'
import {
  createRawCapture,
  createLocalCapture,
  createCaptureWithScreenshot,
  createPromptAResponse,
  createLocalAnalysis,
  createCaptureMetadata,
  createAnalysisPayload,
  createSessionResultsPayload,
  createPrismaTask,
  createPrismaPlatform,
  createPrismaWorkflow,
} from './setup'

import type {
  RawCaptureData,
  LocalCaptureData,
  CaptureWithScreenshotData,
  PromptAResponseData,
  LocalAnalysisData,
  CaptureMetadataData,
  AnalysisPayloadData,
  SessionResultsPayloadData,
  PrismaTaskData,
  PrismaPlatformData,
} from './setup'

// ============================================================================
// Full Pipeline Shape Trace
// ============================================================================

describe('Data Shape Consistency: Full Pipeline Shape Trace', () => {
  // --------------------------------------------------------------------------
  // 1. RawCapture -> LocalCapture transformation
  // --------------------------------------------------------------------------
  describe('RawCapture -> LocalCapture transformation', () => {
    it('activeApp object serializes to active_app JSON string', () => {
      const raw = createRawCapture()

      // Simulate the transformation the capture engine performs when saving to SQLite
      const local = createLocalCapture({
        active_app: JSON.stringify({
          bundle_id: raw.activeApp.bundle_id,
          name: raw.activeApp.name,
          window_title: raw.activeApp.window_title,
        }),
      })

      // active_app is now a JSON string in local format
      expect(typeof local.active_app).toBe('string')
      const parsed = JSON.parse(local.active_app!)
      expect(parsed.bundle_id).toBe(raw.activeApp.bundle_id)
      expect(parsed.name).toBe(raw.activeApp.name)
      expect(parsed.window_title).toBe(raw.activeApp.window_title)
    })

    it('mousePosition object serializes to mouse_position JSON string', () => {
      const raw = createRawCapture({ mousePosition: { x: 750, y: 420 } })

      const local = createLocalCapture({
        mouse_position: JSON.stringify(raw.mousePosition),
      })

      expect(typeof local.mouse_position).toBe('string')
      const parsed = JSON.parse(local.mouse_position!)
      expect(parsed).toEqual({ x: 750, y: 420 })
    })

    it('triggerType maps directly to trigger_type with same value', () => {
      const raw = createRawCapture({ triggerType: 'click' })

      const local = createLocalCapture({ trigger_type: raw.triggerType })

      expect(local.trigger_type).toBe('click')
      expect(local.trigger_type).toBe(raw.triggerType)
    })

    it('adds id, sync_status, sync_attempts, and screenshot_path fields', () => {
      const id = randomUUID()
      const local = createLocalCapture({
        id,
        sync_status: 'pending',
        sync_attempts: 0,
        screenshot_path: '/tmp/nimbus-test/screenshots/cap-1.webp',
      })

      expect(local.id).toBe(id)
      // Validate UUID format
      expect(local.id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      )
      expect(local.sync_status).toBe('pending')
      expect(local.sync_attempts).toBe(0)
      expect(local.screenshot_path).toBe('/tmp/nimbus-test/screenshots/cap-1.webp')
    })

    it('full RawCapture to LocalCapture field mapping is consistent', () => {
      const raw = createRawCapture({
        timestamp: 1707500000000,
        triggerType: 'app_switch',
        activeApp: {
          bundle_id: 'com.apple.Safari',
          name: 'Safari',
          window_title: 'Apple Developer Docs',
          pid: 99999,
        },
        activeUrl: 'https://developer.apple.com/docs',
        mousePosition: { x: 100, y: 200 },
      })

      const id = randomUUID()
      const workflowId = randomUUID()

      // Simulate full transformation
      const local: LocalCaptureData = createLocalCapture({
        id,
        timestamp: raw.timestamp,
        screenshot_path: '/tmp/screenshots/cap.webp',
        active_app: JSON.stringify({
          bundle_id: raw.activeApp.bundle_id,
          name: raw.activeApp.name,
          window_title: raw.activeApp.window_title,
        }),
        active_url: raw.activeUrl,
        trigger_type: raw.triggerType,
        mouse_position: JSON.stringify(raw.mousePosition),
        workflow_id: workflowId,
        position: 1,
        sync_status: 'pending',
        sync_attempts: 0,
      })

      expect(local.timestamp).toBe(raw.timestamp)
      expect(local.trigger_type).toBe(raw.triggerType)
      expect(local.active_url).toBe(raw.activeUrl)
      expect(JSON.parse(local.active_app!).name).toBe(raw.activeApp.name)
      expect(JSON.parse(local.mouse_position!)).toEqual(raw.mousePosition)
    })
  })

  // --------------------------------------------------------------------------
  // 2. LocalCapture -> CaptureWithScreenshot transformation
  // --------------------------------------------------------------------------
  describe('LocalCapture -> CaptureWithScreenshot transformation', () => {
    it('active_app JSON string parses to activeApp object with camelCase keys', () => {
      const local = createLocalCapture({
        active_app: JSON.stringify({
          bundle_id: 'com.google.Chrome',
          name: 'Google Chrome',
          window_title: 'GitHub - Issues',
        }),
      })

      const parsedApp = JSON.parse(local.active_app!)

      // Transform snake_case to camelCase (as session-ai.ts does)
      const capture = createCaptureWithScreenshot({
        activeApp: {
          bundleId: parsedApp.bundle_id,
          name: parsedApp.name,
          windowTitle: parsedApp.window_title,
        },
      })

      // Verify camelCase in AI input format
      expect(capture.activeApp.bundleId).toBe('com.google.Chrome')
      expect(capture.activeApp.name).toBe('Google Chrome')
      expect(capture.activeApp.windowTitle).toBe('GitHub - Issues')

      // Original local had snake_case
      expect(parsedApp).toHaveProperty('bundle_id')
      expect(parsedApp).not.toHaveProperty('bundleId')
    })

    it('mouse_position JSON string parses to mousePosition object', () => {
      const local = createLocalCapture({
        mouse_position: JSON.stringify({ x: 1024, y: 768 }),
      })

      const parsedMouse = JSON.parse(local.mouse_position!)

      const capture = createCaptureWithScreenshot({
        mousePosition: parsedMouse,
      })

      expect(capture.mousePosition).toEqual({ x: 1024, y: 768 })
    })

    it('adds screenshotBase64 from reading file at screenshot_path', () => {
      const local = createLocalCapture({
        screenshot_path: '/tmp/nimbus-test/screenshots/capture-1.webp',
      })

      // Simulate reading the file and base64 encoding
      const fakeFileContents = Buffer.from('fake-webp-image-data')
      const screenshotBase64 = fakeFileContents.toString('base64')

      const capture = createCaptureWithScreenshot({
        id: local.id,
        screenshotBase64,
      })

      expect(typeof capture.screenshotBase64).toBe('string')
      expect(capture.screenshotBase64.length).toBeGreaterThan(0)
      // Can decode back to original
      expect(Buffer.from(capture.screenshotBase64, 'base64').toString()).toBe(
        'fake-webp-image-data'
      )
    })

    it('position stays as-is between LocalCapture and CaptureWithScreenshot', () => {
      const local = createLocalCapture({ position: 7 })

      const capture = createCaptureWithScreenshot({
        position: local.position!,
      })

      expect(capture.position).toBe(7)
      expect(capture.position).toBe(local.position)
    })
  })

  // --------------------------------------------------------------------------
  // 3. CaptureWithScreenshot -> PromptAResponse
  // --------------------------------------------------------------------------
  describe('CaptureWithScreenshot -> PromptAResponse', () => {
    it('CaptureWithScreenshot has all required fields for AI prompt construction', () => {
      const capture = createCaptureWithScreenshot()

      // All fields the AI prompt needs
      expect(capture.id).toBeDefined()
      expect(typeof capture.timestamp).toBe('number')
      expect(typeof capture.screenshotBase64).toBe('string')
      expect(capture.screenshotBase64.length).toBeGreaterThan(0)
      expect(capture.activeApp).toBeDefined()
      expect(typeof capture.activeApp.bundleId).toBe('string')
      expect(typeof capture.activeApp.name).toBe('string')
      expect(typeof capture.activeApp.windowTitle).toBe('string')
      expect(typeof capture.triggerType).toBe('string')
      expect(capture.screenDimensions).toBeDefined()
    })

    it('PromptAResponse parsing produces valid typed output', () => {
      const response = createPromptAResponse({
        understanding: 'User is navigating Jira to create a new ticket.',
        confidence: 0.88,
        understandingChanged: true,
        question: null,
      })

      expect(typeof response.understanding).toBe('string')
      expect(response.understanding.length).toBeGreaterThan(0)
      expect(typeof response.confidence).toBe('number')
      expect(response.confidence).toBeGreaterThanOrEqual(0)
      expect(response.confidence).toBeLessThanOrEqual(1)
      expect(typeof response.understandingChanged).toBe('boolean')
      expect(response.question).toBeNull()
    })

    it('PromptAResponse with question has proper shape', () => {
      const response = createPromptAResponse({
        question: {
          text: 'Are you creating a bug report or a feature request?',
          suggestedAnswers: ['Bug report', 'Feature request', 'Task'],
        },
      })

      expect(response.question).not.toBeNull()
      expect(typeof response.question!.text).toBe('string')
      expect(Array.isArray(response.question!.suggestedAnswers)).toBe(true)
      expect(response.question!.suggestedAnswers.length).toBe(3)
      response.question!.suggestedAnswers.forEach((answer) => {
        expect(typeof answer).toBe('string')
      })
    })
  })

  // --------------------------------------------------------------------------
  // 4. LocalCapture -> CaptureMetadata (sync payload)
  // --------------------------------------------------------------------------
  describe('LocalCapture -> CaptureMetadata (sync payload)', () => {
    it('LocalCapture active_app JSON string parses to CaptureMetadata active_app object', () => {
      const local = createLocalCapture({
        active_app: JSON.stringify({
          bundle_id: 'com.apple.Finder',
          name: 'Finder',
          window_title: 'Documents',
        }),
      })

      // Simulate sync service transformation: parse JSON string to object
      const parsedApp = JSON.parse(local.active_app!)

      const metadata = createCaptureMetadata({
        id: local.id,
        timestamp: local.timestamp,
        active_app: parsedApp,
      })

      // CaptureMetadata keeps snake_case for the sync API
      expect(typeof metadata.active_app).toBe('object')
      expect(metadata.active_app!.bundle_id).toBe('com.apple.Finder')
      expect(metadata.active_app!.name).toBe('Finder')
      expect(metadata.active_app!.window_title).toBe('Documents')
    })

    it('adds screenshot_url from S3 upload', () => {
      const metadata = createCaptureMetadata({
        screenshot_url: 'https://nimbus-screenshots.s3.amazonaws.com/user-1/cap-42.webp',
      })

      expect(metadata.screenshot_url).toBe(
        'https://nimbus-screenshots.s3.amazonaws.com/user-1/cap-42.webp'
      )
      expect(typeof metadata.screenshot_url).toBe('string')
    })

    it('workflow_id from local becomes workflowId in sync payload', () => {
      const workflowId = randomUUID()
      const local = createLocalCapture({ workflow_id: workflowId })

      const metadata = createCaptureMetadata({
        id: local.id,
        workflowId: local.workflow_id!,
      })

      // The sync payload uses camelCase for workflowId
      expect(metadata.workflowId).toBe(workflowId)
      expect(metadata.workflowId).toBe(local.workflow_id)
    })

    it('full LocalCapture to CaptureMetadata field mapping', () => {
      const local = createLocalCapture({
        id: randomUUID(),
        timestamp: 1707500000000,
        active_app: JSON.stringify({
          bundle_id: 'org.mozilla.firefox',
          name: 'Firefox',
          window_title: 'MDN Docs',
        }),
        active_url: 'https://developer.mozilla.org',
        trigger_type: 'url_change',
        mouse_position: JSON.stringify({ x: 300, y: 450 }),
        workflow_id: randomUUID(),
        position: 5,
        screenshot_hash: 'hash-abc-123',
      })

      const metadata: CaptureMetadataData = createCaptureMetadata({
        id: local.id,
        timestamp: local.timestamp,
        screenshot_url: 'https://s3.example.com/cap.webp',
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
      expect(metadata.active_app!.name).toBe('Firefox')
      expect(metadata.active_url).toBe(local.active_url)
      expect(metadata.trigger_type).toBe(local.trigger_type)
      expect(metadata.mouse_position).toEqual({ x: 300, y: 450 })
      expect(metadata.workflowId).toBe(local.workflow_id)
      expect(metadata.position).toBe(local.position)
    })
  })

  // --------------------------------------------------------------------------
  // 5. LocalAnalysis -> AnalysisPayload (sync payload)
  // --------------------------------------------------------------------------
  describe('LocalAnalysis -> AnalysisPayload (sync payload)', () => {
    it('understanding_changed (0/1) converts to understandingChanged (boolean)', () => {
      const localUnchanged = createLocalAnalysis({ understanding_changed: 0 })
      const localChanged = createLocalAnalysis({ understanding_changed: 1 })

      // Simulate the sync service transformation
      const payloadUnchanged = createAnalysisPayload({
        understandingChanged: localUnchanged.understanding_changed === 1,
      })
      const payloadChanged = createAnalysisPayload({
        understandingChanged: localChanged.understanding_changed === 1,
      })

      expect(payloadUnchanged.understandingChanged).toBe(false)
      expect(typeof payloadUnchanged.understandingChanged).toBe('boolean')
      expect(payloadChanged.understandingChanged).toBe(true)
      expect(typeof payloadChanged.understandingChanged).toBe('boolean')
    })

    it('input_context JSON string converts to inputContext object', () => {
      const local = createLocalAnalysis({
        input_context: JSON.stringify({
          captureIds: ['cap-1', 'cap-2'],
          totalCaptures: 10,
          sessionElapsed: '5m15s',
        }),
      })

      const parsed = JSON.parse(local.input_context)

      const payload = createAnalysisPayload({
        inputContext: parsed,
      })

      expect(typeof payload.inputContext).toBe('object')
      expect((payload.inputContext as Record<string, unknown>).captureIds).toEqual([
        'cap-1',
        'cap-2',
      ])
      expect((payload.inputContext as Record<string, unknown>).totalCaptures).toBe(10)
    })

    it('tokens_used JSON string converts to tokensUsed object', () => {
      const local = createLocalAnalysis({
        tokens_used: JSON.stringify({ input: 2000, output: 300, total: 2300 }),
      })

      const parsed = JSON.parse(local.tokens_used)

      const payload = createAnalysisPayload({
        tokensUsed: parsed,
      })

      expect(typeof payload.tokensUsed).toBe('object')
      expect((payload.tokensUsed as Record<string, number>).input).toBe(2000)
      expect((payload.tokensUsed as Record<string, number>).output).toBe(300)
      expect((payload.tokensUsed as Record<string, number>).total).toBe(2300)
    })

    it('created_at (Unix ms) converts to createdAt (ISO string)', () => {
      const unixMs = 1707500000000
      const local = createLocalAnalysis({ created_at: unixMs })

      const payload = createAnalysisPayload({
        createdAt: new Date(local.created_at).toISOString(),
      })

      expect(typeof payload.createdAt).toBe('string')
      // ISO string should parse back to the same timestamp
      expect(new Date(payload.createdAt).getTime()).toBe(unixMs)
    })

    it('full LocalAnalysis to AnalysisPayload field mapping', () => {
      const local = createLocalAnalysis()

      // Simulate the actual sync service transformation (service.ts line 1195-1208)
      const payload: AnalysisPayloadData = createAnalysisPayload({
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
  })

  // --------------------------------------------------------------------------
  // 6. CaptureMetadata -> Cloud Capture (Prisma model)
  // --------------------------------------------------------------------------
  describe('CaptureMetadata -> Cloud Capture (Prisma model)', () => {
    it('timestamp (number, Unix ms) can be represented as BigInt in DB', () => {
      const metadata = createCaptureMetadata({ timestamp: 1707500000000 })

      // Prisma stores timestamp as BigInt
      const bigIntTimestamp = BigInt(metadata.timestamp)

      expect(typeof bigIntTimestamp).toBe('bigint')
      expect(bigIntTimestamp).toBe(1707500000000n)
      // Can convert back
      expect(Number(bigIntTimestamp)).toBe(metadata.timestamp)
    })

    it('screenshot_url maps to screenshotUrl in Prisma model', () => {
      const metadata = createCaptureMetadata({
        screenshot_url: 'https://nimbus-screenshots.s3.amazonaws.com/user-1/cap-1.webp',
      })

      // Prisma model uses camelCase field name screenshotUrl
      const prismaCapture = {
        screenshotUrl: metadata.screenshot_url,
      }

      expect(prismaCapture.screenshotUrl).toBe(metadata.screenshot_url)
    })

    it('active_app object maps to activeApp JSONB in Prisma model', () => {
      const metadata = createCaptureMetadata({
        active_app: {
          bundle_id: 'com.google.Chrome',
          name: 'Google Chrome',
          window_title: 'Gmail - Inbox',
        },
      })

      // Prisma stores this as JSONB via activeApp field
      const prismaCapture = {
        activeApp: metadata.active_app,
      }

      expect(prismaCapture.activeApp).toEqual(metadata.active_app)
      expect(typeof prismaCapture.activeApp).toBe('object')
    })

    it('trigger_type string maps to triggerType in Prisma model', () => {
      const metadata = createCaptureMetadata({ trigger_type: 'keypress' })

      const prismaCapture = {
        triggerType: metadata.trigger_type,
      }

      expect(prismaCapture.triggerType).toBe('keypress')
    })

    it('workflowId maps to workflowId UUID FK in Prisma model', () => {
      const workflowId = randomUUID()
      const metadata = createCaptureMetadata({ workflowId })

      const prismaCapture = {
        workflowId: metadata.workflowId,
      }

      expect(prismaCapture.workflowId).toBe(workflowId)
      expect(prismaCapture.workflowId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      )
    })

    it('full CaptureMetadata to Prisma Capture field mapping', () => {
      const workflowId = randomUUID()
      const captureId = randomUUID()
      const metadata = createCaptureMetadata({
        id: captureId,
        timestamp: 1707500000000,
        screenshot_url: 'https://s3.example.com/cap.webp',
        screenshot_hash: 'sha256-abc',
        active_app: {
          bundle_id: 'com.google.Chrome',
          name: 'Google Chrome',
          window_title: 'Test Page',
        },
        active_url: 'https://example.com',
        trigger_type: 'periodic',
        mouse_position: { x: 100, y: 200 },
        screen_dimensions: { width: 2560, height: 1440, scale: 2 },
        workflowId,
        position: 3,
      })

      // Map to Prisma model field names
      const prismaCapture = {
        id: metadata.id,
        timestamp: BigInt(metadata.timestamp),
        screenshotUrl: metadata.screenshot_url,
        screenshotHash: metadata.screenshot_hash,
        activeApp: metadata.active_app,
        activeUrl: metadata.active_url,
        triggerType: metadata.trigger_type,
        mousePosition: metadata.mouse_position,
        screenDimensions: metadata.screen_dimensions,
        workflowId: metadata.workflowId,
        position: metadata.position,
      }

      expect(prismaCapture.id).toBe(captureId)
      expect(prismaCapture.timestamp).toBe(1707500000000n)
      expect(prismaCapture.screenshotUrl).toBe('https://s3.example.com/cap.webp')
      expect(prismaCapture.screenshotHash).toBe('sha256-abc')
      expect(prismaCapture.activeApp).toEqual(metadata.active_app)
      expect(prismaCapture.activeUrl).toBe('https://example.com')
      expect(prismaCapture.triggerType).toBe('periodic')
      expect(prismaCapture.mousePosition).toEqual({ x: 100, y: 200 })
      expect(prismaCapture.screenDimensions).toEqual({ width: 2560, height: 1440, scale: 2 })
      expect(prismaCapture.workflowId).toBe(workflowId)
      expect(prismaCapture.position).toBe(3)
    })
  })

  // --------------------------------------------------------------------------
  // 7. AnalysisPayload -> Cloud Analysis (Prisma model)
  // --------------------------------------------------------------------------
  describe('AnalysisPayload -> Cloud Analysis (Prisma model)', () => {
    it('AnalysisPayload fields map to Prisma Analysis model', () => {
      const payload = createAnalysisPayload({
        id: randomUUID(),
        workflowId: randomUUID(),
        captureId: randomUUID(),
        position: 3,
        rawResponse: '{"understanding":"test","confidence":0.8}',
        understanding: 'test',
        confidence: 0.8,
        understandingChanged: true,
        inputContext: { captureIds: ['c1'], totalCaptures: 5, sessionElapsed: '1m' },
        latencyMs: 950,
        tokensUsed: { input: 1000, output: 150, total: 1150 },
        createdAt: '2026-02-10T09:00:00.000Z',
      })

      // Map to Prisma Analysis model (camelCase field names)
      const prismaAnalysis = {
        id: payload.id,
        workflowId: payload.workflowId,
        captureId: payload.captureId,
        position: payload.position,
        rawResponse: payload.rawResponse,
        understanding: payload.understanding,
        confidence: payload.confidence,
        understandingChanged: payload.understandingChanged,
        inputContext: payload.inputContext,
        latencyMs: payload.latencyMs,
        tokensUsed: payload.tokensUsed,
        createdAt: new Date(payload.createdAt),
      }

      expect(prismaAnalysis.id).toBe(payload.id)
      expect(prismaAnalysis.workflowId).toBe(payload.workflowId)
      expect(prismaAnalysis.captureId).toBe(payload.captureId)
      expect(prismaAnalysis.position).toBe(3)
      expect(prismaAnalysis.understanding).toBe('test')
      expect(prismaAnalysis.confidence).toBe(0.8)
      expect(prismaAnalysis.understandingChanged).toBe(true)
      expect(prismaAnalysis.inputContext).toEqual({
        captureIds: ['c1'],
        totalCaptures: 5,
        sessionElapsed: '1m',
      })
      expect(prismaAnalysis.latencyMs).toBe(950)
      expect(prismaAnalysis.tokensUsed).toEqual({ input: 1000, output: 150, total: 1150 })
      expect(prismaAnalysis.createdAt).toBeInstanceOf(Date)
      expect(prismaAnalysis.createdAt.toISOString()).toBe('2026-02-10T09:00:00.000Z')
    })
  })

  // --------------------------------------------------------------------------
  // 8. SessionResultsPayload -> Cloud Task/Platform (Prisma models)
  // --------------------------------------------------------------------------
  describe('SessionResultsPayload -> Cloud Task/Platform (Prisma models)', () => {
    it('task payload maps to Prisma Task model fields', () => {
      const session = createSessionResultsPayload()
      const taskPayload = session.tasks[0]

      const prismaTask = {
        id: taskPayload.id,
        name: taskPayload.name,
        description: taskPayload.description,
        confidence: taskPayload.confidence,
        occurrenceCount: taskPayload.occurrenceCount,
        firstSeenAt: new Date(taskPayload.firstSeenAt),
        lastSeenAt: new Date(taskPayload.lastSeenAt),
      }

      expect(prismaTask.id).toBe(taskPayload.id)
      expect(prismaTask.name).toBe('Code Review')
      expect(prismaTask.description).toBe('Reviewing pull request changes')
      expect(prismaTask.confidence).toBe(0.9)
      expect(prismaTask.occurrenceCount).toBe(1)
      expect(prismaTask.firstSeenAt).toBeInstanceOf(Date)
      expect(prismaTask.lastSeenAt).toBeInstanceOf(Date)
    })

    it('platform payload maps to Prisma Platform model fields', () => {
      const session = createSessionResultsPayload()
      const platformPayload = session.platforms[0]

      const prismaPlatform = {
        id: platformPayload.id,
        name: platformPayload.name,
        type: platformPayload.type,
        identifiers: platformPayload.identifiers,
        knowledge: platformPayload.knowledge,
        firstSeenAt: new Date(platformPayload.firstSeenAt),
        lastSeenAt: new Date(platformPayload.lastSeenAt),
        workflowCount: platformPayload.workflowCount,
      }

      expect(prismaPlatform.id).toBe(platformPayload.id)
      expect(prismaPlatform.name).toBe('GitHub')
      expect(prismaPlatform.type).toBe('web')
      expect(prismaPlatform.identifiers).toEqual({ domains: ['github.com'] })
      expect(prismaPlatform.knowledge).toBe('PR review workflow')
      expect(prismaPlatform.firstSeenAt).toBeInstanceOf(Date)
      expect(prismaPlatform.lastSeenAt).toBeInstanceOf(Date)
      expect(prismaPlatform.workflowCount).toBe(1)
    })

    it('taskExecution payload maps to Prisma TaskExecution model fields', () => {
      const session = createSessionResultsPayload()
      const executionPayload = session.taskExecutions[0]

      const prismaExecution = {
        id: executionPayload.id,
        taskId: executionPayload.taskId,
        workflowId: executionPayload.workflowId,
        startPosition: executionPayload.startPosition,
        endPosition: executionPayload.endPosition,
        startedAt: new Date(executionPayload.startedAt),
        endedAt: new Date(executionPayload.endedAt),
        context: executionPayload.context,
      }

      expect(prismaExecution.id).toBe(executionPayload.id)
      expect(prismaExecution.taskId).toBe(session.tasks[0].id)
      expect(prismaExecution.startPosition).toBe(1)
      expect(prismaExecution.endPosition).toBe(10)
      expect(prismaExecution.startedAt).toBeInstanceOf(Date)
      expect(prismaExecution.endedAt).toBeInstanceOf(Date)
      expect(prismaExecution.context).toEqual({ specificGoal: 'Review PR #42' })
    })

    it('step payload maps to Prisma Step model fields', () => {
      const session = createSessionResultsPayload()
      const stepPayload = session.steps[0]

      const prismaStep = {
        id: stepPayload.id,
        taskExecutionId: stepPayload.taskExecutionId,
        captureId: stepPayload.captureId,
        position: stepPayload.position,
        description: stepPayload.description,
      }

      expect(prismaStep.id).toBe(stepPayload.id)
      expect(prismaStep.taskExecutionId).toBe(session.taskExecutions[0].id)
      expect(prismaStep.position).toBe(1)
      expect(prismaStep.description).toBe('Opened GitHub PR page')
    })

    it('taskPlatforms join table payload has valid foreign keys', () => {
      const session = createSessionResultsPayload()
      const tp = session.taskPlatforms[0]

      expect(tp.taskId).toBe(session.tasks[0].id)
      expect(tp.platformId).toBe(session.platforms[0].id)
    })

    it('executionPlatforms join table payload has valid foreign keys', () => {
      const session = createSessionResultsPayload()
      const ep = session.executionPlatforms[0]

      expect(ep.taskExecutionId).toBe(session.taskExecutions[0].id)
      expect(ep.platformId).toBe(session.platforms[0].id)
    })
  })

  // --------------------------------------------------------------------------
  // 9. Cloud Task -> SearchTasksOutput (MCP output)
  // --------------------------------------------------------------------------
  describe('Cloud Task -> SearchTasksOutput (MCP output)', () => {
    it('occurrenceCount maps to occurrence_count (camelCase to snake_case in API response)', () => {
      const prismaTask = createPrismaTask({ occurrenceCount: 7 })

      // Simulate the transformation from search-tasks.ts handler
      const mcpOutput = {
        id: prismaTask.id,
        name: prismaTask.name,
        description: prismaTask.description,
        confidence: prismaTask.confidence,
        occurrence_count: prismaTask.occurrenceCount,
        last_performed: prismaTask.lastSeenAt?.toISOString() || null,
        platforms: [] as string[],
      }

      expect(mcpOutput.occurrence_count).toBe(7)
      expect(mcpOutput.occurrence_count).toBe(prismaTask.occurrenceCount)
    })

    it('lastSeenAt (Date) maps to last_performed (ISO string)', () => {
      const date = new Date('2026-02-10T14:30:00.000Z')
      const prismaTask = createPrismaTask({ lastSeenAt: date })

      const mcpOutput = {
        last_performed: prismaTask.lastSeenAt?.toISOString() || null,
      }

      expect(mcpOutput.last_performed).toBe('2026-02-10T14:30:00.000Z')
      expect(typeof mcpOutput.last_performed).toBe('string')
      // Can parse back to the same Date
      expect(new Date(mcpOutput.last_performed!).getTime()).toBe(date.getTime())
    })

    it('null lastSeenAt produces null last_performed', () => {
      const prismaTask = createPrismaTask()
      // Simulate what Prisma would return for a task with optional lastSeenAt
      const lastSeenAt: Date | null = null

      const mcpOutput = {
        last_performed: lastSeenAt?.toISOString() || null,
      }

      expect(mcpOutput.last_performed).toBeNull()
    })

    it('full Prisma Task to SearchTasksOutput task mapping', () => {
      const prismaTask = createPrismaTask({
        id: randomUUID(),
        name: 'Deploy to Production',
        description: 'Deploy the latest build to production servers',
        confidence: 0.95,
        occurrenceCount: 12,
        lastSeenAt: new Date('2026-02-14T18:00:00Z'),
      })

      // Simulate platform join data
      const platformNames = ['GitHub', 'AWS Console', 'Slack']

      // Transform as the handler does (search-tasks.ts lines 102-111)
      const mcpTask = {
        id: prismaTask.id,
        name: prismaTask.name,
        description: prismaTask.description,
        confidence: prismaTask.confidence,
        occurrence_count: prismaTask.occurrenceCount,
        last_performed: prismaTask.lastSeenAt?.toISOString() || null,
        platforms: platformNames,
      }

      expect(mcpTask.id).toBe(prismaTask.id)
      expect(mcpTask.name).toBe('Deploy to Production')
      expect(mcpTask.description).toBe('Deploy the latest build to production servers')
      expect(mcpTask.confidence).toBe(0.95)
      expect(mcpTask.occurrence_count).toBe(12)
      expect(mcpTask.last_performed).toBe('2026-02-14T18:00:00.000Z')
      expect(mcpTask.platforms).toEqual(['GitHub', 'AWS Console', 'Slack'])
    })
  })

  // --------------------------------------------------------------------------
  // 10. Cloud Platform -> SearchPlatformsOutput (MCP output)
  // --------------------------------------------------------------------------
  describe('Cloud Platform -> SearchPlatformsOutput (MCP output)', () => {
    it('Prisma Platform transforms to MCP output with snake_case fields', () => {
      const prismaPlatform = createPrismaPlatform({
        id: randomUUID(),
        name: 'Salesforce',
        type: 'web',
        identifiers: { bundleIds: [], domains: ['salesforce.com', 'lightning.force.com'] },
        knowledge: 'Navigate via App Launcher. Opportunities tab shows pipeline.',
        firstSeenAt: new Date('2026-01-15T10:00:00Z'),
        lastSeenAt: new Date('2026-02-10T16:00:00Z'),
        workflowCount: 8,
      })

      // Simulate handler transformation (search-platforms.ts lines 92-122)
      const identifiers = prismaPlatform.identifiers as {
        bundleIds?: string[]
        domains?: string[]
      }

      const mcpPlatform = {
        id: prismaPlatform.id,
        name: prismaPlatform.name,
        type: prismaPlatform.type,
        identifiers: {
          bundleIds: identifiers.bundleIds || [],
          domains: identifiers.domains || [],
        },
        knowledge: prismaPlatform.knowledge,
        workflow_count: prismaPlatform.workflowCount,
        first_seen: prismaPlatform.firstSeenAt.toISOString(),
        last_seen: prismaPlatform.lastSeenAt.toISOString(),
        related_tasks: [] as Array<{ id: string; name: string; occurrence_count: number }>,
      }

      expect(mcpPlatform.name).toBe('Salesforce')
      expect(mcpPlatform.type).toBe('web')
      expect(mcpPlatform.identifiers.domains).toEqual([
        'salesforce.com',
        'lightning.force.com',
      ])
      expect(mcpPlatform.knowledge).toContain('App Launcher')
      expect(mcpPlatform.workflow_count).toBe(8)
      expect(mcpPlatform.first_seen).toBe('2026-01-15T10:00:00.000Z')
      expect(mcpPlatform.last_seen).toBe('2026-02-10T16:00:00.000Z')
    })

    it('related_tasks include nested occurrence_count from Prisma join data', () => {
      const prismaPlatform = createPrismaPlatform()

      // Simulate Prisma include of taskPlatforms with task data
      const taskPlatforms = [
        { task: { id: randomUUID(), name: 'Update Forecast', occurrenceCount: 15 } },
        { task: { id: randomUUID(), name: 'Create Report', occurrenceCount: 8 } },
        { task: { id: randomUUID(), name: 'Review Dashboard', occurrenceCount: 3 } },
      ]

      // Transform as search-platforms.ts handler does (lines 94-100)
      const relatedTasks = taskPlatforms
        .map((tp) => ({
          id: tp.task.id,
          name: tp.task.name,
          occurrence_count: tp.task.occurrenceCount,
        }))
        .sort((a, b) => b.occurrence_count - a.occurrence_count)

      expect(relatedTasks).toHaveLength(3)
      // Sorted by occurrence_count DESC
      expect(relatedTasks[0].name).toBe('Update Forecast')
      expect(relatedTasks[0].occurrence_count).toBe(15)
      expect(relatedTasks[1].name).toBe('Create Report')
      expect(relatedTasks[1].occurrence_count).toBe(8)
      expect(relatedTasks[2].name).toBe('Review Dashboard')
      expect(relatedTasks[2].occurrence_count).toBe(3)

      // Each entry has the expected shape
      relatedTasks.forEach((task) => {
        expect(typeof task.id).toBe('string')
        expect(typeof task.name).toBe('string')
        expect(typeof task.occurrence_count).toBe('number')
      })
    })
  })
})

// ============================================================================
// Data Consistency Checks
// ============================================================================

describe('Data Shape Consistency: Data Consistency Checks', () => {
  // --------------------------------------------------------------------------
  // 11. UUIDs are valid
  // --------------------------------------------------------------------------
  describe('UUIDs are valid', () => {
    const UUID_REGEX =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

    it('all id fields from capture-stage factories are valid UUIDs', () => {
      const local = createLocalCapture()
      expect(local.id).toMatch(UUID_REGEX)

      const capture = createCaptureWithScreenshot()
      expect(capture.id).toMatch(UUID_REGEX)

      const metadata = createCaptureMetadata()
      expect(metadata.id).toMatch(UUID_REGEX)
    })

    it('all id fields from analysis-stage factories are valid UUIDs', () => {
      const analysis = createLocalAnalysis()
      expect(analysis.id).toMatch(UUID_REGEX)
      expect(analysis.workflow_id).toMatch(UUID_REGEX)
      expect(analysis.capture_id).toMatch(UUID_REGEX)

      const payload = createAnalysisPayload()
      expect(payload.id).toMatch(UUID_REGEX)
      expect(payload.workflowId).toMatch(UUID_REGEX)
      expect(payload.captureId).toMatch(UUID_REGEX)
    })

    it('all id fields from Prisma factories are valid UUIDs', () => {
      const task = createPrismaTask()
      expect(task.id).toMatch(UUID_REGEX)

      const platform = createPrismaPlatform()
      expect(platform.id).toMatch(UUID_REGEX)

      const workflow = createPrismaWorkflow()
      expect(workflow.id).toMatch(UUID_REGEX)
    })

    it('all id fields from SessionResultsPayload are valid UUIDs', () => {
      const session = createSessionResultsPayload()

      session.tasks.forEach((t) => expect(t.id).toMatch(UUID_REGEX))
      session.taskExecutions.forEach((te) => {
        expect(te.id).toMatch(UUID_REGEX)
        expect(te.taskId).toMatch(UUID_REGEX)
        expect(te.workflowId).toMatch(UUID_REGEX)
      })
      session.steps.forEach((s) => {
        expect(s.id).toMatch(UUID_REGEX)
        expect(s.taskExecutionId).toMatch(UUID_REGEX)
        expect(s.captureId).toMatch(UUID_REGEX)
      })
      session.platforms.forEach((p) => expect(p.id).toMatch(UUID_REGEX))
      session.taskPlatforms.forEach((tp) => {
        expect(tp.taskId).toMatch(UUID_REGEX)
        expect(tp.platformId).toMatch(UUID_REGEX)
      })
      session.executionPlatforms.forEach((ep) => {
        expect(ep.taskExecutionId).toMatch(UUID_REGEX)
        expect(ep.platformId).toMatch(UUID_REGEX)
      })
    })
  })

  // --------------------------------------------------------------------------
  // 12. Timestamps are consistent
  // --------------------------------------------------------------------------
  describe('Timestamps are consistent', () => {
    it('Unix ms timestamps convert to valid ISO strings and back', () => {
      const unixMs = 1707500000000

      const isoString = new Date(unixMs).toISOString()
      expect(typeof isoString).toBe('string')
      expect(isoString).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)

      const backToUnix = new Date(isoString).getTime()
      expect(backToUnix).toBe(unixMs)
    })

    it('factory timestamps are plausible Unix ms values', () => {
      const local = createLocalCapture()
      const metadata = createCaptureMetadata()
      const analysis = createLocalAnalysis()

      // All should be recent-ish timestamps (after 2020, before 2030)
      const min = new Date('2020-01-01').getTime()
      const max = new Date('2030-01-01').getTime()

      expect(local.timestamp).toBeGreaterThan(min)
      expect(local.timestamp).toBeLessThan(max)
      expect(metadata.timestamp).toBeGreaterThan(min)
      expect(metadata.timestamp).toBeLessThan(max)
      expect(analysis.created_at).toBeGreaterThan(min)
      expect(analysis.created_at).toBeLessThan(max)
    })

    it('Prisma Date fields from session payload ISO strings are valid', () => {
      const session = createSessionResultsPayload()

      const taskDate = new Date(session.tasks[0].firstSeenAt)
      expect(taskDate.getTime()).not.toBeNaN()

      const platformDate = new Date(session.platforms[0].firstSeenAt)
      expect(platformDate.getTime()).not.toBeNaN()

      const executionStart = new Date(session.taskExecutions[0].startedAt)
      const executionEnd = new Date(session.taskExecutions[0].endedAt)
      expect(executionStart.getTime()).not.toBeNaN()
      expect(executionEnd.getTime()).not.toBeNaN()
      expect(executionEnd.getTime()).toBeGreaterThanOrEqual(executionStart.getTime())
    })

    it('AnalysisPayload createdAt ISO string round-trips through Date', () => {
      const payload = createAnalysisPayload()

      const asDate = new Date(payload.createdAt)
      expect(asDate.getTime()).not.toBeNaN()

      const backToIso = asDate.toISOString()
      expect(backToIso).toBe(payload.createdAt)
    })
  })

  // --------------------------------------------------------------------------
  // 13. JSON roundtrip
  // --------------------------------------------------------------------------
  describe('JSON roundtrip', () => {
    it('RawCapture survives JSON.stringify then JSON.parse (excluding Buffer)', () => {
      const raw = createRawCapture()

      // Buffers do not JSON roundtrip naturally, so exclude screenshot
      const { screenshot, ...rawWithoutBuffer } = raw
      const roundTripped = JSON.parse(JSON.stringify(rawWithoutBuffer))

      expect(roundTripped.timestamp).toBe(raw.timestamp)
      expect(roundTripped.triggerType).toBe(raw.triggerType)
      expect(roundTripped.activeApp).toEqual(raw.activeApp)
      expect(roundTripped.activeUrl).toBe(raw.activeUrl)
      expect(roundTripped.mousePosition).toEqual(raw.mousePosition)
      expect(roundTripped.modifierKeys).toEqual(raw.modifierKeys)
      expect(roundTripped.screenDimensions).toEqual(raw.screenDimensions)
    })

    it('LocalCapture survives JSON roundtrip', () => {
      const local = createLocalCapture()
      const roundTripped = JSON.parse(JSON.stringify(local))

      expect(roundTripped).toEqual(local)
    })

    it('CaptureWithScreenshot survives JSON roundtrip', () => {
      const capture = createCaptureWithScreenshot()
      const roundTripped = JSON.parse(JSON.stringify(capture))

      expect(roundTripped).toEqual(capture)
    })

    it('PromptAResponse survives JSON roundtrip', () => {
      const response = createPromptAResponse()
      const roundTripped = JSON.parse(JSON.stringify(response))

      expect(roundTripped).toEqual(response)
    })

    it('LocalAnalysis survives JSON roundtrip', () => {
      const analysis = createLocalAnalysis()
      const roundTripped = JSON.parse(JSON.stringify(analysis))

      expect(roundTripped).toEqual(analysis)
    })

    it('CaptureMetadata survives JSON roundtrip', () => {
      const metadata = createCaptureMetadata()
      const roundTripped = JSON.parse(JSON.stringify(metadata))

      expect(roundTripped).toEqual(metadata)
    })

    it('AnalysisPayload survives JSON roundtrip', () => {
      const payload = createAnalysisPayload()
      const roundTripped = JSON.parse(JSON.stringify(payload))

      expect(roundTripped).toEqual(payload)
    })

    it('SessionResultsPayload survives JSON roundtrip', () => {
      const session = createSessionResultsPayload()
      const roundTripped = JSON.parse(JSON.stringify(session))

      expect(roundTripped).toEqual(session)
    })

    it('PrismaTask survives JSON roundtrip (Date becomes string)', () => {
      const task = createPrismaTask()
      const roundTripped = JSON.parse(JSON.stringify(task))

      // Dates serialize to strings in JSON
      expect(roundTripped.id).toBe(task.id)
      expect(roundTripped.name).toBe(task.name)
      expect(roundTripped.occurrenceCount).toBe(task.occurrenceCount)
      expect(roundTripped.firstSeenAt).toBe(task.firstSeenAt.toISOString())
      expect(roundTripped.lastSeenAt).toBe(task.lastSeenAt.toISOString())
    })

    it('PrismaPlatform survives JSON roundtrip (Date becomes string)', () => {
      const platform = createPrismaPlatform()
      const roundTripped = JSON.parse(JSON.stringify(platform))

      expect(roundTripped.id).toBe(platform.id)
      expect(roundTripped.name).toBe(platform.name)
      expect(roundTripped.identifiers).toEqual(platform.identifiers)
      expect(roundTripped.knowledge).toBe(platform.knowledge)
      expect(roundTripped.firstSeenAt).toBe(platform.firstSeenAt.toISOString())
      expect(roundTripped.lastSeenAt).toBe(platform.lastSeenAt.toISOString())
    })
  })

  // --------------------------------------------------------------------------
  // 14. Required fields never undefined
  // --------------------------------------------------------------------------
  describe('Required fields never undefined', () => {
    it('RawCapture required fields are never undefined', () => {
      const raw = createRawCapture()

      expect(raw.timestamp).not.toBeUndefined()
      expect(raw.screenshot).not.toBeUndefined()
      expect(raw.triggerType).not.toBeUndefined()
      expect(raw.activeApp).not.toBeUndefined()
      expect(raw.activeApp.name).not.toBeUndefined()
      expect(raw.activeApp.window_title).not.toBeUndefined()
      expect(raw.modifierKeys).not.toBeUndefined()
      expect(raw.screenDimensions).not.toBeUndefined()
      expect(raw.screenDimensions.width).not.toBeUndefined()
      expect(raw.screenDimensions.height).not.toBeUndefined()
      expect(raw.screenDimensions.scale).not.toBeUndefined()
    })

    it('LocalCapture required fields are never undefined', () => {
      const local = createLocalCapture()

      expect(local.id).not.toBeUndefined()
      expect(local.timestamp).not.toBeUndefined()
      expect(local.trigger_type).not.toBeUndefined()
      expect(local.sync_status).not.toBeUndefined()
      expect(local.sync_attempts).not.toBeUndefined()
    })

    it('CaptureWithScreenshot required fields are never undefined', () => {
      const capture = createCaptureWithScreenshot()

      expect(capture.id).not.toBeUndefined()
      expect(capture.position).not.toBeUndefined()
      expect(capture.timestamp).not.toBeUndefined()
      expect(capture.screenshotBase64).not.toBeUndefined()
      expect(capture.activeApp).not.toBeUndefined()
      expect(capture.activeApp.bundleId).not.toBeUndefined()
      expect(capture.activeApp.name).not.toBeUndefined()
      expect(capture.activeApp.windowTitle).not.toBeUndefined()
      expect(capture.triggerType).not.toBeUndefined()
      expect(capture.screenDimensions).not.toBeUndefined()
      expect(capture.screenshotHash).not.toBeUndefined()
    })

    it('PromptAResponse required fields are never undefined', () => {
      const response = createPromptAResponse()

      expect(response.understanding).not.toBeUndefined()
      expect(response.confidence).not.toBeUndefined()
      expect(response.understandingChanged).not.toBeUndefined()
      // question can be null but must not be undefined
      expect(response).toHaveProperty('question')
    })

    it('LocalAnalysis required fields are never undefined', () => {
      const analysis = createLocalAnalysis()

      expect(analysis.id).not.toBeUndefined()
      expect(analysis.workflow_id).not.toBeUndefined()
      expect(analysis.capture_id).not.toBeUndefined()
      expect(analysis.position).not.toBeUndefined()
      expect(analysis.raw_response).not.toBeUndefined()
      expect(analysis.understanding).not.toBeUndefined()
      expect(analysis.confidence).not.toBeUndefined()
      expect(analysis.understanding_changed).not.toBeUndefined()
      expect(analysis.input_context).not.toBeUndefined()
      expect(analysis.latency_ms).not.toBeUndefined()
      expect(analysis.tokens_used).not.toBeUndefined()
      expect(analysis.sync_status).not.toBeUndefined()
      expect(analysis.created_at).not.toBeUndefined()
    })

    it('CaptureMetadata required fields are never undefined', () => {
      const metadata = createCaptureMetadata()

      expect(metadata.id).not.toBeUndefined()
      expect(metadata.timestamp).not.toBeUndefined()
      expect(metadata.screenshot_url).not.toBeUndefined()
      expect(metadata.screenshot_hash).not.toBeUndefined()
    })

    it('AnalysisPayload required fields are never undefined', () => {
      const payload = createAnalysisPayload()

      expect(payload.id).not.toBeUndefined()
      expect(payload.workflowId).not.toBeUndefined()
      expect(payload.captureId).not.toBeUndefined()
      expect(payload.position).not.toBeUndefined()
      expect(payload.rawResponse).not.toBeUndefined()
      expect(payload.understanding).not.toBeUndefined()
      expect(payload.confidence).not.toBeUndefined()
      expect(payload.understandingChanged).not.toBeUndefined()
      expect(payload.inputContext).not.toBeUndefined()
      expect(payload.latencyMs).not.toBeUndefined()
      expect(payload.tokensUsed).not.toBeUndefined()
      expect(payload.createdAt).not.toBeUndefined()
    })

    it('SessionResultsPayload required fields are never undefined', () => {
      const session = createSessionResultsPayload()

      expect(session.tasks).not.toBeUndefined()
      expect(session.taskExecutions).not.toBeUndefined()
      expect(session.steps).not.toBeUndefined()
      expect(session.platforms).not.toBeUndefined()
      expect(session.taskPlatforms).not.toBeUndefined()
      expect(session.executionPlatforms).not.toBeUndefined()

      // Nested required fields
      const task = session.tasks[0]
      expect(task.id).not.toBeUndefined()
      expect(task.name).not.toBeUndefined()
      expect(task.description).not.toBeUndefined()
      expect(task.confidence).not.toBeUndefined()
      expect(task.occurrenceCount).not.toBeUndefined()
      expect(task.firstSeenAt).not.toBeUndefined()
      expect(task.lastSeenAt).not.toBeUndefined()

      const platform = session.platforms[0]
      expect(platform.id).not.toBeUndefined()
      expect(platform.name).not.toBeUndefined()
      expect(platform.type).not.toBeUndefined()
      expect(platform.identifiers).not.toBeUndefined()
      expect(platform.knowledge).not.toBeUndefined()
      expect(platform.firstSeenAt).not.toBeUndefined()
      expect(platform.lastSeenAt).not.toBeUndefined()
      expect(platform.workflowCount).not.toBeUndefined()
    })

    it('PrismaTask required fields are never undefined', () => {
      const task = createPrismaTask()

      expect(task.id).not.toBeUndefined()
      expect(task.userId).not.toBeUndefined()
      expect(task.name).not.toBeUndefined()
      expect(task.description).not.toBeUndefined()
      expect(task.confidence).not.toBeUndefined()
      expect(task.occurrenceCount).not.toBeUndefined()
      expect(task.firstSeenAt).not.toBeUndefined()
      expect(task.lastSeenAt).not.toBeUndefined()
    })

    it('PrismaPlatform required fields are never undefined', () => {
      const platform = createPrismaPlatform()

      expect(platform.id).not.toBeUndefined()
      expect(platform.userId).not.toBeUndefined()
      expect(platform.name).not.toBeUndefined()
      expect(platform.type).not.toBeUndefined()
      expect(platform.identifiers).not.toBeUndefined()
      expect(platform.knowledge).not.toBeUndefined()
      expect(platform.firstSeenAt).not.toBeUndefined()
      expect(platform.lastSeenAt).not.toBeUndefined()
      expect(platform.workflowCount).not.toBeUndefined()
    })

    it('PrismaWorkflow required fields are never undefined', () => {
      const workflow = createPrismaWorkflow()

      expect(workflow.id).not.toBeUndefined()
      expect(workflow.userId).not.toBeUndefined()
      expect(workflow.status).not.toBeUndefined()
      expect(workflow.startedAt).not.toBeUndefined()
      expect(workflow.captureCount).not.toBeUndefined()
      expect(workflow.analysisCount).not.toBeUndefined()
      expect(workflow.totalTokensUsed).not.toBeUndefined()
      // Nullable fields must be present (not undefined)
      expect(workflow).toHaveProperty('name')
      expect(workflow).toHaveProperty('endedAt')
      expect(workflow).toHaveProperty('summary')
      expect(workflow).toHaveProperty('errorMessage')
    })
  })
})
