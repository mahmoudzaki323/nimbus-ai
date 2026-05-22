/**
 * IPC Handlers Integration Tests
 *
 * Tests the 30+ IPC handlers in src/main/ipc-handlers.ts covering:
 * - Window controls (minimize, maximize, close, floating)
 * - Session lifecycle (start, stop, state)
 * - AI handlers (analysis retrieval, status)
 * - Question handlers (answer, dismiss, snooze with session awareness)
 * - Permission checks and requests
 * - Sync status
 * - Glass effect handlers
 * - App info and utilities
 */

import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import type { BrowserWindow } from 'electron'

// ============================================================================
// Mocks (hoisted to be available during module initialization)
// ============================================================================

const mocks = vi.hoisted(() => {
  const mockHandlers = new Map<string, Function>()
  const mockBrowserWindows: BrowserWindow[] = []

  // Mock systemPreferences
  const mockSystemPreferences = {
    getMediaAccessStatus: vi.fn((type: string) => 'granted'),
    isTrustedAccessibilityClient: vi.fn((prompt: boolean) => true),
  }

  // Mock screen
  const mockScreen = {
    getAllDisplays: vi.fn(() => [
      {
        id: 1,
        label: 'Built-in Display',
        bounds: { width: 1920, height: 1080, x: 0, y: 0 },
      },
    ]),
    getPrimaryDisplay: vi.fn(() => ({
      id: 1,
      label: 'Built-in Display',
      bounds: { width: 1920, height: 1080, x: 0, y: 0 },
    })),
    on: vi.fn(),
  }

  // Mock app
  const mockApp = {
    getVersion: vi.fn(() => '0.1.10'),
    getName: vi.fn(() => 'Nimbus'),
    getPath: vi.fn((name: string) => `/mock/path/${name}`),
    relaunch: vi.fn(),
    quit: vi.fn(),
  }

  // Mock net
  const mockNet = {
    fetch: vi.fn(),
  }

  // Mock shell
  const mockShell = {
    openExternal: vi.fn(() => Promise.resolve()),
    openPath: vi.fn(() => Promise.resolve('')),
  }

  // Create mock BrowserWindow factory
  function createMockBrowserWindow(): BrowserWindow {
    const mockWin = {
      isDestroyed: vi.fn(() => false),
      minimize: vi.fn(),
      maximize: vi.fn(),
      unmaximize: vi.fn(),
      isMaximized: vi.fn(() => false),
      isFullScreen: vi.fn(() => false),
      close: vi.fn(),
      hide: vi.fn(),
      show: vi.fn(),
      focus: vi.fn(),
      webContents: {
        send: vi.fn(),
      },
    } as unknown as BrowserWindow
    mockBrowserWindows.push(mockWin)
    return mockWin
  }

  // Service mocks
  const mockShowMainWindow = vi.fn()
  const mockHideMainWindow = vi.fn()
  const mockShowFloatingWindow = vi.fn()
  const mockHideFloatingWindow = vi.fn()
  const mockSetFloatingWindowMode = vi.fn()
  const mockIsGlassSupported = vi.fn(() => true)
  const mockGetGlassPlatformInfo = vi.fn(() => ({
    platform: 'darwin',
    supported: true,
    enabled: true,
    reducedTransparency: false,
  }))

  const mockSessionManager = {
    getState: vi.fn(() => null),
    getLatestAnalysis: vi.fn(() => null),
    isActive: vi.fn(() => false),
    start: vi.fn(),
    addAnsweredQuestion: vi.fn(),
  }

  const mockDatabase = {
    getAnalysesForWorkflow: vi.fn(() => []),
    getAnalysisByCaptureId: vi.fn(() => null),
    getWorkflowDetail: vi.fn(() => null),
    getQuestionForUser: vi.fn(() => null),
    answerPendingQuestionForUser: vi.fn(() => null),
    dismissPendingQuestionForUser: vi.fn(() => null),
    snoozePendingQuestionForUser: vi.fn(() => null),
    getPendingQuestionsForUser: vi.fn(() => []),
    getQuestionStatsForUser: vi.fn(() => ({
      total: 0,
      pending: 0,
      answered: 0,
      expired: 0,
      dismissed: 0,
      answeredToday: 0,
      askedToday: 0,
    })),
  }

  const mockGetCurrentUser = vi.fn(() => Promise.resolve({ id: 'user-123', email: 'test@example.com' }))
  const mockGetAccessToken = vi.fn(() => Promise.resolve('mock-token'))
  const mockIsTokenStorageSecure = vi.fn(() => true)

  const mockStartRecording = vi.fn(() => ({
    success: true,
    state: 'recording',
    workflowSessionId: 'ws-123',
    aiSessionId: 'ai-456',
  }))
  const mockStopRecording = vi.fn(() => ({
    success: true,
    state: 'stopped',
    workflowSessionId: 'ws-123',
    aiSessionId: 'ai-456',
  }))

  const mockSessionAIOrchestrator = {
    onQuestionAnswered: vi.fn(),
  }

  const mockGetApiBaseUrl = vi.fn(() => 'https://api.example.com')
  const mockCheckAndRerunPromptB = vi.fn(() => Promise.resolve())
  const mockGetLogDirPath = vi.fn(() => '/mock/logs')
  const mockGetLogFiles = vi.fn(() => ['main.log', 'renderer.log'])
  const mockTrackEvent = vi.fn()

  return {
    mockHandlers,
    mockBrowserWindows,
    mockSystemPreferences,
    mockScreen,
    mockApp,
    mockNet,
    mockShell,
    createMockBrowserWindow,
    mockShowMainWindow,
    mockHideMainWindow,
    mockShowFloatingWindow,
    mockHideFloatingWindow,
    mockSetFloatingWindowMode,
    mockIsGlassSupported,
    mockGetGlassPlatformInfo,
    mockSessionManager,
    mockDatabase,
    mockGetCurrentUser,
    mockGetAccessToken,
    mockIsTokenStorageSecure,
    mockStartRecording,
    mockStopRecording,
    mockSessionAIOrchestrator,
    mockGetApiBaseUrl,
    mockCheckAndRerunPromptB,
    mockGetLogDirPath,
    mockGetLogFiles,
    mockTrackEvent,
  }
})

vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: Function) => {
      mocks.mockHandlers.set(channel, handler)
    }),
  },
  BrowserWindow: {
    getAllWindows: vi.fn(() => mocks.mockBrowserWindows),
  },
  systemPreferences: mocks.mockSystemPreferences,
  screen: mocks.mockScreen,
  app: mocks.mockApp,
  net: mocks.mockNet,
  shell: mocks.mockShell,
}))

vi.mock('./window-manager', () => ({
  showMainWindow: () => mocks.mockShowMainWindow(),
  hideMainWindow: () => mocks.mockHideMainWindow(),
}))

vi.mock('./floating-window', () => ({
  showFloatingWindow: (opts: unknown) => mocks.mockShowFloatingWindow(opts),
  hideFloatingWindow: () => mocks.mockHideFloatingWindow(),
  setFloatingWindowMode: (mode: string) => mocks.mockSetFloatingWindowMode(mode),
}))

vi.mock('./liquid-glass', () => ({
  isGlassSupported: () => mocks.mockIsGlassSupported(),
  getGlassPlatformInfo: () => mocks.mockGetGlassPlatformInfo(),
}))

vi.mock('./ai/session', () => ({
  sessionManager: mocks.mockSessionManager,
}))

vi.mock('./storage/database', () => mocks.mockDatabase)

vi.mock('./auth', () => ({
  getCurrentUser: () => mocks.mockGetCurrentUser(),
  getAccessToken: () => mocks.mockGetAccessToken(),
  areTokensExpired: vi.fn(() => false),
  refreshTokens: vi.fn(() => Promise.resolve()),
}))

vi.mock('./auth/token-storage', () => ({
  isTokenStorageSecure: () => mocks.mockIsTokenStorageSecure(),
}))

vi.mock('./recording-control', () => ({
  startRecording: (opts?: unknown) => mocks.mockStartRecording(opts),
  stopRecording: () => mocks.mockStopRecording(),
}))

vi.mock('./ai/session-ai-orchestrator', () => ({
  getSessionAIOrchestrator: () => mocks.mockSessionAIOrchestrator,
}))

vi.mock('./config', () => ({
  getApiBaseUrl: () => mocks.mockGetApiBaseUrl(),
}))

vi.mock('./questions/service', () => ({
  checkAndRerunPromptB: (workflowId: string) => mocks.mockCheckAndRerunPromptB(workflowId),
}))

vi.mock('./lib/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
  getLogDirPath: () => mocks.mockGetLogDirPath(),
  getLogFiles: () => mocks.mockGetLogFiles(),
}))

vi.mock('./lib/analytics', () => ({
  trackEvent: (event: string) => mocks.mockTrackEvent(event),
}))

// Import the module under test (after all mocks are set up)
import { registerIpcHandlers, checkPermissions } from './ipc-handlers'

// ============================================================================
// Helpers
// ============================================================================

function getHandler(channel: string): Function {
  const handler = mocks.mockHandlers.get(channel)
  if (!handler) throw new Error(`No handler registered for channel: ${channel}`)
  return handler
}

const mockEvent = {} as any

// ============================================================================
// Tests
// ============================================================================

describe('IPC Handlers', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.mockHandlers.clear()
    mocks.mockBrowserWindows.length = 0

    // Reset auth to authenticated by default
    mocks.mockGetCurrentUser.mockResolvedValue({ id: 'user-123', email: 'test@example.com' })
    mocks.mockGetAccessToken.mockResolvedValue('mock-token')

    registerIpcHandlers()
  })

  afterEach(() => {
    mocks.mockBrowserWindows.length = 0
  })

  // ==========================================================================
  // Window Control Handlers
  // ==========================================================================

  describe('Window Controls', () => {
    it('window:minimize minimizes the main window', async () => {
      const mockWin = mocks.createMockBrowserWindow()

      const handler = getHandler('window:minimize')
      await handler(mockEvent)

      expect(mockWin.minimize).toHaveBeenCalledOnce()
    })

    it('window:maximize toggles maximize state', async () => {
      const mockWin = mocks.createMockBrowserWindow()
      mockWin.isMaximized = vi.fn(() => false)

      const handler = getHandler('window:maximize')
      const result = await handler(mockEvent)

      expect(mockWin.maximize).toHaveBeenCalledOnce()
      expect(result).toBe(false)
    })

    it('window:maximize unmaximizes when already maximized', async () => {
      const mockWin = mocks.createMockBrowserWindow()
      mockWin.isMaximized = vi.fn(() => true)

      const handler = getHandler('window:maximize')
      const result = await handler(mockEvent)

      expect(mockWin.unmaximize).toHaveBeenCalledOnce()
      expect(result).toBe(true)
    })

    it('window:close hides on macOS', async () => {
      const originalPlatform = process.platform
      Object.defineProperty(process, 'platform', { value: 'darwin', writable: true })

      const mockWin = mocks.createMockBrowserWindow()

      const handler = getHandler('window:close')
      await handler(mockEvent)

      expect(mockWin.hide).toHaveBeenCalledOnce()
      expect(mockWin.close).not.toHaveBeenCalled()

      Object.defineProperty(process, 'platform', { value: originalPlatform, writable: true })
    })

    it('window:hide calls hideMainWindow', async () => {
      const handler = getHandler('window:hide')
      await handler(mockEvent)

      expect(mocks.mockHideMainWindow).toHaveBeenCalledOnce()
    })

    it('window:show calls showMainWindow', async () => {
      const handler = getHandler('window:show')
      await handler(mockEvent)

      expect(mocks.mockShowMainWindow).toHaveBeenCalledOnce()
    })

    it('window:show-floating shows floating window with options', async () => {
      const handler = getHandler('window:show-floating')
      await handler(mockEvent, { hideMain: true })

      expect(mocks.mockShowFloatingWindow).toHaveBeenCalledWith({ hideMain: true, focus: true })
    })

    it('window:show-floating defaults hideMain to false', async () => {
      const handler = getHandler('window:show-floating')
      await handler(mockEvent)

      expect(mocks.mockShowFloatingWindow).toHaveBeenCalledWith({ hideMain: false, focus: true })
    })

    it('window:hide-floating hides floating window', async () => {
      const handler = getHandler('window:hide-floating')
      await handler(mockEvent)

      expect(mocks.mockHideFloatingWindow).toHaveBeenCalledOnce()
    })

    it('window:set-floating-mode sets mode', async () => {
      const handler = getHandler('window:set-floating-mode')
      await handler(mockEvent, 'question')

      expect(mocks.mockSetFloatingWindowMode).toHaveBeenCalledWith('question')
    })

    it('window:is-maximized returns false when no window', async () => {
      const handler = getHandler('window:is-maximized')
      const result = await handler(mockEvent)

      expect(result).toBe(false)
    })

    it('window:is-fullscreen returns false when no window', async () => {
      const handler = getHandler('window:is-fullscreen')
      const result = await handler(mockEvent)

      expect(result).toBe(false)
    })

    it('window:get-traffic-light-position returns default position when no window', async () => {
      const handler = getHandler('window:get-traffic-light-position')
      const result = await handler(mockEvent)

      expect(result).toEqual({ x: 16, y: 18 })
    })

    it('handles no windows gracefully', () => {
      // Clear all windows
      mocks.mockBrowserWindows.length = 0

      const handler = getHandler('window:minimize')
      // Should not throw when no windows exist
      expect(() => handler(mockEvent)).not.toThrow()
    })
  })

  // ==========================================================================
  // Session Handlers
  // ==========================================================================

  describe('Session Handlers', () => {
    it('session:start starts recording successfully', async () => {
      mocks.mockStartRecording.mockReturnValue({
        success: true,
        state: 'recording',
        workflowSessionId: 'ws-123',
        aiSessionId: 'ai-456',
      })

      const handler = getHandler('session:start')
      const result = await handler(mockEvent)

      expect(result).toEqual({
        success: true,
        state: 'recording',
        workflowId: 'ai-456',
        workflowSessionId: 'ws-123',
        aiSessionId: 'ai-456',
      })
      expect(mocks.mockStartRecording).toHaveBeenCalledOnce()
    })

    it('session:start handles errors', async () => {
      mocks.mockStartRecording.mockReturnValue({
        success: false,
        state: 'stopped',
        error: 'Permission denied',
      })

      const handler = getHandler('session:start')
      const result = await handler(mockEvent)

      expect(result).toEqual({
        success: false,
        state: 'stopped',
        error: 'Permission denied',
        workflowId: null,
        workflowSessionId: null,
        aiSessionId: null,
      })
    })

    it('session:stop stops recording successfully', async () => {
      mocks.mockStopRecording.mockReturnValue({
        success: true,
        state: 'stopped',
        workflowSessionId: 'ws-123',
        aiSessionId: 'ai-456',
      })

      const handler = getHandler('session:stop')
      const result = await handler(mockEvent)

      expect(result).toEqual({
        success: true,
        state: 'stopped',
        workflowId: 'ai-456',
        workflowSessionId: 'ws-123',
        aiSessionId: 'ai-456',
      })
      expect(mocks.mockStopRecording).toHaveBeenCalledOnce()
    })

    it('session:getState returns session state', async () => {
      const mockState = { id: 'session-123', status: 'recording', startedAt: Date.now() }
      mocks.mockSessionManager.getState.mockReturnValue(mockState)

      const handler = getHandler('session:getState')
      const result = await handler(mockEvent)

      expect(result).toEqual(mockState)
    })
  })

  // ==========================================================================
  // AI Handlers
  // ==========================================================================

  describe('AI Handlers', () => {
    it('ai:getLatestAnalysis returns latest analysis', async () => {
      const mockAnalysis = { understanding: 'Test understanding', confidence: 0.9 }
      mocks.mockSessionManager.getLatestAnalysis.mockReturnValue(mockAnalysis)

      const handler = getHandler('ai:getLatestAnalysis')
      const result = await handler(mockEvent)

      expect(result).toEqual(mockAnalysis)
    })

    it('ai:getAnalysesForWorkflow returns analyses for workflow', async () => {
      const mockAnalyses = [
        { id: 'a1', workflow_id: 'w1', understanding: 'Step 1' },
        { id: 'a2', workflow_id: 'w1', understanding: 'Step 2' },
      ]
      mocks.mockDatabase.getAnalysesForWorkflow.mockReturnValue(mockAnalyses)

      const handler = getHandler('ai:getAnalysesForWorkflow')
      const result = await handler(mockEvent, 'w1')

      expect(result).toEqual(mockAnalyses)
      expect(mocks.mockDatabase.getAnalysesForWorkflow).toHaveBeenCalledWith('w1')
    })

    it('ai:getAnalysisForCapture returns analysis for capture', async () => {
      const mockAnalysis = { id: 'a1', capture_id: 'c1', understanding: 'Test' }
      mocks.mockDatabase.getAnalysisByCaptureId.mockReturnValue(mockAnalysis)

      const handler = getHandler('ai:getAnalysisForCapture')
      const result = await handler(mockEvent, 'c1')

      expect(result).toEqual(mockAnalysis)
      expect(mocks.mockDatabase.getAnalysisByCaptureId).toHaveBeenCalledWith('c1')
    })

    it('ai:getStatus returns "analyzing" when session active', async () => {
      mocks.mockSessionManager.isActive.mockReturnValue(true)

      const handler = getHandler('ai:getStatus')
      const result = await handler(mockEvent)

      expect(result).toBe('analyzing')
    })

    it('ai:getStatus returns "processing_session" when processing', async () => {
      mocks.mockSessionManager.isActive.mockReturnValue(false)
      mocks.mockSessionManager.getState.mockReturnValue({ status: 'processing' })

      const handler = getHandler('ai:getStatus')
      const result = await handler(mockEvent)

      expect(result).toBe('processing_session')
    })

    it('ai:getStatus returns "idle" when not active', async () => {
      mocks.mockSessionManager.isActive.mockReturnValue(false)
      mocks.mockSessionManager.getState.mockReturnValue(null)

      const handler = getHandler('ai:getStatus')
      const result = await handler(mockEvent)

      expect(result).toBe('idle')
    })
  })

  // ==========================================================================
  // Question Handlers
  // ==========================================================================

  describe('Question Handlers', () => {
    it('questions:answer answers pending question successfully', async () => {
      const mockQuestion = {
        id: 'q1',
        workflow_id: 'w1',
        question_text: 'What is the goal?',
        status: 'answered',
        user_id: 'user-123',
        analysis_id: 'a-1',
      }
      mocks.mockDatabase.answerPendingQuestionForUser.mockReturnValue(mockQuestion)
      mocks.mockSessionManager.isActive.mockReturnValue(true)

      const handler = getHandler('questions:answer')
      const result = await handler(mockEvent, { questionId: 'q1', answer: 'Deploy app' })

      expect(result).toEqual({ success: true })
      expect(mocks.mockDatabase.answerPendingQuestionForUser).toHaveBeenCalledWith('q1', 'user-123', 'Deploy app')
      expect(mocks.mockSessionManager.addAnsweredQuestion).toHaveBeenCalledWith({
        questionId: 'q1',
        questionText: 'What is the goal?',
        answer: 'Deploy app',
        answeredAt: expect.any(Number),
        analysisId: 'a-1',
      })
      expect(mocks.mockSessionAIOrchestrator.onQuestionAnswered).toHaveBeenCalled()
      expect(mocks.mockCheckAndRerunPromptB).toHaveBeenCalledWith('w1')
    })

    it('questions:answer handles question not found', async () => {
      mocks.mockDatabase.answerPendingQuestionForUser.mockReturnValue(null)
      mocks.mockDatabase.getQuestionForUser.mockReturnValue(null)

      const handler = getHandler('questions:answer')
      const result = await handler(mockEvent, { questionId: 'q1', answer: 'Test' })

      expect(result).toEqual({ success: false, error: 'Question not found' })
    })

    it('questions:answer handles already processed question', async () => {
      mocks.mockDatabase.answerPendingQuestionForUser.mockReturnValue(null)
      mocks.mockDatabase.getQuestionForUser.mockReturnValue({ id: 'q1', status: 'answered' })

      const handler = getHandler('questions:answer')
      const result = await handler(mockEvent, { questionId: 'q1', answer: 'Test' })

      expect(result).toEqual({ success: false, error: 'Question already processed' })
    })

    it('questions:answer handles unauthenticated user', async () => {
      mocks.mockGetCurrentUser.mockResolvedValue(null)

      const handler = getHandler('questions:answer')
      const result = await handler(mockEvent, { questionId: 'q1', answer: 'Test' })

      expect(result).toEqual({ success: false, error: 'User not authenticated' })
    })

    it('questions:dismiss dismisses pending question successfully', async () => {
      const mockQuestion = { id: 'q1', workflow_id: 'w1', status: 'dismissed', user_id: 'user-123' }
      mocks.mockDatabase.dismissPendingQuestionForUser.mockReturnValue(mockQuestion)

      const handler = getHandler('questions:dismiss')
      const result = await handler(mockEvent, 'q1')

      expect(result).toEqual({ success: true })
      expect(mocks.mockDatabase.dismissPendingQuestionForUser).toHaveBeenCalledWith('q1', 'user-123')
      expect(mocks.mockCheckAndRerunPromptB).toHaveBeenCalledWith('w1')
    })

    it('questions:snooze snoozes question for default 1 hour', async () => {
      const mockQuestion = { id: 'q1', workflow_id: 'w1', status: 'pending', user_id: 'user-123' }
      mocks.mockDatabase.snoozePendingQuestionForUser.mockReturnValue(mockQuestion)

      const handler = getHandler('questions:snooze')
      const result = await handler(mockEvent, { questionId: 'q1' })

      expect(result).toEqual({ success: true })
      expect(mocks.mockDatabase.snoozePendingQuestionForUser).toHaveBeenCalledWith(
        'q1',
        'user-123',
        expect.any(Number)
      )
    })

    it('questions:snooze snoozes question for custom hours', async () => {
      const mockQuestion = { id: 'q1', workflow_id: 'w1', status: 'pending', user_id: 'user-123' }
      mocks.mockDatabase.snoozePendingQuestionForUser.mockReturnValue(mockQuestion)

      const handler = getHandler('questions:snooze')
      await handler(mockEvent, { questionId: 'q1', hours: 3 })

      expect(mocks.mockDatabase.snoozePendingQuestionForUser).toHaveBeenCalled()
      const [, , snoozedUntil] = mocks.mockDatabase.snoozePendingQuestionForUser.mock.calls[0]
      const now = Date.now()
      const threeHours = 3 * 60 * 60 * 1000
      expect(snoozedUntil).toBeGreaterThan(now)
      expect(snoozedUntil).toBeLessThanOrEqual(now + threeHours + 100) // 100ms tolerance
    })

    it('questions:get-question returns normalized question', async () => {
      const mockQuestion = {
        id: 'q1',
        question_text: 'Test?',
        suggested_answers: '["Yes", "No"]',
        user_id: 'user-123',
      }
      mocks.mockDatabase.getQuestionForUser.mockReturnValue(mockQuestion)

      const handler = getHandler('questions:get-question')
      const result = await handler(mockEvent, 'q1')

      expect(result).toEqual({
        id: 'q1',
        question_text: 'Test?',
        suggested_answers: ['Yes', 'No'],
        user_id: 'user-123',
      })
    })

    it('questions:get-pending returns pending questions with count', async () => {
      const mockQuestions = [
        { id: 'q1', question_text: 'Q1?', suggested_answers: ['A', 'B'] },
        { id: 'q2', question_text: 'Q2?', suggested_answers: undefined },
      ]
      mocks.mockDatabase.getPendingQuestionsForUser.mockReturnValue(mockQuestions)

      const handler = getHandler('questions:get-pending')
      const result = await handler(mockEvent)

      expect(result).toEqual({ questions: mockQuestions, count: 2 })
    })

    it('questions:get-stats returns stats for user', async () => {
      const mockStats = {
        total: 10,
        pending: 2,
        answered: 5,
        expired: 2,
        dismissed: 1,
        answeredToday: 1,
        askedToday: 2,
      }
      mocks.mockDatabase.getQuestionStatsForUser.mockReturnValue(mockStats)

      const handler = getHandler('questions:get-stats')
      const result = await handler(mockEvent)

      expect(result).toEqual(mockStats)
    })
  })

  // ==========================================================================
  // Permission Handlers
  // ==========================================================================

  describe('Permission Handlers', () => {
    it('permissions:check returns permission status', async () => {
      mocks.mockSystemPreferences.getMediaAccessStatus.mockReturnValue('granted')
      mocks.mockSystemPreferences.isTrustedAccessibilityClient.mockReturnValue(true)

      const handler = getHandler('permissions:check')
      const result = await handler(mockEvent)

      expect(result).toEqual({
        screenRecording: 'granted',
        accessibility: 'granted',
      })
    })

    it('checkPermissions returns granted on non-macOS', () => {
      const originalPlatform = process.platform
      Object.defineProperty(process, 'platform', { value: 'win32', writable: true })

      const result = checkPermissions()

      expect(result).toEqual({
        screenRecording: 'granted',
        accessibility: 'granted',
      })

      Object.defineProperty(process, 'platform', { value: originalPlatform, writable: true })
    })

    it('permissions:request-screen-recording opens settings on macOS', async () => {
      const originalPlatform = process.platform
      Object.defineProperty(process, 'platform', { value: 'darwin', writable: true })

      mocks.mockSystemPreferences.getMediaAccessStatus.mockReturnValue('denied')

      const handler = getHandler('permissions:request-screen-recording')
      const result = await handler(mockEvent)

      expect(result).toBe(false)
      expect(mocks.mockShell.openExternal).toHaveBeenCalledWith(
        'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
      )

      Object.defineProperty(process, 'platform', { value: originalPlatform, writable: true })
    })

    it('permissions:request-accessibility returns status', async () => {
      const originalPlatform = process.platform
      Object.defineProperty(process, 'platform', { value: 'darwin', writable: true })

      mocks.mockSystemPreferences.isTrustedAccessibilityClient.mockReturnValue(true)

      const handler = getHandler('permissions:request-accessibility')
      const result = await handler(mockEvent)

      expect(result).toBe(true)

      Object.defineProperty(process, 'platform', { value: originalPlatform, writable: true })
    })

    it('permissions:finalize-and-relaunch relaunches and quits the app', async () => {
      const handler = getHandler('permissions:finalize-and-relaunch')
      const result = await handler(mockEvent)

      expect(result).toEqual({ success: true })
      expect(mocks.mockApp.relaunch).toHaveBeenCalledOnce()
      expect(mocks.mockApp.quit).toHaveBeenCalledOnce()
    })

    it('permissions:finalize-and-relaunch returns failure when relaunch throws', async () => {
      mocks.mockApp.relaunch.mockImplementationOnce(() => {
        throw new Error('relaunch failed')
      })

      const handler = getHandler('permissions:finalize-and-relaunch')
      const result = await handler(mockEvent)

      expect(result).toEqual({ success: false, error: 'relaunch failed' })
      expect(mocks.mockApp.quit).not.toHaveBeenCalled()
    })
  })

  // ==========================================================================
  // Sync Status Handlers
  // ==========================================================================

  describe('Sync Status', () => {
    it('sync:status returns sync status', async () => {
      const handler = getHandler('sync:status')
      const result = await handler(mockEvent)

      expect(result).toEqual({
        synced: 0,
        pending: 0,
        lastSync: null,
        isOnline: true,
      })
    })
  })

  // ==========================================================================
  // Glass Effect Handlers
  // ==========================================================================

  describe('Glass Effect Handlers', () => {
    it('glass:is-supported returns support status', async () => {
      mocks.mockIsGlassSupported.mockReturnValue(true)

      const handler = getHandler('glass:is-supported')
      const result = await handler(mockEvent)

      expect(result).toBe(true)
    })

    it('glass:is-supported handles errors gracefully', async () => {
      mocks.mockIsGlassSupported.mockImplementation(() => {
        throw new Error('Module not found')
      })

      const handler = getHandler('glass:is-supported')
      const result = await handler(mockEvent)

      expect(result).toBe(false)
    })

    it('glass:get-platform-info returns platform info', async () => {
      const mockInfo = {
        platform: 'darwin',
        supported: true,
        enabled: true,
        reducedTransparency: false,
      }
      mocks.mockGetGlassPlatformInfo.mockReturnValue(mockInfo)

      const handler = getHandler('glass:get-platform-info')
      const result = await handler(mockEvent)

      expect(result).toEqual(mockInfo)
    })

    it('glass:get-platform-info handles errors gracefully', async () => {
      mocks.mockGetGlassPlatformInfo.mockImplementation(() => {
        throw new Error('Error')
      })

      const handler = getHandler('glass:get-platform-info')
      const result = await handler(mockEvent)

      expect(result).toEqual({
        platform: process.platform,
        supported: false,
        enabled: false,
        reducedTransparency: false,
      })
    })
  })

  // ==========================================================================
  // App Info Handlers
  // ==========================================================================

  describe('App Info Handlers', () => {
    it('app:get-version returns version', async () => {
      const handler = getHandler('app:get-version')
      const result = await handler(mockEvent)

      expect(result).toBe('0.1.10')
    })

    it('app:get-name returns app name', async () => {
      const handler = getHandler('app:get-name')
      const result = await handler(mockEvent)

      expect(result).toBe('Nimbus')
    })

    it('app:get-path returns allowed path', async () => {
      const handler = getHandler('app:get-path')
      const result = await handler(mockEvent, 'userData')

      expect(result).toBe('/mock/path/userData')
    })

    it('app:get-path throws on disallowed path', async () => {
      const handler = getHandler('app:get-path')

      // Handler throws synchronously, but we wrap in try-catch for consistency
      try {
        await handler(mockEvent, 'exe')
        expect.fail('Expected handler to throw')
      } catch (error) {
        expect(error).toBeInstanceOf(Error)
        expect((error as Error).message).toContain("Access to path 'exe' is not allowed")
      }
    })

    it('app:get-log-path returns log directory path', async () => {
      const handler = getHandler('app:get-log-path')
      const result = await handler(mockEvent)

      expect(result).toBe('/mock/logs')
    })

    it('app:get-log-files returns log files', async () => {
      const handler = getHandler('app:get-log-files')
      const result = await handler(mockEvent)

      expect(result).toEqual(['main.log', 'renderer.log'])
    })

    it('app:open-log-directory opens log directory', async () => {
      const handler = getHandler('app:open-log-directory')
      await handler(mockEvent)

      expect(mocks.mockShell.openPath).toHaveBeenCalledWith('/mock/logs')
    })
  })

  // ==========================================================================
  // Screen Handlers
  // ==========================================================================

  describe('Screen Handlers', () => {
    it('screens:get-all returns all displays', async () => {
      const handler = getHandler('screens:get-all')
      const result = await handler(mockEvent)

      expect(result).toEqual([
        {
          id: '1',
          name: 'Built-in Display',
          primary: true,
          width: 1920,
          height: 1080,
        },
      ])
    })
  })

  // ==========================================================================
  // Recording Handlers
  // ==========================================================================

  describe('Recording Handlers', () => {
    // NOTE: recording:start performs quota checks via dynamic import of sync/api-client,
    // which can't be mocked with vi.hoisted(). Testing quota logic requires end-to-end tests.
    it('recording:start calls startRecording', async () => {
      mocks.mockStartRecording.mockReturnValue({
        success: true,
        state: 'recording',
        workflowSessionId: 'ws-123',
        aiSessionId: 'ai-456',
      })

      const handler = getHandler('recording:start')
      const result = await handler(mockEvent, { workflowName: 'Test Workflow' })

      expect(result.workflowId).toBe('ai-456')
      expect(result.workflowSessionId).toBe('ws-123')
    })

    it('recording:stop stops recording', async () => {
      const handler = getHandler('recording:stop')
      const result = await handler(mockEvent)

      expect(result).toEqual({
        success: true,
        state: 'stopped',
        workflowId: 'ai-456',
        workflowSessionId: 'ws-123',
        aiSessionId: 'ai-456',
      })
      expect(mocks.mockStopRecording).toHaveBeenCalledOnce()
    })
  })

  // ==========================================================================
  // API Key Generation
  // ==========================================================================

  describe('API Key Generation', () => {
    it('api-keys:generate creates API key successfully', async () => {
      mocks.mockNet.fetch.mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ data: { key: 'nmbs_test_key_123' } }),
      })

      const handler = getHandler('api-keys:generate')
      const result = await handler(mockEvent)

      expect(result).toEqual({ success: true, key: 'nmbs_test_key_123' })
      expect(mocks.mockTrackEvent).toHaveBeenCalledWith('mcp_key_generated')
    })

    it('api-keys:generate handles unauthenticated user', async () => {
      mocks.mockGetAccessToken.mockResolvedValue(null)

      const handler = getHandler('api-keys:generate')
      const result = await handler(mockEvent)

      expect(result).toEqual({
        success: false,
        error: 'Not authenticated. Please sign in first.',
      })
    })

    it('api-keys:generate handles backend errors', async () => {
      mocks.mockNet.fetch.mockResolvedValue({
        ok: false,
        status: 500,
        json: () => Promise.resolve({ error: { message: 'Internal server error' } }),
      })

      const handler = getHandler('api-keys:generate')
      const result = await handler(mockEvent)

      expect(result.success).toBe(false)
      expect(result.error).toContain('Internal server error')
    })
  })

  // ==========================================================================
  // Usage Handlers
  // ==========================================================================

  describe('Usage Handlers', () => {
    // NOTE: usage handlers call getSyncApiClient() via dynamic import,
    // which can't be mocked with vi.hoisted(). Testing requires end-to-end tests.
    it('usage:get-current handles unauthenticated user', async () => {
      mocks.mockGetCurrentUser.mockResolvedValue(null)

      const handler = getHandler('usage:get-current')
      const result = await handler(mockEvent)

      expect(result).toEqual({ success: false, error: 'not_authenticated' })
    })
  })

  // ==========================================================================
  // Subscription Handlers
  // ==========================================================================

  describe('Subscription Handlers', () => {
    // NOTE: subscription handlers call getSyncApiClient() via dynamic import,
    // which can't be mocked with vi.hoisted(). Testing requires end-to-end tests.
    it('subscription handlers are registered', () => {
      expect(mocks.mockHandlers.has('subscription:create-checkout')).toBe(true)
      expect(mocks.mockHandlers.has('subscription:create-portal')).toBe(true)
      expect(mocks.mockHandlers.has('subscription:get-status')).toBe(true)
    })
  })

  // ==========================================================================
  // Storage Handlers
  // ==========================================================================

  describe('Storage Handlers', () => {
    it('storage:get-workflow-detail returns workflow detail', async () => {
      const mockDetail = {
        workflow: { id: 'w1', name: 'Test Workflow' },
        captures: [],
        analyses: [],
      }
      mocks.mockDatabase.getWorkflowDetail.mockReturnValue(mockDetail)

      const handler = getHandler('storage:get-workflow-detail')
      const result = await handler(mockEvent, 'w1')

      expect(result).toEqual(mockDetail)
      expect(mocks.mockDatabase.getWorkflowDetail).toHaveBeenCalledWith('w1')
    })
  })

  // ==========================================================================
  // Auth Handlers
  // ==========================================================================

  describe('Auth Handlers', () => {
    it('auth:is-storage-secure returns storage security status', async () => {
      mocks.mockIsTokenStorageSecure.mockReturnValue(true)

      const handler = getHandler('auth:is-storage-secure')
      const result = await handler(mockEvent)

      expect(result).toBe(true)
    })
  })

  // ==========================================================================
  // Shell Handlers
  // ==========================================================================

  describe('Shell Handlers', () => {
    it('shell:open-external opens https URLs', async () => {
      const handler = getHandler('shell:open-external')
      const result = await handler(mockEvent, 'https://example.com')

      expect(result).toBe(true)
      expect(mocks.mockShell.openExternal).toHaveBeenCalledWith('https://example.com')
    })

    it('shell:open-external opens mailto URLs', async () => {
      const handler = getHandler('shell:open-external')
      const result = await handler(mockEvent, 'mailto:test@example.com')

      expect(result).toBe(true)
      expect(mocks.mockShell.openExternal).toHaveBeenCalledWith('mailto:test@example.com')
    })

    it('shell:open-external rejects invalid URLs', async () => {
      const handler = getHandler('shell:open-external')
      const result = await handler(mockEvent, 'file:///etc/passwd')

      expect(result).toBe(false)
      expect(mocks.mockShell.openExternal).not.toHaveBeenCalled()
    })
  })

  // ==========================================================================
  // Tray Status Handlers
  // ==========================================================================

  describe('Tray Status', () => {
    it('tray:get-status returns paused state by default', async () => {
      const handler = getHandler('tray:get-status')
      const result = await handler(mockEvent)

      expect(result).toEqual({
        state: 'paused',
        captureCount: 0,
        lastSyncTime: null,
      })
    })
  })
})
