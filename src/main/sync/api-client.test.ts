/**
 * SyncApiClient Tests
 *
 * Tests the HTTP client for backend communication: authentication,
 * token refresh on 401, retry classification, S3 uploads, and timeout handling.
 */

import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest'
import { EventEmitter } from 'events'

// ============================================================================
// Mocks
// ============================================================================

/**
 * We store the latest net.request callbacks here so tests can resolve them.
 * Each call to net.request() creates a new mock request object and stores
 * its response/error callbacks for the test to trigger.
 */
interface MockRequestCallbacks {
  onResponse: ((response: any) => void) | null
  onError: ((error: Error) => void) | null
  request: any
}

let pendingRequests: MockRequestCallbacks[] = []

function createMockNetRequest(): { req: any; cbs: MockRequestCallbacks } {
  const cbs: MockRequestCallbacks = {
    onResponse: null,
    onError: null,
    request: null,
  }

  const req = {
    setHeader: vi.fn(),
    write: vi.fn(),
    end: vi.fn(),
    abort: vi.fn(),
    on: vi.fn((event: string, cb: any) => {
      if (event === 'response') cbs.onResponse = cb
      if (event === 'error') cbs.onError = cb
    }),
  }

  cbs.request = req
  pendingRequests.push(cbs)
  return { req, cbs }
}

vi.mock('electron', () => ({
  net: {
    request: vi.fn(() => {
      const { req } = createMockNetRequest()
      return req
    }),
  },
}))

vi.mock('https', () => {
  return {
    default: { request: vi.fn() },
    request: vi.fn(),
  }
})

vi.mock('../auth', () => ({
  getAccessToken: vi.fn(async () => 'test-access-token'),
  areTokensExpired: vi.fn(async () => false),
  refreshToken: vi.fn(async () => {}),
}))

vi.mock('../config', () => ({
  getApiBaseUrl: vi.fn(() => 'https://api.test.com'),
}))

// Import after mocks
import { SyncApiClient, getSyncApiClient, createApiError } from './api-client'
import { net } from 'electron'
import * as https from 'https'
import { getAccessToken, areTokensExpired, refreshToken } from '../auth'

// ============================================================================
// Helpers
// ============================================================================

/**
 * Get the most recent pending request's callbacks. Used to trigger response/error.
 */
function getLatestRequest(): MockRequestCallbacks {
  return pendingRequests[pendingRequests.length - 1]
}

/**
 * Simulate a successful HTTP response for the given request callbacks.
 */
function resolveRequest(cbs: MockRequestCallbacks, statusCode: number, body: object | string) {
  const responseBody = typeof body === 'string' ? body : JSON.stringify(body)
  const response = new EventEmitter() as any
  response.statusCode = statusCode

  if (cbs.onResponse) {
    cbs.onResponse(response)
  }
  response.emit('data', Buffer.from(responseBody))
  response.emit('end')
}

/**
 * Issue the request and immediately resolve it. For simple request-response tests.
 */
async function issueAndResolve<T>(
  requestFn: () => Promise<T>,
  statusCode: number,
  body: object | string
): Promise<T> {
  const promise = requestFn()
  // Allow the promise microtasks (getValidAccessToken) to settle
  await vi.advanceTimersByTimeAsync(0)
  const cbs = getLatestRequest()
  resolveRequest(cbs, statusCode, body)
  return promise
}

// ============================================================================
// Tests
// ============================================================================

describe('SyncApiClient', () => {
  let client: SyncApiClient

  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    pendingRequests = []
    // Restore net.request mock (may have been overridden by previous test)
    ;(net.request as Mock).mockImplementation(() => {
      const { req } = createMockNetRequest()
      return req
    })
    client = new SyncApiClient({ apiBaseUrl: 'https://api.test.com' })
    ;(areTokensExpired as Mock).mockResolvedValue(false)
    ;(getAccessToken as Mock).mockResolvedValue('test-access-token')
    ;(refreshToken as Mock).mockResolvedValue(undefined)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  // =========================================================================
  // isRetryableError
  // =========================================================================

  describe('isRetryableError', () => {
    it('retries on network errors (status 0)', () => {
      expect(client.isRetryableError(0)).toBe(true)
    })

    it('retries on timeout (status 408)', () => {
      expect(client.isRetryableError(408)).toBe(true)
    })

    it('retries on 5xx server errors', () => {
      expect(client.isRetryableError(500)).toBe(true)
      expect(client.isRetryableError(502)).toBe(true)
      expect(client.isRetryableError(503)).toBe(true)
      expect(client.isRetryableError(504)).toBe(true)
    })

    it('does NOT retry on 4xx client errors (except 408)', () => {
      expect(client.isRetryableError(400)).toBe(false)
      expect(client.isRetryableError(401)).toBe(false)
      expect(client.isRetryableError(403)).toBe(false)
      expect(client.isRetryableError(404)).toBe(false)
      expect(client.isRetryableError(422)).toBe(false)
      expect(client.isRetryableError(429)).toBe(false)
    })

    it('does NOT retry on 2xx success', () => {
      expect(client.isRetryableError(200)).toBe(false)
      expect(client.isRetryableError(201)).toBe(false)
    })
  })

  // =========================================================================
  // Authentication
  // =========================================================================

  describe('Authentication', () => {
    it('includes Authorization header with access token', async () => {
      const result = await issueAndResolve(
        () => client.prepareUpload({ captures: [] }),
        200,
        { data: { uploads: [], existing: [], duplicates: [] } }
      )

      const req = pendingRequests[0].request
      expect(req.setHeader).toHaveBeenCalledWith('Authorization', 'Bearer test-access-token')
      expect(result.success).toBe(true)
    })

    it('returns 401 when no access token is available', async () => {
      ;(getAccessToken as Mock).mockResolvedValue(null)

      const result = await client.prepareUpload({ captures: [] })

      expect(result.success).toBe(false)
      expect(result.statusCode).toBe(401)
      expect(result.error).toBe('Not authenticated')
    })

    it('refreshes token when expired before making request', async () => {
      ;(areTokensExpired as Mock).mockResolvedValue(true)

      const result = await issueAndResolve(
        () => client.prepareUpload({ captures: [] }),
        200,
        { data: { uploads: [], existing: [], duplicates: [] } }
      )

      expect(refreshToken).toHaveBeenCalled()
      expect(result.success).toBe(true)
    })

    it('returns 401 when token refresh fails', async () => {
      ;(areTokensExpired as Mock).mockResolvedValue(true)
      ;(refreshToken as Mock).mockRejectedValue(new Error('Refresh failed'))

      const result = await client.prepareUpload({ captures: [] })

      expect(result.success).toBe(false)
      expect(result.statusCode).toBe(401)
    })

    it('retries request once on 401 after token refresh', async () => {
      // The request method calls requestOnce, gets 401, refreshes, calls requestOnce again
      const promise = client.prepareUpload({ captures: [] })

      // First requestOnce -> 401
      await vi.advanceTimersByTimeAsync(0)
      resolveRequest(getLatestRequest(), 401, { error: { message: 'Unauthorized' } })

      // After refresh, second requestOnce -> 200
      await vi.advanceTimersByTimeAsync(0)
      resolveRequest(getLatestRequest(), 200, { data: { uploads: [], existing: [], duplicates: [] } })

      const result = await promise

      expect(refreshToken).toHaveBeenCalledTimes(1)
      expect(pendingRequests.length).toBe(2)
      expect(result.success).toBe(true)
    })

    it('enters refresh cooldown after refresh failure', async () => {
      ;(areTokensExpired as Mock).mockResolvedValue(true)
      ;(refreshToken as Mock).mockRejectedValue(new Error('Refresh failed'))

      // First call triggers refresh failure -> cooldown
      await client.prepareUpload({ captures: [] })

      // Second call should skip refresh (in cooldown)
      ;(areTokensExpired as Mock).mockResolvedValue(true)
      const result = await client.prepareUpload({ captures: [] })

      // refreshToken only called once (first attempt; second skipped due to cooldown)
      expect(refreshToken).toHaveBeenCalledTimes(1)
      expect(result.success).toBe(false)
      expect(result.statusCode).toBe(401)
    })

    it('clears cooldown after 60 seconds', async () => {
      ;(areTokensExpired as Mock).mockResolvedValue(true)
      ;(refreshToken as Mock).mockRejectedValue(new Error('Refresh failed'))

      // Trigger cooldown
      await client.prepareUpload({ captures: [] })

      // Advance past cooldown (60s)
      vi.advanceTimersByTime(61_000)

      // Now refresh should succeed
      ;(refreshToken as Mock).mockResolvedValue(undefined)

      const result = await issueAndResolve(
        () => client.prepareUpload({ captures: [] }),
        200,
        { data: { uploads: [], existing: [], duplicates: [] } }
      )

      // refreshToken called again after cooldown expired
      expect(refreshToken).toHaveBeenCalledTimes(2)
      expect(result.success).toBe(true)
    })
  })

  // =========================================================================
  // Request Handling
  // =========================================================================

  describe('Request Handling', () => {
    it('sends JSON body for POST requests', async () => {
      const result = await issueAndResolve(
        () => client.submitBatch({ captures: [] }),
        200,
        { data: { synced: 0, failed: [], cursor: null } }
      )

      const req = getLatestRequest().request
      expect(req.write).toHaveBeenCalledWith(JSON.stringify({ captures: [] }))
      expect(req.end).toHaveBeenCalled()
      expect(result.success).toBe(true)
    })

    it('does not write body for GET requests', async () => {
      await issueAndResolve(
        () => client.getTasks(),
        200,
        { data: { tasks: [] } }
      )

      const req = getLatestRequest().request
      expect(req.write).not.toHaveBeenCalled()
    })

    it('handles timeout by aborting the request', async () => {
      const promise = client.prepareUpload({ captures: [] })

      // Allow getValidAccessToken to complete
      await vi.advanceTimersByTimeAsync(0)

      // Advance past the 30s timeout
      vi.advanceTimersByTime(31_000)

      const result = await promise

      expect(result.success).toBe(false)
      expect(result.statusCode).toBe(408)
      expect(result.error).toBe('Request timeout')
      expect(getLatestRequest().request.abort).toHaveBeenCalled()
    })

    it('parses error response body', async () => {
      const result = await issueAndResolve(
        () => client.submitBatch({ captures: [] }),
        400,
        { error: { message: 'Validation failed', code: 'VALIDATION_ERROR', details: [{ field: 'id', message: 'required' }] } }
      )

      expect(result.success).toBe(false)
      expect(result.statusCode).toBe(400)
      expect(result.error).toBe('Validation failed')
      expect(result.errorCode).toBe('VALIDATION_ERROR')
      expect(result.errorDetails).toEqual([{ field: 'id', message: 'required' }])
    })

    it('handles non-JSON error response', async () => {
      const result = await issueAndResolve(
        () => client.submitBatch({ captures: [] }),
        502,
        'Bad Gateway'
      )

      expect(result.success).toBe(false)
      expect(result.statusCode).toBe(502)
      expect(result.error).toContain('502')
    })

    it('handles network error on request', async () => {
      const promise = client.prepareUpload({ captures: [] })

      await vi.advanceTimersByTimeAsync(0)
      const cbs = getLatestRequest()
      if (cbs.onError) cbs.onError(new Error('ECONNREFUSED'))

      const result = await promise

      expect(result.success).toBe(false)
      expect(result.statusCode).toBe(0)
      expect(result.error).toBe('ECONNREFUSED')
    })

    it('handles response stream error', async () => {
      const promise = client.prepareUpload({ captures: [] })

      await vi.advanceTimersByTimeAsync(0)
      const cbs = getLatestRequest()

      // Trigger response, then error during streaming
      const response = new EventEmitter() as any
      response.statusCode = 200
      if (cbs.onResponse) cbs.onResponse(response)
      response.emit('error', new Error('Connection reset'))

      const result = await promise

      expect(result.success).toBe(false)
      expect(result.error).toBe('Connection reset')
    })

    it('handles success with non-JSON body (e.g. 204)', async () => {
      const promise = client.getTasks()

      await vi.advanceTimersByTimeAsync(0)
      const cbs = getLatestRequest()
      const response = new EventEmitter() as any
      response.statusCode = 204
      if (cbs.onResponse) cbs.onResponse(response)
      response.emit('data', Buffer.from(''))
      response.emit('end')

      const result = await promise

      expect(result.success).toBe(true)
      expect(result.statusCode).toBe(204)
    })

    it('catches synchronous exceptions in request creation', async () => {
      ;(net.request as Mock).mockImplementation(() => {
        throw new Error('net module unavailable')
      })

      const result = await client.prepareUpload({ captures: [] })

      expect(result.success).toBe(false)
      expect(result.error).toBe('net module unavailable')
      expect(result.statusCode).toBe(0)
    })
  })

  // =========================================================================
  // API Endpoint Methods
  // =========================================================================

  describe('API Endpoint Methods', () => {
    it('prepareUpload sends POST to /captures/prepare-upload', async () => {
      const result = await issueAndResolve(
        () => client.prepareUpload({ captures: [{ id: 'cap-1', hash: 'abc', content_type: 'image/webp' }] }),
        200,
        { data: { uploads: [], existing: [], duplicates: [] } }
      )

      expect(net.request).toHaveBeenCalledWith({
        method: 'POST',
        url: 'https://api.test.com/captures/prepare-upload',
      })
      expect(result.success).toBe(true)
    })

    it('submitBatch sends POST to /captures/batch', async () => {
      await issueAndResolve(
        () => client.submitBatch({ captures: [] }),
        200,
        { data: { synced: 0, failed: [], cursor: null } }
      )

      expect(net.request).toHaveBeenCalledWith({
        method: 'POST',
        url: 'https://api.test.com/captures/batch',
      })
    })

    it('createWorkflow sends POST to /workflows', async () => {
      const result = await issueAndResolve(
        () => client.createWorkflow({ id: 'wf-1', startedAt: '2024-01-01T00:00:00Z' }),
        200,
        { data: { id: 'wf-1', status: 'recording' } }
      )

      expect(net.request).toHaveBeenCalledWith({
        method: 'POST',
        url: 'https://api.test.com/workflows',
      })
      expect(result.success).toBe(true)
    })

    it('updateWorkflow sends PUT to /workflows/:id', async () => {
      await issueAndResolve(
        () => client.updateWorkflow('wf-1', { status: 'completed', captureCount: 10 }),
        200,
        { data: { success: true } }
      )

      expect(net.request).toHaveBeenCalledWith({
        method: 'PUT',
        url: 'https://api.test.com/workflows/wf-1',
      })
    })

    it('deleteWorkflow sends DELETE to /workflows/:id', async () => {
      await issueAndResolve(
        () => client.deleteWorkflow('wf-1'),
        200,
        { data: { success: true } }
      )

      expect(net.request).toHaveBeenCalledWith({
        method: 'DELETE',
        url: 'https://api.test.com/workflows/wf-1',
      })
    })

    it('getTasks sends GET to /tasks', async () => {
      await issueAndResolve(
        () => client.getTasks(),
        200,
        { data: { tasks: [] } }
      )

      expect(net.request).toHaveBeenCalledWith({
        method: 'GET',
        url: 'https://api.test.com/tasks',
      })
    })

    it('updateTask sends PUT to /tasks/:taskId', async () => {
      await issueAndResolve(
        () => client.updateTask('task-1', { name: 'Renamed Task' }),
        200,
        { data: { success: true } }
      )

      expect(net.request).toHaveBeenCalledWith({
        method: 'PUT',
        url: 'https://api.test.com/tasks/task-1',
      })
    })

    it('deleteTask sends DELETE to /tasks/:taskId', async () => {
      await issueAndResolve(
        () => client.deleteTask('task-1'),
        200,
        { data: { success: true } }
      )

      expect(net.request).toHaveBeenCalledWith({
        method: 'DELETE',
        url: 'https://api.test.com/tasks/task-1',
      })
    })

    it('submitAnalysesBatch sends POST to /analyses/batch', async () => {
      await issueAndResolve(
        () => client.submitAnalysesBatch([]),
        200,
        { data: { created: 0 } }
      )

      expect(net.request).toHaveBeenCalledWith({
        method: 'POST',
        url: 'https://api.test.com/analyses/batch',
      })
    })

    it('submitSessionResults sends POST to /tasks/batch', async () => {
      await issueAndResolve(
        () => client.submitSessionResults({
          tasks: [],
          taskExecutions: [],
          steps: [],
          platforms: [],
          taskPlatforms: [],
          executionPlatforms: [],
        }),
        200,
        { data: { success: true } }
      )

      expect(net.request).toHaveBeenCalledWith({
        method: 'POST',
        url: 'https://api.test.com/tasks/batch',
      })
    })

    it('proxyAiRequest sends POST to /ai/proxy with 120s timeout', async () => {
      const payload = {
        model: 'test-model',
        messages: [{ role: 'user' as const, content: 'Hello' }],
      }

      const promise = client.proxyAiRequest(payload)

      // Allow getValidAccessToken to settle
      await vi.advanceTimersByTimeAsync(0)

      expect(net.request).toHaveBeenCalledWith({
        method: 'POST',
        url: 'https://api.test.com/ai/proxy',
      })

      // Advance past 120s to trigger timeout
      vi.advanceTimersByTime(121_000)

      const result = await promise

      expect(result.statusCode).toBe(408)
      expect(result.error).toBe('Request timeout')
    })

    it('getUsageSummary sends GET to /usage/current', async () => {
      const result = await issueAndResolve(
        () => client.getUsageSummary(),
        200,
        {
          data: {
            usedPercent: 50,
            quotaExceeded: false,
            periodStart: '2024-01-01',
            periodEnd: '2024-02-01',
            daysRemaining: 15,
          },
        }
      )

      expect(net.request).toHaveBeenCalledWith({
        method: 'GET',
        url: 'https://api.test.com/usage/current',
      })
      expect(result.success).toBe(true)
      expect(result.data?.usedPercent).toBe(50)
    })

    it('submitQuestion sends POST to /questions', async () => {
      await issueAndResolve(
        () => client.submitQuestion({
          id: 'q-1',
          workflowId: 'wf-1',
          questionText: 'What are you doing?',
          status: 'pending',
        }),
        200,
        { data: { id: 'q-1' } }
      )

      expect(net.request).toHaveBeenCalledWith({
        method: 'POST',
        url: 'https://api.test.com/questions',
      })
    })

    it('updateQuestion sends PUT to /questions/:id', async () => {
      await issueAndResolve(
        () => client.updateQuestion('q-1', { status: 'answered', answer: 'Building tests' }),
        200,
        { data: { success: true } }
      )

      expect(net.request).toHaveBeenCalledWith({
        method: 'PUT',
        url: 'https://api.test.com/questions/q-1',
      })
    })

    it('getAiKey sends GET to /config/ai-key', async () => {
      await issueAndResolve(
        () => client.getAiKey(),
        200,
        { data: { key: 'test-key', expiresAt: '2024-12-31' } }
      )

      expect(net.request).toHaveBeenCalledWith({
        method: 'GET',
        url: 'https://api.test.com/config/ai-key',
      })
    })

    it('createCheckoutSession sends POST to /subscriptions/checkout', async () => {
      await issueAndResolve(
        () => client.createCheckoutSession(),
        200,
        { data: { url: 'https://checkout.stripe.com/session' } }
      )

      expect(net.request).toHaveBeenCalledWith({
        method: 'POST',
        url: 'https://api.test.com/subscriptions/checkout',
      })
    })

    it('getTaskDetail sends GET to /tasks/:taskId', async () => {
      const result = await issueAndResolve(
        () => client.getTaskDetail('task-1'),
        200,
        { data: { task: { id: 'task-1', name: 'Login' }, executions: [] } }
      )

      expect(net.request).toHaveBeenCalledWith({
        method: 'GET',
        url: 'https://api.test.com/tasks/task-1',
      })
      expect(result.success).toBe(true)
      expect(result.data?.task.id).toBe('task-1')
    })

    it('getPlatforms sends GET to /platforms', async () => {
      const result = await issueAndResolve(
        () => client.getPlatforms(),
        200,
        { data: { platforms: [{ id: 'p-1', name: 'Chrome' }] } }
      )

      expect(net.request).toHaveBeenCalledWith({
        method: 'GET',
        url: 'https://api.test.com/platforms',
      })
      expect(result.success).toBe(true)
    })

    it('getWorkflow sends GET to /workflows/:id', async () => {
      const result = await issueAndResolve(
        () => client.getWorkflow('wf-1'),
        200,
        { data: { id: 'wf-1', status: 'completed', captureCount: 10 } }
      )

      expect(net.request).toHaveBeenCalledWith({
        method: 'GET',
        url: 'https://api.test.com/workflows/wf-1',
      })
      expect(result.success).toBe(true)
      expect(result.data?.id).toBe('wf-1')
    })

    it('submitApiUsagesBatch sends POST to /api-usages/batch', async () => {
      const result = await issueAndResolve(
        () => client.submitApiUsagesBatch([{
          id: 'usage-1',
          service: 'gemini',
          operation: 'prompt-a',
          model: 'gemini-pro',
          inputTokens: 100,
          outputTokens: 50,
          totalTokens: 150,
          costCents: 0.5,
          workflowId: 'wf-1',
          captureCount: 3,
          success: true,
          errorMessage: null,
          latencyMs: 500,
          createdAt: '2024-01-01T00:00:00Z',
        }]),
        200,
        { data: { created: 1 } }
      )

      expect(net.request).toHaveBeenCalledWith({
        method: 'POST',
        url: 'https://api.test.com/api-usages/batch',
      })
      expect(result.success).toBe(true)
      expect(result.data?.created).toBe(1)
    })

    it('createPortalSession sends POST to /subscriptions/portal', async () => {
      const result = await issueAndResolve(
        () => client.createPortalSession(),
        200,
        { data: { url: 'https://billing.stripe.com/session' } }
      )

      expect(net.request).toHaveBeenCalledWith({
        method: 'POST',
        url: 'https://api.test.com/subscriptions/portal',
      })
      expect(result.success).toBe(true)
      expect(result.data?.url).toBe('https://billing.stripe.com/session')
    })

    it('getSubscriptionStatus sends GET to /subscriptions/status', async () => {
      const result = await issueAndResolve(
        () => client.getSubscriptionStatus(),
        200,
        { data: { plan: 'pro', status: 'active', currentPeriodEnd: '2024-12-31' } }
      )

      expect(net.request).toHaveBeenCalledWith({
        method: 'GET',
        url: 'https://api.test.com/subscriptions/status',
      })
      expect(result.success).toBe(true)
      expect(result.data?.plan).toBe('pro')
      expect(result.data?.status).toBe('active')
    })
  })

  // =========================================================================
  // S3 Upload
  // =========================================================================

  describe('uploadToS3', () => {
    let mockHttpsReq: any
    let httpsOnCallback: Record<string, Function>
    let httpsResponseCallback: Function | null

    beforeEach(() => {
      httpsOnCallback = {}
      httpsResponseCallback = null

      mockHttpsReq = {
        write: vi.fn(),
        end: vi.fn(),
        destroy: vi.fn(),
        on: vi.fn((event: string, cb: Function) => {
          httpsOnCallback[event] = cb
        }),
      }

      ;(https.request as Mock).mockImplementation((_options: any, cb: Function) => {
        httpsResponseCallback = cb
        return mockHttpsReq
      })
    })

    it('uploads buffer to presigned URL with correct headers', async () => {
      const buffer = Buffer.from('fake-image-data')
      const promise = client.uploadToS3(
        'https://s3.amazonaws.com/bucket/key?X-Amz-Signature=abc',
        buffer,
        'image/webp'
      )

      const response = new EventEmitter() as any
      response.statusCode = 200
      if (httpsResponseCallback) httpsResponseCallback(response)
      response.emit('end')

      const result = await promise

      expect(https.request).toHaveBeenCalledWith(
        expect.objectContaining({
          hostname: 's3.amazonaws.com',
          method: 'PUT',
          headers: {
            'Content-Type': 'image/webp',
            'Content-Length': '15',
          },
        }),
        expect.any(Function)
      )
      expect(mockHttpsReq.write).toHaveBeenCalledWith(buffer)
      expect(mockHttpsReq.end).toHaveBeenCalled()
      expect(result.success).toBe(true)
    })

    it('returns error for empty presigned URL', async () => {
      const result = await client.uploadToS3('', Buffer.from('data'), 'image/webp')

      expect(result.success).toBe(false)
      expect(result.error).toContain('Invalid presigned URL')
    })

    it('returns error for non-string presigned URL', async () => {
      const result = await client.uploadToS3(null as any, Buffer.from('data'), 'image/webp')

      expect(result.success).toBe(false)
      expect(result.error).toContain('Invalid presigned URL')
    })

    it('handles S3 upload failure (403)', async () => {
      const promise = client.uploadToS3(
        'https://s3.amazonaws.com/bucket/key?sig=abc',
        Buffer.from('data'),
        'image/webp'
      )

      const response = new EventEmitter() as any
      response.statusCode = 403
      if (httpsResponseCallback) httpsResponseCallback(response)
      response.emit('data', Buffer.from('Access Denied'))
      response.emit('end')

      const result = await promise

      expect(result.success).toBe(false)
      expect(result.error).toContain('S3 upload failed: 403')
    })

    it('detects ExpiredToken and returns UPLOAD_URL_EXPIRED code', async () => {
      const promise = client.uploadToS3(
        'https://s3.amazonaws.com/bucket/key?sig=abc',
        Buffer.from('data'),
        'image/webp'
      )

      const response = new EventEmitter() as any
      response.statusCode = 403
      if (httpsResponseCallback) httpsResponseCallback(response)
      response.emit('data', Buffer.from('<Error><Code>ExpiredToken</Code></Error>'))
      response.emit('end')

      const result = await promise

      expect(result.success).toBe(false)
      expect(result.code).toBe('UPLOAD_URL_EXPIRED')
    })

    it('detects RequestTimeTooSkewed as expired', async () => {
      const promise = client.uploadToS3(
        'https://s3.amazonaws.com/bucket/key?sig=abc',
        Buffer.from('data'),
        'image/webp'
      )

      const response = new EventEmitter() as any
      response.statusCode = 403
      if (httpsResponseCallback) httpsResponseCallback(response)
      response.emit('data', Buffer.from('<Error><Code>RequestTimeTooSkewed</Code></Error>'))
      response.emit('end')

      const result = await promise

      expect(result.code).toBe('UPLOAD_URL_EXPIRED')
    })

    it('detects "Request has expired" as expired', async () => {
      const promise = client.uploadToS3(
        'https://s3.amazonaws.com/bucket/key?sig=abc',
        Buffer.from('data'),
        'image/webp'
      )

      const response = new EventEmitter() as any
      response.statusCode = 403
      if (httpsResponseCallback) httpsResponseCallback(response)
      response.emit('data', Buffer.from('Request has expired'))
      response.emit('end')

      const result = await promise

      expect(result.code).toBe('UPLOAD_URL_EXPIRED')
    })

    it('times out S3 upload at 60 seconds', async () => {
      const promise = client.uploadToS3(
        'https://s3.amazonaws.com/bucket/key?sig=abc',
        Buffer.from('data'),
        'image/webp'
      )

      // Advance past 60s timeout
      vi.advanceTimersByTime(61_000)

      const result = await promise

      expect(result.success).toBe(false)
      expect(result.error).toBe('Upload timeout')
      expect(mockHttpsReq.destroy).toHaveBeenCalled()
    })

    it('handles network error during S3 upload', async () => {
      const promise = client.uploadToS3(
        'https://s3.amazonaws.com/bucket/key?sig=abc',
        Buffer.from('data'),
        'image/webp'
      )

      if (httpsOnCallback['error']) {
        httpsOnCallback['error'](new Error('ECONNRESET'))
      }

      const result = await promise

      expect(result.success).toBe(false)
      expect(result.error).toBe('ECONNRESET')
    })

    it('handles malformed URL gracefully', async () => {
      // new URL('not-a-url') may or may not throw depending on Node version
      // This tests the catch block in uploadToS3
      ;(https.request as Mock).mockImplementation(() => {
        throw new Error('Invalid URL')
      })

      const result = await client.uploadToS3(
        'https://s3.amazonaws.com/bucket/key?sig=abc',
        Buffer.from('data'),
        'image/webp'
      )

      expect(result.success).toBe(false)
    })
  })

  // =========================================================================
  // setBaseUrl
  // =========================================================================

  describe('setBaseUrl', () => {
    it('updates the base URL for subsequent requests', async () => {
      client.setBaseUrl('https://new-api.test.com')

      await issueAndResolve(
        () => client.getTasks(),
        200,
        { data: { tasks: [] } }
      )

      expect(net.request).toHaveBeenCalledWith({
        method: 'GET',
        url: 'https://new-api.test.com/tasks',
      })
    })
  })

  // =========================================================================
  // apiRequest (generic)
  // =========================================================================

  describe('apiRequest', () => {
    it('makes authenticated requests with any method/path', async () => {
      const result = await issueAndResolve(
        () => client.apiRequest('POST', '/custom/endpoint', { key: 'value' }),
        200,
        { data: { result: 'ok' } }
      )

      expect(net.request).toHaveBeenCalledWith({
        method: 'POST',
        url: 'https://api.test.com/custom/endpoint',
      })
      expect(result.success).toBe(true)
    })
  })
})

// ============================================================================
// getSyncApiClient Singleton
// ============================================================================

describe('getSyncApiClient', () => {
  it('returns same instance when called without config', () => {
    const client1 = getSyncApiClient({ apiBaseUrl: 'https://api.test.com' })
    const client2 = getSyncApiClient()
    expect(client1).toBe(client2)
  })

  it('updates base URL when called with new config', () => {
    const client1 = getSyncApiClient({ apiBaseUrl: 'https://api.test.com' })
    const client2 = getSyncApiClient({ apiBaseUrl: 'https://new-api.test.com' })
    expect(client1).toBe(client2)
  })
})

// ============================================================================
// createApiError
// ============================================================================

describe('createApiError', () => {
  it('creates retryable error for undefined status', () => {
    const error = createApiError('Network error')
    expect(error.message).toBe('Network error')
    expect(error.statusCode).toBeUndefined()
    expect(error.isRetryable).toBe(true)
  })

  it('creates retryable error for status 0', () => {
    const error = createApiError('Connection refused', 0)
    expect(error.isRetryable).toBe(true)
  })

  it('creates retryable error for status 408', () => {
    const error = createApiError('Timeout', 408)
    expect(error.isRetryable).toBe(true)
  })

  it('creates retryable error for status 500', () => {
    const error = createApiError('Internal server error', 500)
    expect(error.isRetryable).toBe(true)
  })

  it('creates non-retryable error for status 400', () => {
    const error = createApiError('Bad request', 400)
    expect(error.isRetryable).toBe(false)
  })

  it('creates non-retryable error for status 401', () => {
    const error = createApiError('Unauthorized', 401)
    expect(error.isRetryable).toBe(false)
  })

  it('creates non-retryable error for status 404', () => {
    const error = createApiError('Not found', 404)
    expect(error.isRetryable).toBe(false)
  })
})
