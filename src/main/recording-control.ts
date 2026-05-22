/**
 * Recording Control Orchestrator
 *
 * Centralizes recording lifecycle actions so all entry points
 * (tray, dashboard, floating panel, shortcuts, IPC) follow the same flow.
 */

import { BrowserWindow, Notification } from 'electron'
import {
  getCaptureEngineState,
  startCaptureEngine,
  stopCaptureEngine,
  pauseCaptureEngine,
  resumeCaptureEngine
} from './capture/engine'
import type { CaptureEngineState } from './capture/types'
import { sessionManager } from './ai/session'
import { getSessionAIOrchestrator } from './ai/session-ai-orchestrator'
import {
  startWorkflowSession,
  deleteWorkflowSession,
  endWorkflowSession,
  getActiveWorkflowSessionSummary
} from './task-sessions'
import { trackEvent } from './lib/analytics'
import { markSessionAutoNamed } from './auto-name-tracking'

/** Maximum recording session duration in milliseconds (40 minutes). */
const MAX_SESSION_DURATION_MS = 40 * 60 * 1000

/** Timer handle for the max-duration auto-stop. */
let maxDurationTimer: ReturnType<typeof setTimeout> | null = null

function clearMaxDurationTimer(): void {
  if (maxDurationTimer) {
    clearTimeout(maxDurationTimer)
    maxDurationTimer = null
  }
}

function sendToAllWindows(channel: string, payload?: unknown): void {
  const windows = BrowserWindow.getAllWindows()
  for (const win of windows) {
    if (!win.isDestroyed()) {
      win.webContents.send(channel, payload)
    }
  }
}

function autoStopRecording(): void {
  console.log('[RecordingControl] Max session duration reached (40 min), auto-stopping')

  stopRecording()

  void trackEvent('recording_auto_stopped', { reason: 'max_duration' })

  if (Notification.isSupported()) {
    const notification = new Notification({
      title: 'Recording stopped',
      body: 'Your recording reached the 40-minute limit and was automatically saved.',
      silent: false,
    })
    notification.on('click', () => {
      const windows = BrowserWindow.getAllWindows()
      const mainWindow = windows.find((w) => !w.isDestroyed())
      if (mainWindow) {
        mainWindow.show()
        mainWindow.focus()
      }
    })
    notification.show()
  }

  sendToAllWindows('recording:auto-stopped', { reason: 'max_duration' })
}

export interface RecordingControlResult {
  success: boolean
  state: CaptureEngineState
  error?: string
  workflowSessionId?: string | null
  aiSessionId?: string | null
}

interface StartRecordingOptions {
  workflowName?: string
}

function defaultWorkflowName(): string {
  const timestamp = new Date().toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  })
  return `Workflow ${timestamp}`
}

function normalizeWorkflowName(name?: string): string {
  const trimmed = name?.trim()
  return trimmed && trimmed.length > 0 ? trimmed : defaultWorkflowName()
}

function ensureAiSessionRecording(workflowSessionId?: string): void {
  const state = sessionManager.getState()
  if (state?.status === 'recording') {
    return
  }
  sessionManager.start(undefined, workflowSessionId)
  const current = sessionManager.getState()
  if (current?.status === 'recording') {
    getSessionAIOrchestrator().onSessionStarted(current.id)
  }
}

function getAiSessionId(): string | null {
  return sessionManager.getState()?.id ?? null
}

function rollbackCaptureState(previousState: CaptureEngineState): void {
  const currentState = getCaptureEngineState()

  if (previousState === 'stopped') {
    if (currentState !== 'stopped') {
      stopCaptureEngine()
    }
    return
  }

  if (previousState === 'paused' && currentState === 'recording') {
    pauseCaptureEngine()
  }
}

function rollbackCreatedWorkflowSession(sessionId: string): void {
  const deleted = deleteWorkflowSession(sessionId)
  if (!deleted) {
    endWorkflowSession(sessionId)
  }
}

export function startRecording(options?: StartRecordingOptions): RecordingControlResult {
  const before = getCaptureEngineState()
  let createdSessionId: string | null = null

  try {
    const activeWorkflow = getActiveWorkflowSessionSummary()
    if (!activeWorkflow) {
      const created = startWorkflowSession(normalizeWorkflowName(options?.workflowName))
      createdSessionId = created.id
      markSessionAutoNamed(created.id)
    }

    if (before === 'stopped') {
      const started = startCaptureEngine()
      if (!started) {
        if (createdSessionId) {
          rollbackCreatedWorkflowSession(createdSessionId)
        }
        return {
          success: false,
          state: getCaptureEngineState(),
          error: 'Failed to start capture engine',
          workflowSessionId: getActiveWorkflowSessionSummary()?.id ?? null,
          aiSessionId: getAiSessionId()
        }
      }
    } else if (before === 'paused') {
      resumeCaptureEngine()
    }

    const currentState = getCaptureEngineState()
    if (currentState !== 'recording') {
      rollbackCaptureState(before)
      if (createdSessionId) {
        rollbackCreatedWorkflowSession(createdSessionId)
      }
      return {
        success: false,
        state: getCaptureEngineState(),
        error: `Capture engine is not recording (state: ${currentState})`,
        workflowSessionId: getActiveWorkflowSessionSummary()?.id ?? null,
        aiSessionId: getAiSessionId()
      }
    }

    const activeSessionId = createdSessionId ?? getActiveWorkflowSessionSummary()?.id ?? undefined
    try {
      ensureAiSessionRecording(activeSessionId)
    } catch (error) {
      rollbackCaptureState(before)
      if (createdSessionId) {
        rollbackCreatedWorkflowSession(createdSessionId)
      }
      return {
        success: false,
        state: getCaptureEngineState(),
        error: error instanceof Error ? error.message : 'Failed to start AI session',
        workflowSessionId: getActiveWorkflowSessionSummary()?.id ?? null,
        aiSessionId: getAiSessionId()
      }
    }

    // Set max-duration auto-stop timer only when starting a new session (not resume)
    if (before === 'stopped') {
      clearMaxDurationTimer()
      maxDurationTimer = setTimeout(autoStopRecording, MAX_SESSION_DURATION_MS)
    }

    void trackEvent('recording_started', {
      trigger: before === 'paused' ? 'resume' : 'manual'
    })

    return {
      success: true,
      state: getCaptureEngineState(),
      workflowSessionId: getActiveWorkflowSessionSummary()?.id ?? null,
      aiSessionId: getAiSessionId()
    }
  } catch (error) {
    rollbackCaptureState(before)
    if (createdSessionId) {
      rollbackCreatedWorkflowSession(createdSessionId)
    }
    return {
      success: false,
      state: getCaptureEngineState(),
      error: error instanceof Error ? error.message : 'Failed to start recording',
      workflowSessionId: getActiveWorkflowSessionSummary()?.id ?? null,
      aiSessionId: getAiSessionId()
    }
  }
}

export function pauseRecording(): RecordingControlResult {
  const before = getCaptureEngineState()
  if (before !== 'recording') {
    return {
      success: false,
      state: before,
      error: `Cannot pause when state is ${before}`
    }
  }

  pauseCaptureEngine()
  const state = getCaptureEngineState()
  return {
    success: state === 'paused',
    state,
    error: state === 'paused' ? undefined : 'Failed to pause recording',
    workflowSessionId: getActiveWorkflowSessionSummary()?.id ?? null,
    aiSessionId: getAiSessionId()
  }
}

export function resumeRecording(): RecordingControlResult {
  const before = getCaptureEngineState()
  if (before !== 'paused') {
    return {
      success: false,
      state: before,
      error: `Cannot resume when state is ${before}`
    }
  }

  resumeCaptureEngine()
  const state = getCaptureEngineState()
  if (state !== 'recording') {
    return {
      success: false,
      state,
      error: 'Failed to resume recording'
    }
  }

  try {
    ensureAiSessionRecording(getActiveWorkflowSessionSummary()?.id ?? undefined)
  } catch (error) {
    pauseCaptureEngine()
    return {
      success: false,
      state: getCaptureEngineState(),
      error: error instanceof Error ? error.message : 'Failed to resume AI session',
      workflowSessionId: getActiveWorkflowSessionSummary()?.id ?? null,
      aiSessionId: getAiSessionId()
    }
  }

  return {
    success: true,
    state,
    workflowSessionId: getActiveWorkflowSessionSummary()?.id ?? null,
    aiSessionId: getAiSessionId()
  }
}

export function stopRecording(): RecordingControlResult {
  clearMaxDurationTimer()

  try {
    if (getCaptureEngineState() !== 'stopped') {
      stopCaptureEngine()
    }

    const endedSession = endWorkflowSession()
    const aiState = sessionManager.getState()
    let stoppedSessionId: string | null = null
    if (aiState?.status === 'recording') {
      stoppedSessionId = aiState.id
      sessionManager.stop()
    }

    if (stoppedSessionId) {
      getSessionAIOrchestrator().onSessionStopped(stoppedSessionId)
    }

    // Track recording stopped with session duration
    if (endedSession) {
      const durationSeconds = endedSession.ended_at && endedSession.started_at
        ? Math.round((endedSession.ended_at - endedSession.started_at) / 1000)
        : 0
      void trackEvent('recording_stopped', {
        duration_seconds: durationSeconds,
        capture_count: endedSession.capture_count ?? 0
      })
    }

    return {
      success: true,
      state: getCaptureEngineState(),
      workflowSessionId: endedSession?.id ?? null,
      aiSessionId: getAiSessionId()
    }
  } catch (error) {
    return {
      success: false,
      state: getCaptureEngineState(),
      error: error instanceof Error ? error.message : 'Failed to stop recording',
      workflowSessionId: getActiveWorkflowSessionSummary()?.id ?? null,
      aiSessionId: getAiSessionId()
    }
  }
}
