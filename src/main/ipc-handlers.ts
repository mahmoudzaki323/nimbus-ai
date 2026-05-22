import { ipcMain, BrowserWindow, systemPreferences, app, net, screen, shell } from 'electron'
import { hideMainWindow, showMainWindow } from './window-manager'
import { showFloatingWindow, hideFloatingWindow, minimizeFloatingWindow, setFloatingWindowMode } from './floating-window'
import { isGlassSupported, getGlassPlatformInfo } from './liquid-glass'
import { sessionManager } from './ai/session'
import * as database from './storage/database'
import { getCurrentUser } from './auth'
import { isTokenStorageSecure } from './auth/token-storage'
import {
  startRecording,
  stopRecording
} from './recording-control'
import { getSessionAIOrchestrator } from './ai/session-ai-orchestrator'
import { getApiBaseUrl } from './config'
import { checkAndRerunPromptB } from './questions/service'
import { createLogger, getLogDirPath, getLogFiles } from './lib/logger'
import { trackEvent } from './lib/analytics'
import { isQuotaExceeded, getQuotaPeriodEnd, setQuotaExceeded, refreshQuotaCache } from './quota-cache'

/**
 * IPC Channels for Nimbus
 *
 * Window controls:
 * - window:minimize
 * - window:maximize
 * - window:close
 * - window:show-floating
 * - window:hide-floating
 *
 * Tray/Status:
 * - tray:status-update
 *
 * Capture controls:
 * - capture:start (handled by capture/ipc.ts)
 * - capture:pause (handled by capture/ipc.ts)
 * - capture:resume (handled by capture/ipc.ts)
 * - capture:stop (handled by capture/ipc.ts)
 *
 * Session/AI:
 * - session:start
 * - session:stop
 * - session:getState
 * - ai:getLatestAnalysis
 * - ai:getAnalysesForWorkflow
 * - ai:getStatus
 *
 * Questions (modified):
 * - questions:answer (updated for session)
 * - questions:dismiss (updated for session)
 *
 * Sync:
 * - sync:status
 *
 * Permissions:
 * - permissions:check
 * - permissions:request
 *
 * Note: Capture engine IPC handlers are in capture/ipc.ts to avoid duplication
 */

export interface TrayStatus {
  state: 'recording' | 'paused' | 'syncing' | 'error'
  captureCount: number
  lastSyncTime: Date | null
}

export interface SyncStatus {
  synced: number
  pending: number
  lastSync: string | null
  isOnline: boolean
}

export interface PermissionsStatus {
  screenRecording: 'granted' | 'denied' | 'not-determined'
  accessibility: 'granted' | 'denied' | 'not-determined'
}

type QuestionLike = {
  suggested_answers?: unknown
}

function normalizeSuggestedAnswersValue(value: unknown): string[] | undefined {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string')
  }

  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown
      if (Array.isArray(parsed)) {
        return parsed.filter((item): item is string => typeof item === 'string')
      }
    } catch {
      return undefined
    }
  }

  return undefined
}

function normalizeQuestionPayload<T extends QuestionLike>(question: T): T & { suggested_answers?: string[] } {
  const normalized = normalizeSuggestedAnswersValue(question.suggested_answers)
  if (normalized) {
    return { ...question, suggested_answers: normalized }
  }
  return { ...question, suggested_answers: undefined }
}

// Current app state
const appState = {
  isRecording: false,
  isPaused: false,
  captureCount: 0,
  lastSyncTime: null as Date | null,
  syncedCount: 0,
  pendingCount: 0
}
const log = createLogger('ipc')

/**
 * Get the main window instance
 */
function getMainWindow(): BrowserWindow | null {
  const windows = BrowserWindow.getAllWindows()
  return windows.length > 0 ? windows[0] : null
}

function sendToAllWindows(channel: string, payload?: unknown): void {
  const windows = BrowserWindow.getAllWindows()
  for (const win of windows) {
    if (!win.isDestroyed()) {
      win.webContents.send(channel, payload)
    }
  }
}

async function requireAuthenticatedUserId(): Promise<string> {
  const user = await getCurrentUser()
  if (!user?.id) {
    throw new Error('User not authenticated')
  }
  return user.id
}

/**
 * Send event to renderer process
 */
function sendToRenderer(channel: string, data: unknown): void {
  const mainWindow = getMainWindow()
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, data)
  }
}

/**
 * Register all IPC handlers
 */
export function registerIpcHandlers(): void {
  // ============================================
  // Window Control Handlers
  // ============================================

  ipcMain.handle('window:minimize', () => {
    const mainWindow = getMainWindow()
    if (mainWindow) {
      mainWindow.minimize()
    }
  })

  ipcMain.handle('window:maximize', () => {
    const mainWindow = getMainWindow()
    if (mainWindow) {
      if (mainWindow.isMaximized()) {
        mainWindow.unmaximize()
      } else {
        mainWindow.maximize()
      }
      return mainWindow.isMaximized()
    }
    return false
  })

  ipcMain.handle('window:close', () => {
    const mainWindow = getMainWindow()
    if (mainWindow) {
      // On macOS, hide instead of close (unless app is quitting)
      if (process.platform === 'darwin') {
        mainWindow.hide()
      } else {
        mainWindow.close()
      }
    }
  })

  ipcMain.handle('window:hide', () => {
    hideMainWindow()
  })

  ipcMain.handle('window:show', () => {
    showMainWindow()
  })

  ipcMain.handle('window:show-floating', (_event, options?: { hideMain?: boolean }) => {
    showFloatingWindow({ hideMain: options?.hideMain ?? false, focus: true })
  })

  ipcMain.handle('window:hide-floating', () => {
    hideFloatingWindow()
  })

  ipcMain.handle('window:minimize-floating', () => {
    minimizeFloatingWindow()
  })

  ipcMain.handle('window:set-floating-mode', (_event, mode: 'compact' | 'question') => {
    setFloatingWindowMode(mode)
  })

  ipcMain.handle('window:is-maximized', () => {
    const mainWindow = getMainWindow()
    return mainWindow ? mainWindow.isMaximized() : false
  })

  ipcMain.handle('window:is-fullscreen', () => {
    const mainWindow = getMainWindow()
    return mainWindow ? mainWindow.isFullScreen() : false
  })

  ipcMain.handle('window:get-traffic-light-position', () => {
    const mainWindow = getMainWindow()
    const position = (mainWindow as unknown as { getTrafficLightPosition?: () => { x: number; y: number } })
      ?.getTrafficLightPosition?.()
    return position ?? { x: 16, y: 18 }
  })

  // ============================================
  // Capture Control Handlers
  // ============================================
  // NOTE: Capture control handlers (capture:start, capture:stop, etc.)
  // are now handled in src/main/capture/ipc.ts to avoid duplication
  // and keep capture-related code modular.
  //
  // The capture/ipc.ts module is registered via registerCaptureIpcHandlers()
  // in src/main/index.ts and handles all capture engine IPC communication.

  // ============================================
  // Tray Status Handlers
  // ============================================

  ipcMain.handle('tray:get-status', (): TrayStatus => {
    let state: TrayStatus['state'] = 'paused'
    if (appState.isRecording && !appState.isPaused) {
      state = 'recording'
    } else if (appState.pendingCount > 0) {
      state = 'syncing'
    }

    return {
      state,
      captureCount: appState.captureCount,
      lastSyncTime: appState.lastSyncTime
    }
  })

  // ============================================
  // Sync Status Handlers (Legacy)
  // Note: Full sync IPC handlers are in sync/ipc.ts
  // Use sync:get-status for comprehensive sync status
  // ============================================

  ipcMain.handle('sync:status', (): SyncStatus => {
    return {
      synced: appState.syncedCount,
      pending: appState.pendingCount,
      lastSync: appState.lastSyncTime?.toISOString() ?? null,
      isOnline: true
    }
  })

  // ============================================
  // Captures Handlers (legacy - use storage:* channels)
  // Note: Main storage IPC is in storage/ipc.ts
  // ============================================

  ipcMain.handle('captures:get', (_event, _options?: { limit?: number; offset?: number }) => {
    // This handler is a fallback. Use storage:get-captures for full functionality.
    // Actual implementation is in storage/ipc.ts
    return []
  })

  ipcMain.handle('captures:delete', (_event, _id: string) => {
    // This handler is a fallback. Use storage:delete-capture for full functionality.
    return { success: true }
  })

  // ============================================
  // Settings Handlers (legacy - use storage:* channels)
  // Note: Main storage IPC is in storage/ipc.ts
  // ============================================

  ipcMain.handle('settings:get', () => {
    // This handler is a fallback. Use storage:get-settings for full functionality.
    return {
      capture_enabled: true,
      question_frequency: 'balanced',
      blocked_apps: [],
      blocked_urls: [],
      sensitive_detection: true,
      retention_days: 90
    }
  })

  ipcMain.handle('settings:update', (_event, _settings: Record<string, unknown>) => {
    // This handler is a fallback. Use storage:update-settings for full functionality.
    return { success: true }
  })

  // ============================================
  // Permissions Handlers
  // ============================================

  ipcMain.handle('permissions:check', (): PermissionsStatus => {
    return checkPermissions()
  })

  ipcMain.handle('permissions:request-screen-recording', async () => {
    // On macOS, we can only check the status, not programmatically request
    // The user must grant permission through System Preferences
    if (process.platform === 'darwin') {
      const status = systemPreferences.getMediaAccessStatus('screen')
      if (status !== 'granted') {
        // Open System Preferences to the Screen Recording pane
        const { shell } = await import('electron')
        shell.openExternal(
          'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
        )
      }
      return status === 'granted'
    }
    return true
  })

  ipcMain.handle('permissions:request-accessibility', async () => {
    if (process.platform === 'darwin') {
      // Check if we have accessibility permissions
      const isTrusted = systemPreferences.isTrustedAccessibilityClient(true)
      return isTrusted
    }
    return true
  })

  ipcMain.handle('permissions:finalize-and-relaunch', () => {
    try {
      app.relaunch()
      // Use app.quit() so normal before-quit cleanup still runs.
      app.quit()
      return { success: true }
    } catch (error) {
      log.error(
        { error: error instanceof Error ? error.message : String(error) },
        'failed to relaunch app after permission grant'
      )
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to relaunch app'
      }
    }
  })

  // ============================================
  // App Info Handlers
  // ============================================

  ipcMain.handle('app:get-version', () => {
    return app.getVersion()
  })

  ipcMain.handle('app:get-name', () => {
    return app.getName()
  })

  ipcMain.handle('app:get-path', (_event, name: string) => {
    const allowedPaths = ['userData', 'appData', 'temp', 'logs'] as const
    if (!allowedPaths.includes(name as typeof allowedPaths[number])) {
      throw new Error(`Access to path '${name}' is not allowed`)
    }
    return app.getPath(name as Parameters<typeof app.getPath>[0])
  })

  ipcMain.handle('app:get-log-path', () => {
    return getLogDirPath()
  })

  ipcMain.handle('app:get-log-files', () => {
    return getLogFiles()
  })

  ipcMain.handle('app:open-log-directory', () => {
    shell.openPath(getLogDirPath())
  })

  // ============================================
  // Glass Effect Handlers (macOS only)
  // ============================================

  ipcMain.handle('glass:is-supported', () => {
    try {
      const result = isGlassSupported()
      console.log('[Glass IPC] isGlassSupported:', result)
      return result
    } catch (error) {
      console.error('[Glass IPC] Error:', error)
      return false
    }
  })

  ipcMain.handle('glass:get-platform-info', () => {
    try {
      return getGlassPlatformInfo()
    } catch {
      return {
        platform: process.platform,
        supported: false,
        enabled: false,
        reducedTransparency: false
      }
    }
  })

  // ============================================
  // Screen/Display Handlers
  // ============================================

  ipcMain.handle('screens:get-all', () => {
    const displays = screen.getAllDisplays()
    const primaryId = screen.getPrimaryDisplay().id
    return displays.map((display) => ({
      id: String(display.id),
      name: display.label || `Display ${display.id}`,
      primary: display.id === primaryId,
      width: display.bounds.width,
      height: display.bounds.height,
    }))
  })

  // Listen for display changes and notify renderer
  screen.on('display-added', () => {
    sendToAllWindows('screens:changed')
  })
  screen.on('display-removed', () => {
    sendToAllWindows('screens:changed')
  })

  // ============================================
  // Session Handlers
  // ============================================

  ipcMain.handle('session:start', () => {
    const result = startRecording()
    if (!result.success) {
      console.error('[IPC] Error starting session:', result.error)
      return {
        success: false,
        error: result.error ?? 'Unknown error',
        state: result.state,
        workflowId: result.aiSessionId ?? null,
        workflowSessionId: result.workflowSessionId ?? null,
        aiSessionId: result.aiSessionId ?? null
      }
    }

    return {
      success: true,
      workflowId: result.aiSessionId ?? null,
      workflowSessionId: result.workflowSessionId ?? null,
      aiSessionId: result.aiSessionId ?? null,
      state: result.state
    }
  })

  ipcMain.handle('session:stop', () => {
    const result = stopRecording()
    if (!result.success) {
      console.error('[IPC] Error stopping session:', result.error)
      return {
        success: false,
        error: result.error ?? 'Unknown error',
        state: result.state,
        workflowId: result.aiSessionId ?? null,
        workflowSessionId: result.workflowSessionId ?? null,
        aiSessionId: result.aiSessionId ?? null
      }
    }
    return {
      success: true,
      state: result.state,
      workflowId: result.aiSessionId ?? null,
      workflowSessionId: result.workflowSessionId ?? null,
      aiSessionId: result.aiSessionId ?? null
    }
  })

  ipcMain.handle('session:getState', () => {
    return sessionManager.getState()
  })

  // ============================================
  // AI Handlers
  // ============================================

  ipcMain.handle('ai:getLatestAnalysis', () => {
    return sessionManager.getLatestAnalysis()
  })

  ipcMain.handle('ai:getAnalysesForWorkflow', (_event, workflowId: string) => {
    return database.getAnalysesForWorkflow(workflowId)
  })

  ipcMain.handle('ai:getAnalysisForCapture', (_event, captureId: string) => {
    return database.getAnalysisByCaptureId(captureId)
  })

  ipcMain.handle('ai:getStatus', () => {
    // AI service status — returns 'idle' until session-ai.ts (Task 9) is wired up
    if (sessionManager.isActive()) {
      return 'analyzing'
    }
    const state = sessionManager.getState()
    if (state?.status === 'processing') {
      return 'processing_session'
    }
    return 'idle'
  })

  // ============================================
  // Workflow Detail Handler
  // ============================================

  ipcMain.handle('storage:get-workflow-detail', (_event, workflowId: string) => {
    return database.getWorkflowDetail(workflowId)
  })

  // ============================================
  // Recording Handlers (coordinated: capture engine + session manager)
  // ============================================

  ipcMain.handle('recording:start', async (_event, payload?: { workflowName?: string }) => {
    // Instant quota check from cache (no network calls)
    if (isQuotaExceeded()) {
      return {
        success: false,
        state: 'stopped',
        error: 'quota_exceeded',
        quotaExceeded: true,
        periodEnd: getQuotaPeriodEnd(),
        workflowId: null,
        workflowSessionId: null
      }
    }

    const result = startRecording({ workflowName: payload?.workflowName })
    if (!result.success) {
      console.error('[IPC] Error starting recording:', result.error)
      return {
        ...result,
        workflowId: result.aiSessionId ?? null,
        workflowSessionId: result.workflowSessionId ?? null
      }
    }

    return {
      ...result,
      workflowId: result.aiSessionId ?? null,
      workflowSessionId: result.workflowSessionId ?? null
    }
  })

  ipcMain.handle('recording:stop', async () => {
    const result = stopRecording()
    if (!result.success) {
      console.error('[IPC] Error stopping recording:', result.error)
    }
    // Refresh quota cache after session ends (usage may have changed)
    void refreshQuotaCache()
    return {
      ...result,
      workflowId: result.aiSessionId ?? null,
      workflowSessionId: result.workflowSessionId ?? null
    }
  })

  // ============================================
  // Question Handlers (session-aware)
  // ============================================

  ipcMain.handle('questions:answer', async (_event, payload: { questionId: string; answer: string }) => {
    try {
      const userId = await requireAuthenticatedUserId()

      // Atomic pending->answered transition (user-scoped).
      const question = database.answerPendingQuestionForUser(payload.questionId, userId, payload.answer)
      if (!question) {
        const existingQuestion = database.getQuestionForUser(payload.questionId, userId)
        if (!existingQuestion) {
          return { success: false, error: 'Question not found' }
        }
        if (existingQuestion.status !== 'pending') {
          return { success: false, error: 'Question already processed' }
        }
        return { success: false, error: 'Failed to answer question' }
      }

      // Record in active session if one exists
      if (sessionManager.isActive() || sessionManager.getState()?.status === 'processing') {
        sessionManager.addAnsweredQuestion({
          questionId: payload.questionId,
          questionText: question.question_text,
          answer: payload.answer,
          answeredAt: Date.now(),
          analysisId: question.analysis_id
        })
      }

      // Feed the answer into the session AI pipeline for next Prompt A context.
      getSessionAIOrchestrator().onQuestionAnswered({
        questionId: payload.questionId,
        questionText: question.question_text,
        answer: payload.answer,
        answeredAt: Date.now(),
        analysisId: question.analysis_id
      })

      sendToAllWindows('questions:answered', { questionId: payload.questionId, answer: payload.answer })
      sendToAllWindows('questions:updated')

      // Check if all questions for this workflow are now resolved → re-run Prompt B
      void checkAndRerunPromptB(question.workflow_id).catch((err) => {
        console.error('[IPC] Prompt B re-run check failed:', err)
      })

      return { success: true }
    } catch (error) {
      console.error('[IPC] Error answering question:', error)
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
    }
  })

  ipcMain.handle('questions:dismiss', async (_event, questionId: string) => {
    try {
      const userId = await requireAuthenticatedUserId()
      const question = database.dismissPendingQuestionForUser(questionId, userId)
      if (!question) {
        const existingQuestion = database.getQuestionForUser(questionId, userId)
        if (!existingQuestion) {
          return { success: false, error: 'Question not found' }
        }
        if (existingQuestion.status !== 'pending') {
          return { success: false, error: 'Question already processed' }
        }
        return { success: false, error: 'Failed to dismiss question' }
      }
      sendToAllWindows('questions:updated')

      // Check if all questions for this workflow are now resolved → re-run Prompt B
      void checkAndRerunPromptB(question.workflow_id).catch((err) => {
        console.error('[IPC] Prompt B re-run check failed:', err)
      })

      return { success: true }
    } catch (error) {
      console.error('[IPC] Error dismissing question:', error)
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
    }
  })

  ipcMain.handle('questions:get-question', async (_event, questionId: string) => {
    try {
      const userId = await requireAuthenticatedUserId()
      const question = database.getQuestionForUser(questionId, userId)
      if (!question) {
        return null
      }
      return normalizeQuestionPayload(question)
    } catch (error) {
      console.error('[IPC] Error fetching question:', error)
      return null
    }
  })

  ipcMain.handle('questions:get-pending', async () => {
    try {
      const userId = await requireAuthenticatedUserId()
      const questions = database.getPendingQuestionsForUser(userId)
      return { questions: questions.map((question) => normalizeQuestionPayload(question)), count: questions.length }
    } catch (error) {
      console.error('[IPC] Error fetching pending questions:', error)
      return { questions: [], count: 0 }
    }
  })

  ipcMain.handle('questions:get-stats', async () => {
    try {
      const userId = await requireAuthenticatedUserId()
      return database.getQuestionStatsForUser(userId)
    } catch (error) {
      console.error('[IPC] Error fetching question stats:', error)
      return { total: 0, pending: 0, answered: 0, expired: 0, dismissed: 0, answeredToday: 0, askedToday: 0 }
    }
  })

  // ============================================
  // API Key Generation Handler
  // ============================================

  ipcMain.handle('api-keys:generate', async () => {
    try {
      const { getAccessToken } = await import('./auth')
      const token = await getAccessToken()
      if (!token) {
        throw new Error('Not authenticated. Please sign in first.')
      }

      const baseUrl = getApiBaseUrl()
      const url = `${baseUrl}/api-keys`

      const response = await net.fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          name: 'MCP API Key',
          expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString()
        })
      })

      const json = await response.json() as { data?: { key?: string }; error?: { message?: string } }

      if (!response.ok) {
        throw new Error(json.error?.message || `Backend returned ${response.status}`)
      }

      const key = json.data?.key
      if (!key) {
        throw new Error('Backend did not return an API key')
      }

      void trackEvent('mcp_key_generated')
      return { success: true, key }
    } catch (error) {
      console.error('[IPC] Error generating API key:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to generate API key'
      }
    }
  })

  ipcMain.handle('usage:get-current', async () => {
    try {
      // Check auth before making the API call
      const user = await getCurrentUser()
      if (!user?.id) {
        return { success: false, error: 'not_authenticated' }
      }

      const { getSyncApiClient } = await import('./sync/api-client')
      const apiClient = getSyncApiClient()
      const response = await apiClient.getUsageSummary()
      if (response.success && response.data) {
        setQuotaExceeded(response.data.quotaExceeded, response.data.periodEnd)
        return { success: true, data: response.data }
      }
      return { success: false, error: response.error || 'Failed to fetch usage' }
    } catch (error) {
      console.error('[IPC] Error fetching usage:', error)
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
    }
  })

  // ============================================================================
  // Subscriptions
  // ============================================================================

  ipcMain.handle('subscription:create-checkout', async () => {
    try {
      const user = await getCurrentUser()
      if (!user?.id) return { success: false, error: 'not_authenticated' }

      const { getSyncApiClient } = await import('./sync/api-client')
      const apiClient = getSyncApiClient()

      // Retry once on transient server errors (500/503)
      let response = await apiClient.createCheckoutSession()
      if (!response.success && response.statusCode && response.statusCode >= 500) {
        await new Promise((r) => setTimeout(r, 1000))
        response = await apiClient.createCheckoutSession()
      }

      if (response.success && response.data?.url) {
        const { shell } = await import('electron')
        await shell.openExternal(response.data.url)
        return { success: true }
      }
      log.error(
        {
          statusCode: response.statusCode,
          error: response.error,
          errorCode: response.errorCode,
          errorDetails: response.errorDetails,
        },
        'checkout session request failed'
      )
      return { success: false, error: response.error || 'Failed to create checkout session' }
    } catch (error) {
      log.error(
        { error: error instanceof Error ? error.message : String(error) },
        'error creating checkout session'
      )
      return { success: false, error: error instanceof Error ? error.message : `Checkout failed: ${String(error)}` }
    }
  })

  ipcMain.handle('subscription:create-portal', async () => {
    try {
      const user = await getCurrentUser()
      if (!user?.id) return { success: false, error: 'not_authenticated' }

      const { getSyncApiClient } = await import('./sync/api-client')
      const apiClient = getSyncApiClient()
      const response = await apiClient.createPortalSession()

      if (response.success && response.data?.url) {
        const { shell } = await import('electron')
        await shell.openExternal(response.data.url)
        return { success: true }
      }
      log.error(
        {
          statusCode: response.statusCode,
          error: response.error,
          errorCode: response.errorCode,
          errorDetails: response.errorDetails,
        },
        'billing portal request failed'
      )
      return { success: false, error: response.error || 'Failed to open billing portal' }
    } catch (error) {
      log.error(
        { error: error instanceof Error ? error.message : String(error) },
        'error creating portal session'
      )
      return { success: false, error: error instanceof Error ? error.message : `Portal failed: ${String(error)}` }
    }
  })

  ipcMain.handle('subscription:get-status', async () => {
    try {
      const user = await getCurrentUser()
      if (!user?.id) return { success: false, error: 'not_authenticated' }

      const { getSyncApiClient } = await import('./sync/api-client')
      const apiClient = getSyncApiClient()
      const response = await apiClient.getSubscriptionStatus()

      if (response.success && response.data) {
        return { success: true, data: response.data }
      }
      return { success: false, error: response.error || 'Failed to fetch subscription status' }
    } catch (error) {
      console.error('[IPC] Error fetching subscription status:', error)
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
    }
  })

  ipcMain.handle('questions:snooze', async (_event, payload: { questionId: string; hours?: number }) => {
    try {
      const userId = await requireAuthenticatedUserId()
      // Hide pending question until snooze window has elapsed.
      const hours = payload.hours ?? 1
      const snoozedUntil = Date.now() + hours * 60 * 60 * 1000
      const question = database.snoozePendingQuestionForUser(payload.questionId, userId, snoozedUntil)
      if (!question) {
        const existingQuestion = database.getQuestionForUser(payload.questionId, userId)
        if (!existingQuestion) {
          return { success: false, error: 'Question not found' }
        }
        if (existingQuestion.status !== 'pending') {
          return { success: false, error: 'Question already processed' }
        }
        return { success: false, error: 'Failed to snooze question' }
      }
      sendToAllWindows('questions:updated')
      return { success: true }
    } catch (error) {
      console.error('[IPC] Error snoozing question:', error)
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
    }
  })

  // ============================================
  // Token Storage Security Handler
  // ============================================

  ipcMain.handle('auth:is-storage-secure', () => {
    return isTokenStorageSecure()
  })

  // ============================================
  // Shell Handlers
  // ============================================

  ipcMain.handle('shell:open-external', async (_event, url: string) => {
    if (url.startsWith('mailto:') || url.startsWith('https://') || url.startsWith('http://')) {
      await shell.openExternal(url)
      return true
    }
    return false
  })

  // Refresh quota cache on startup (fire-and-forget)
  void refreshQuotaCache()
}

/**
 * Check current permissions status
 */
export function checkPermissions(): PermissionsStatus {
  if (process.platform === 'darwin') {
    const screenStatus = systemPreferences.getMediaAccessStatus('screen')
    const accessibilityStatus = systemPreferences.isTrustedAccessibilityClient(false)

    return {
      screenRecording:
        screenStatus === 'granted'
          ? 'granted'
          : screenStatus === 'denied'
            ? 'denied'
            : 'not-determined',
      accessibility: accessibilityStatus ? 'granted' : 'denied'
    }
  }

  // On other platforms, assume granted
  return {
    screenRecording: 'granted',
    accessibility: 'granted'
  }
}

/**
 * Update capture count (called by capture engine)
 */
export function updateCaptureCount(count: number): void {
  appState.captureCount = count
  sendToRenderer('capture:count-updated', count)
}

/**
 * Update sync status (called by sync engine)
 */
export function updateSyncStatus(synced: number, pending: number): void {
  appState.syncedCount = synced
  appState.pendingCount = pending
  if (pending === 0) {
    appState.lastSyncTime = new Date()
  }
  sendToRenderer('sync:progress', { synced, pending })
}

/**
 * Notify renderer of tray status change
 */
export function notifyTrayStatusChange(state: TrayStatus['state']): void {
  sendToRenderer('tray:status-update', { state })
}
