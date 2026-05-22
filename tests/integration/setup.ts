/**
 * Integration Test Setup & Seed Data Helpers
 *
 * Provides factories for creating valid records at each pipeline stage,
 * mock infrastructure for external services, and shared test utilities.
 */

import { randomUUID } from 'crypto'

// ============================================================================
// Capture Stage Factories
// ============================================================================

export function createRawCapture(overrides: Partial<RawCaptureData> = {}): RawCaptureData {
  return {
    timestamp: Date.now(),
    screenshot: Buffer.from('fake-webp-data'),
    triggerType: 'periodic',
    activeApp: {
      bundle_id: 'com.google.Chrome',
      name: 'Google Chrome',
      window_title: 'GitHub - Pull Request #42',
      pid: 12345,
    },
    activeUrl: 'https://github.com/org/repo/pull/42',
    mousePosition: { x: 500, y: 300 },
    modifierKeys: { shift: false, control: false, alt: false, meta: false },
    screenDimensions: { width: 2560, height: 1440, scale: 2 },
    ...overrides,
  }
}

export function createLocalCapture(overrides: Partial<LocalCaptureData> = {}): LocalCaptureData {
  return {
    id: randomUUID(),
    timestamp: Date.now(),
    screenshot_path: '/tmp/nimbus-test/screenshots/capture-1.webp',
    active_app: JSON.stringify({
      bundle_id: 'com.google.Chrome',
      name: 'Google Chrome',
      window_title: 'GitHub - Pull Request #42',
    }),
    active_url: 'https://github.com/org/repo/pull/42',
    trigger_type: 'periodic',
    mouse_position: JSON.stringify({ x: 500, y: 300 }),
    workflow_id: randomUUID(),
    position: 1,
    sync_status: 'pending' as const,
    sync_attempts: 0,
    last_sync_attempt: null,
    screenshot_hash: 'abc123def456',
    ...overrides,
  }
}

// ============================================================================
// AI Analysis Stage Factories
// ============================================================================

export function createCaptureWithScreenshot(
  overrides: Partial<CaptureWithScreenshotData> = {}
): CaptureWithScreenshotData {
  return {
    id: randomUUID(),
    position: 1,
    timestamp: Date.now(),
    screenshotBase64: 'iVBORw0KGgo=', // tiny placeholder
    activeApp: {
      bundleId: 'com.google.Chrome',
      name: 'Google Chrome',
      windowTitle: 'GitHub - Pull Request #42',
    },
    activeUrl: 'https://github.com/org/repo/pull/42',
    triggerType: 'periodic',
    mousePosition: { x: 500, y: 300 },
    keyboardModifiers: [],
    screenDimensions: { width: 2560, height: 1440, scale: 2 },
    screenshotHash: 'abc123',
    ...overrides,
  }
}

export function createPromptAResponse(
  overrides: Partial<PromptAResponseData> = {}
): PromptAResponseData {
  return {
    understanding:
      'User is reviewing a pull request on GitHub. They are looking at changes to src/auth.ts in the Files tab.',
    confidence: 0.85,
    understandingChanged: false,
    question: null,
    ...overrides,
  }
}

export function createPromptAResponseJson(
  overrides: Partial<PromptAResponseData> = {}
): string {
  const response = createPromptAResponse(overrides)
  return JSON.stringify({
    understanding: response.understanding,
    confidence: response.confidence,
    understanding_changed: response.understandingChanged,
    question: response.question,
  })
}

export function createLocalAnalysis(overrides: Partial<LocalAnalysisData> = {}): LocalAnalysisData {
  const captureId = randomUUID()
  return {
    id: randomUUID(),
    workflow_id: randomUUID(),
    capture_id: captureId,
    position: 1,
    raw_response: createPromptAResponseJson(),
    understanding: 'User is reviewing a pull request on GitHub.',
    confidence: 0.85,
    understanding_changed: 0,
    input_context: JSON.stringify({
      captureIds: [captureId],
      totalCaptures: 5,
      sessionElapsed: '2m30s',
    }),
    latency_ms: 1200,
    tokens_used: JSON.stringify({ input: 1500, output: 200, total: 1700 }),
    sync_status: 'pending' as const,
    created_at: Date.now(),
    ...overrides,
  }
}

// ============================================================================
// Prompt B Response Factories
// ============================================================================

export function createPromptBResponse(
  overrides: Partial<PromptBResponseData> = {}
): PromptBResponseData {
  return {
    summary: 'User performed code review on GitHub, then deployed changes via terminal.',
    tasks: [createPromptBTask()],
    ...overrides,
  }
}

export function createPromptBTask(overrides: Partial<PromptBTaskData> = {}): PromptBTaskData {
  return {
    name: 'Code Review',
    description: 'Reviewing pull request changes on GitHub',
    confidence: 0.9,
    startPosition: 1,
    endPosition: 10,
    context: {
      specificGoal: 'Review and approve PR #42',
      inputs: ['PR notification email'],
      outcome: 'PR approved and merged',
    },
    steps: [
      { position: 1, capturePosition: 1, description: 'Opened GitHub PR page' },
      { position: 2, capturePosition: 3, description: 'Reviewed diff in Files tab' },
      { position: 3, capturePosition: 8, description: 'Left approval comment' },
    ],
    platforms: [
      {
        name: 'GitHub',
        type: 'web',
        identifiers: { domains: ['github.com'] },
        knowledgeUpdate: 'PR review workflow: Files tab shows diff, Review button in top-right.',
      },
    ],
    ...overrides,
  }
}

export function createPromptBResponseJson(
  overrides: Partial<PromptBResponseData> = {}
): string {
  return JSON.stringify(createPromptBResponse(overrides))
}

// ============================================================================
// Sync Stage Factories
// ============================================================================

export function createCaptureMetadata(
  overrides: Partial<CaptureMetadataData> = {}
): CaptureMetadataData {
  return {
    id: randomUUID(),
    timestamp: Date.now(),
    screenshot_url: 'https://nimbus-screenshots.s3.amazonaws.com/user-1/capture-1.webp',
    screenshot_hash: 'abc123def456',
    active_app: {
      bundle_id: 'com.google.Chrome',
      name: 'Google Chrome',
      window_title: 'GitHub - Pull Request #42',
    },
    active_url: 'https://github.com/org/repo/pull/42',
    trigger_type: 'periodic',
    mouse_position: { x: 500, y: 300 },
    keyboard_modifiers: [],
    screen_dimensions: { width: 2560, height: 1440, scale: 2 },
    workflowId: randomUUID(),
    position: 1,
    ...overrides,
  }
}

export function createAnalysisPayload(
  overrides: Partial<AnalysisPayloadData> = {}
): AnalysisPayloadData {
  return {
    id: randomUUID(),
    workflowId: randomUUID(),
    captureId: randomUUID(),
    position: 1,
    rawResponse: createPromptAResponseJson(),
    understanding: 'User is reviewing a pull request on GitHub.',
    confidence: 0.85,
    understandingChanged: false,
    inputContext: { captureIds: ['cap-1'], totalCaptures: 5, sessionElapsed: '2m30s' },
    latencyMs: 1200,
    tokensUsed: { input: 1500, output: 200, total: 1700 },
    createdAt: new Date().toISOString(),
    ...overrides,
  }
}

export function createSessionResultsPayload(
  overrides: Partial<SessionResultsPayloadData> = {}
): SessionResultsPayloadData {
  const taskId = randomUUID()
  const executionId = randomUUID()
  const platformId = randomUUID()
  const captureId = randomUUID()

  return {
    tasks: [
      {
        id: taskId,
        name: 'Code Review',
        description: 'Reviewing pull request changes',
        confidence: 0.9,
        occurrenceCount: 1,
        firstSeenAt: new Date().toISOString(),
        lastSeenAt: new Date().toISOString(),
      },
    ],
    taskExecutions: [
      {
        id: executionId,
        taskId,
        workflowId: randomUUID(),
        startPosition: 1,
        endPosition: 10,
        startedAt: new Date().toISOString(),
        endedAt: new Date().toISOString(),
        context: { specificGoal: 'Review PR #42' },
      },
    ],
    steps: [
      {
        id: randomUUID(),
        taskExecutionId: executionId,
        captureId,
        position: 1,
        description: 'Opened GitHub PR page',
      },
    ],
    platforms: [
      {
        id: platformId,
        name: 'GitHub',
        type: 'web',
        identifiers: { domains: ['github.com'] },
        knowledge: 'PR review workflow',
        firstSeenAt: new Date().toISOString(),
        lastSeenAt: new Date().toISOString(),
        workflowCount: 1,
      },
    ],
    taskPlatforms: [{ taskId, platformId }],
    executionPlatforms: [{ taskExecutionId: executionId, platformId }],
    ...overrides,
  }
}

// ============================================================================
// Cloud (Prisma) Mock Factories
// ============================================================================

export function createPrismaTask(overrides: Partial<PrismaTaskData> = {}): PrismaTaskData {
  return {
    id: randomUUID(),
    userId: 'user-1',
    name: 'Code Review',
    description: 'Reviewing pull request changes on GitHub',
    confidence: 0.9,
    occurrenceCount: 3,
    firstSeenAt: new Date('2026-01-01'),
    lastSeenAt: new Date('2026-02-10'),
    ...overrides,
  }
}

export function createPrismaPlatform(
  overrides: Partial<PrismaPlatformData> = {}
): PrismaPlatformData {
  return {
    id: randomUUID(),
    userId: 'user-1',
    name: 'GitHub',
    type: 'web',
    identifiers: { bundleIds: [], domains: ['github.com'] },
    knowledge: 'PR review workflow: Files tab shows diff, Review button in top-right.',
    firstSeenAt: new Date('2026-01-01'),
    lastSeenAt: new Date('2026-02-10'),
    workflowCount: 5,
    ...overrides,
  }
}

export function createPrismaWorkflow(
  overrides: Partial<PrismaWorkflowData> = {}
): PrismaWorkflowData {
  return {
    id: randomUUID(),
    userId: 'user-1',
    name: 'Morning code review session',
    status: 'completed',
    startedAt: new Date('2026-02-10T09:00:00Z'),
    endedAt: new Date('2026-02-10T09:30:00Z'),
    captureCount: 25,
    analysisCount: 5,
    totalTokensUsed: 8500,
    summary: 'Reviewed 3 pull requests on GitHub and merged 2.',
    errorMessage: null,
    ...overrides,
  }
}

export function createPrismaTaskExecution(
  overrides: Partial<PrismaTaskExecutionData> = {}
): PrismaTaskExecutionData {
  return {
    id: randomUUID(),
    taskId: randomUUID(),
    workflowId: randomUUID(),
    startPosition: 1,
    endPosition: 10,
    startedAt: new Date('2026-02-10T09:05:00Z'),
    endedAt: new Date('2026-02-10T09:15:00Z'),
    context: JSON.stringify({ specificGoal: 'Review PR #42' }),
    ...overrides,
  }
}

export function createPrismaStep(overrides: Partial<PrismaStepData> = {}): PrismaStepData {
  return {
    id: randomUUID(),
    taskExecutionId: randomUUID(),
    captureId: randomUUID(),
    position: 1,
    description: 'Opened GitHub PR page',
    ...overrides,
  }
}

// ============================================================================
// Backend Handler Test Helpers
// ============================================================================

export interface MockAuthenticatedEvent {
  body: string | null
  headers: Record<string, string>
  auth: { userId: string; apiKeyId: string; scopes: string[] }
}

export function createAuthenticatedEvent(
  body: Record<string, unknown>,
  userId = 'user-1'
): MockAuthenticatedEvent {
  return {
    body: JSON.stringify(body),
    headers: { 'x-api-key': 'test-api-key-123' },
    auth: { userId, apiKeyId: 'key-1', scopes: [] },
  }
}

export function createLambdaContext() {
  return { awsRequestId: `req-${randomUUID()}` } as never
}

// ============================================================================
// Type Definitions (local to tests — avoids importing from source)
// ============================================================================

export interface RawCaptureData {
  timestamp: number
  screenshot: Buffer
  triggerType: string
  activeApp: {
    bundle_id: string | null
    name: string
    window_title: string
    pid?: number
  }
  activeUrl: string | null
  mousePosition: { x: number; y: number } | null
  modifierKeys: { shift: boolean; control: boolean; alt: boolean; meta: boolean }
  screenDimensions: { width: number; height: number; scale: number }
  displayId?: number
}

export interface LocalCaptureData {
  id: string
  timestamp: number
  screenshot_path: string | null
  active_app: string | null
  active_url: string | null
  trigger_type: string
  mouse_position: string | null
  workflow_id: string | null
  position: number | null
  sync_status: 'pending' | 'syncing' | 'synced' | 'failed'
  sync_attempts: number
  last_sync_attempt: number | null
  screenshot_hash?: string
}

export interface CaptureWithScreenshotData {
  id: string
  position: number
  timestamp: number
  screenshotBase64: string
  activeApp: { bundleId: string; name: string; windowTitle: string }
  activeUrl?: string
  triggerType: string
  mousePosition?: { x: number; y: number }
  keyboardModifiers?: string[]
  screenDimensions: { width: number; height: number; scale: number }
  screenshotHash: string
}

export interface PromptAResponseData {
  understanding: string
  confidence: number
  understandingChanged: boolean
  question: { text: string; suggestedAnswers: string[] } | null
}

export interface LocalAnalysisData {
  id: string
  workflow_id: string
  capture_id: string
  position: number
  raw_response: string
  understanding: string
  confidence: number
  understanding_changed: number
  input_context: string
  latency_ms: number
  tokens_used: string
  sync_status: 'pending' | 'syncing' | 'synced' | 'failed'
  created_at: number
}

export interface PromptBResponseData {
  summary: string
  tasks: PromptBTaskData[]
}

export interface PromptBTaskData {
  name: string
  description: string
  confidence: number
  startPosition: number
  endPosition: number
  context: { specificGoal: string; inputs: string[]; outcome: string }
  steps: Array<{ position: number; capturePosition: number; description: string }>
  platforms: Array<{
    name: string
    type: string
    identifiers: Record<string, unknown>
    knowledgeUpdate: string
  }>
}

export interface CaptureMetadataData {
  id: string
  timestamp: number
  screenshot_url: string
  screenshot_hash: string
  active_app?: { bundle_id: string | null; name: string; window_title: string } | null
  active_url?: string | null
  trigger_type?: string | null
  mouse_position?: { x: number; y: number } | null
  keyboard_modifiers?: string[] | null
  screen_dimensions?: { width: number; height: number; scale: number } | null
  workflowId?: string
  position?: number
}

export interface AnalysisPayloadData {
  id: string
  workflowId: string
  captureId: string
  position: number
  rawResponse: string
  understanding: string
  confidence: number
  understandingChanged: boolean
  inputContext: object
  latencyMs: number
  tokensUsed: object
  createdAt: string
}

export interface SessionResultsPayloadData {
  tasks: Array<{
    id: string
    name: string
    description: string
    confidence: number
    occurrenceCount: number
    firstSeenAt: string
    lastSeenAt: string
  }>
  taskExecutions: Array<{
    id: string
    taskId: string
    workflowId: string
    startPosition: number
    endPosition: number
    startedAt: string
    endedAt: string
    context: object
  }>
  steps: Array<{
    id: string
    taskExecutionId: string
    captureId: string
    position: number
    description: string
  }>
  platforms: Array<{
    id: string
    name: string
    type: string
    identifiers: object
    knowledge: string
    firstSeenAt: string
    lastSeenAt: string
    workflowCount: number
  }>
  taskPlatforms: Array<{ taskId: string; platformId: string }>
  executionPlatforms: Array<{ taskExecutionId: string; platformId: string }>
}

export interface PrismaTaskData {
  id: string
  userId: string
  name: string
  description: string
  confidence: number
  occurrenceCount: number
  firstSeenAt: Date
  lastSeenAt: Date
}

export interface PrismaPlatformData {
  id: string
  userId: string
  name: string
  type: string
  identifiers: { bundleIds?: string[]; domains?: string[] }
  knowledge: string
  firstSeenAt: Date
  lastSeenAt: Date
  workflowCount: number
}

export interface PrismaWorkflowData {
  id: string
  userId: string
  name: string | null
  status: string
  startedAt: Date
  endedAt: Date | null
  captureCount: number
  analysisCount: number
  totalTokensUsed: number
  summary: string | null
  errorMessage: string | null
}

export interface PrismaTaskExecutionData {
  id: string
  taskId: string
  workflowId: string
  startPosition: number
  endPosition: number
  startedAt: Date
  endedAt: Date
  context: string
}

export interface PrismaStepData {
  id: string
  taskExecutionId: string
  captureId: string
  position: number
  description: string
}
