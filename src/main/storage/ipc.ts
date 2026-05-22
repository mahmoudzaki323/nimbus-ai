/**
 * Storage IPC Handlers
 *
 * Exposes storage operations to the renderer process via IPC.
 * All handlers are registered with ipcMain and can be invoked from the renderer.
 */

import { ipcMain, IpcMainInvokeEvent } from 'electron'
import * as storage from './service'
import * as database from './database'
import type {
  CaptureQueryOptions,
  LocalCapture,
  StorageMetrics,
  LocalSettings,
  SyncStatus,
  WorkflowSessionSummary
} from './types'
import * as taskSessions from '../task-sessions'
import { markSessionUserNamed } from '../auto-name-tracking'
import { getSyncApiClient } from '../sync/api-client'

// ============================================================================
// IPC Channel Names
// ============================================================================

export const StorageChannels = {
  // Capture operations
  SAVE_CAPTURE: 'storage:save-capture',
  GET_CAPTURES: 'storage:get-captures',
  GET_CAPTURE: 'storage:get-capture',
  DELETE_CAPTURE: 'storage:delete-capture',
  GET_SCREENSHOT: 'storage:get-screenshot',
  DELETE_WORKFLOW: 'storage:delete-workflow',
  DELETE_ALL_WORKFLOWS: 'storage:delete-all-workflows',

  // Workflow sessions
  START_WORKFLOW_SESSION: 'storage:workflow-session-start',
  END_WORKFLOW_SESSION: 'storage:workflow-session-end',
  DELETE_WORKFLOW_SESSION: 'storage:workflow-session-delete',
  GET_ACTIVE_WORKFLOW_SESSION: 'storage:workflow-session-active',
  LIST_WORKFLOW_SESSIONS: 'storage:workflow-session-list',
  RENAME_WORKFLOW_SESSION: 'storage:workflow-session-rename',

  // Legacy task session aliases
  START_TASK_SESSION: 'storage:task-session-start',
  END_TASK_SESSION: 'storage:task-session-end',
  DELETE_TASK_SESSION: 'storage:task-session-delete',
  GET_ACTIVE_TASK_SESSION: 'storage:task-session-active',
  LIST_TASK_SESSIONS: 'storage:task-session-list',

  // Sync queue operations
  GET_SYNC_QUEUE: 'storage:get-sync-queue',
  MARK_SYNCED: 'storage:mark-synced',
  MARK_FAILED: 'storage:mark-failed',
  REQUEUE_FAILED: 'storage:requeue-failed',

  // Storage metrics
  GET_STATS: 'storage:get-stats',

  // Settings
  GET_SETTINGS: 'storage:get-settings',
  UPDATE_SETTINGS: 'storage:update-settings',

  // Maintenance
  BACKUP: 'storage:backup',
  CLEANUP: 'storage:cleanup',
  ENFORCE_LIMIT: 'storage:enforce-limit',

  // Retention
  SET_RETENTION_DAYS: 'storage:set-retention-days',
  RENEW_RETENTION: 'retention:renew'
} as const

// ============================================================================
// Handler Types
// ============================================================================

interface SaveCapturePayload {
  timestamp: number
  screenshotBase64: string
  activeApp?: {
    bundle_id: string
    name: string
    window_title: string
  }
  activeUrl?: string
  triggerType: 'click' | 'keypress' | 'app_switch' | 'url_change' | 'periodic'
  mousePosition?: { x: number; y: number }
  priority?: 'immediate' | 'standard' | 'background'
  workflowSessionId?: string | null
  taskSessionId?: string | null
}

interface GetCapturesPayload {
  limit?: number
  offset?: number
  syncStatus?: SyncStatus
  fromTimestamp?: number
  toTimestamp?: number
  order?: 'asc' | 'desc'
  workflowSessionId?: string | null
  taskSessionId?: string | null
  workflowId?: string | null
}

interface StartTaskSessionPayload {
  name: string
}

// ============================================================================
// IPC Handler Registration
// ============================================================================

/**
 * Register all storage IPC handlers
 * Should be called during app initialization
 */
export function registerStorageIpcHandlers(): void {
  // -------------------------------------------------------------------------
  // Capture Operations
  // -------------------------------------------------------------------------

  ipcMain.handle(
    StorageChannels.SAVE_CAPTURE,
    async (
      _event: IpcMainInvokeEvent,
      payload: SaveCapturePayload
    ): Promise<{ success: boolean; capture?: LocalCapture; error?: string }> => {
      try {
        const screenshotBuffer = Buffer.from(payload.screenshotBase64, 'base64')

        const capture = await storage.saveCapture({
          timestamp: payload.timestamp,
          screenshotBuffer,
          activeApp: payload.activeApp,
          activeUrl: payload.activeUrl,
          triggerType: payload.triggerType,
          mousePosition: payload.mousePosition,
          priority: payload.priority,
          taskSessionId: payload.taskSessionId ?? payload.workflowSessionId
        })

        return { success: true, capture }
      } catch (error) {
        console.error('[Storage IPC] Error saving capture:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        }
      }
    }
  )

  ipcMain.handle(
    StorageChannels.GET_CAPTURES,
    async (
      _event: IpcMainInvokeEvent,
      payload: GetCapturesPayload = {}
    ): Promise<{
      captures: LocalCapture[]
      total: number
      hasMore: boolean
    }> => {
      try {
        const options: CaptureQueryOptions = {
          limit: payload.limit ?? 50,
          offset: payload.offset ?? 0,
          sync_status: payload.syncStatus,
          from_timestamp: payload.fromTimestamp,
          to_timestamp: payload.toTimestamp,
          order: payload.order ?? 'desc',
          task_session_id: payload.taskSessionId ?? payload.workflowSessionId,
          workflow_id: payload.workflowId
        }

        const captures = storage.getCaptures(options)
        const total = storage.getCapturesCount(options)
        const hasMore = (payload.offset ?? 0) + captures.length < total

        return { captures, total, hasMore }
      } catch (error) {
        if (error instanceof Error && error.message.includes('shutting down')) {
          return { captures: [], total: 0, hasMore: false }
        }
        throw error
      }
    }
  )

  ipcMain.handle(
    StorageChannels.GET_CAPTURE,
    async (
      _event: IpcMainInvokeEvent,
      captureId: string
    ): Promise<LocalCapture | null> => {
      try {
        return storage.getCaptureById(captureId)
      } catch (error) {
        if (error instanceof Error && error.message.includes('shutting down')) {
          return null
        }
        throw error
      }
    }
  )

  ipcMain.handle(
    StorageChannels.DELETE_CAPTURE,
    async (_event: IpcMainInvokeEvent, captureId: string): Promise<boolean> => {
      try {
        return await storage.deleteCapture(captureId)
      } catch (error) {
        if (error instanceof Error && error.message.includes('shutting down')) {
          return false
        }
        throw error
      }
    }
  )

  ipcMain.handle(
    StorageChannels.GET_SCREENSHOT,
    async (
      _event: IpcMainInvokeEvent,
      captureId: string
    ): Promise<string | null> => {
      try {
        const buffer = await storage.readScreenshot(captureId)

        if (!buffer) {
          return null
        }

        return buffer.toString('base64')
      } catch (error) {
        if (error instanceof Error && error.message.includes('shutting down')) {
          return null
        }
        throw error
      }
    }
  )

  // -------------------------------------------------------------------------
  // Workflow Session Operations
  // -------------------------------------------------------------------------

  const startWorkflowSessionHandler = async (
    _event: IpcMainInvokeEvent,
    payload: StartTaskSessionPayload
  ): Promise<{ success: boolean; session?: WorkflowSessionSummary; error?: string }> => {
    try {
      const session = taskSessions.startWorkflowSession(payload.name)
      return { success: true, session }
    } catch (error) {
      console.error('[Storage IPC] Error starting workflow session:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      }
    }
  }

  const endWorkflowSessionHandler = async (
    _event: IpcMainInvokeEvent,
    sessionId?: string
  ): Promise<{ success: boolean; session?: WorkflowSessionSummary | null; error?: string }> => {
    try {
      const session = taskSessions.endWorkflowSession(sessionId)
      return { success: true, session }
    } catch (error) {
      console.error('[Storage IPC] Error ending workflow session:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      }
    }
  }

  const deleteWorkflowSessionHandler = async (
    _event: IpcMainInvokeEvent,
    sessionId: string
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      // Don't allow deleting active sessions.
      const active = taskSessions.getActiveWorkflowSessionSummary()
      if (active?.id === sessionId) {
        return {
          success: false,
          error: 'Cannot delete an active workflow session. End it first.'
        }
      }

      const deleteResult = storage.deleteWorkflowData(sessionId)
      if (deleteResult.deletedCount > 0) {
        return { success: true }
      }
      return { success: false, error: 'Workflow session not found' }
    } catch (error) {
      console.error('[Storage IPC] Error deleting workflow session:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      }
    }
  }

  const deleteAllWorkflowsHandler = async (): Promise<{
    success: boolean
    deletedCount?: number
    error?: string
  }> => {
    try {
      const existingSessions = storage.listWorkflowSessions()
      storage.deleteAllWorkflowData()
      return { success: true, deletedCount: existingSessions.length }
    } catch (error) {
      console.error('[Storage IPC] Error deleting all workflow sessions:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      }
    }
  }

  const getActiveWorkflowSessionHandler = async (): Promise<WorkflowSessionSummary | null> => {
    try {
      return taskSessions.getActiveWorkflowSessionSummary()
    } catch (error) {
      if (error instanceof Error && error.message.includes('shutting down')) {
        return null
      }
      throw error
    }
  }

  const listWorkflowSessionsHandler = async (): Promise<WorkflowSessionSummary[]> => {
    try {
      return taskSessions.listWorkflowSessions()
    } catch (error) {
      // During app shutdown the database is marked as closing — return empty
      // instead of propagating the error to the renderer.
      if (error instanceof Error && error.message.includes('shutting down')) {
        return []
      }
      throw error
    }
  }

  const renameWorkflowSessionHandler = async (
    _event: IpcMainInvokeEvent,
    payload: { sessionId: string; name: string }
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      const session = taskSessions.renameWorkflowSession(payload.sessionId, payload.name)
      if (!session) {
        return { success: false, error: 'Workflow session not found' }
      }
      markSessionUserNamed(payload.sessionId)
      return { success: true }
    } catch (error) {
      console.error('[Storage IPC] Error renaming workflow session:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      }
    }
  }

  ipcMain.handle(StorageChannels.START_WORKFLOW_SESSION, startWorkflowSessionHandler)
  ipcMain.handle(StorageChannels.END_WORKFLOW_SESSION, endWorkflowSessionHandler)
  ipcMain.handle(StorageChannels.DELETE_WORKFLOW_SESSION, deleteWorkflowSessionHandler)
  ipcMain.handle(StorageChannels.GET_ACTIVE_WORKFLOW_SESSION, getActiveWorkflowSessionHandler)
  ipcMain.handle(StorageChannels.LIST_WORKFLOW_SESSIONS, listWorkflowSessionsHandler)
  ipcMain.handle(StorageChannels.DELETE_ALL_WORKFLOWS, deleteAllWorkflowsHandler)
  ipcMain.handle(StorageChannels.RENAME_WORKFLOW_SESSION, renameWorkflowSessionHandler)

  // Legacy aliases
  ipcMain.handle(StorageChannels.START_TASK_SESSION, startWorkflowSessionHandler)
  ipcMain.handle(StorageChannels.END_TASK_SESSION, endWorkflowSessionHandler)
  ipcMain.handle(StorageChannels.DELETE_TASK_SESSION, deleteWorkflowSessionHandler)
  ipcMain.handle(StorageChannels.GET_ACTIVE_TASK_SESSION, getActiveWorkflowSessionHandler)
  ipcMain.handle(StorageChannels.LIST_TASK_SESSIONS, listWorkflowSessionsHandler)

  // -------------------------------------------------------------------------
  // Workflow Delete (local + cloud)
  // -------------------------------------------------------------------------

  ipcMain.handle(
    StorageChannels.DELETE_WORKFLOW,
    async (
      _event: IpcMainInvokeEvent,
      workflowId: string
    ): Promise<{ success: boolean; error?: string }> => {
      try {
        // Don't allow deleting active sessions
        const active = taskSessions.getActiveWorkflowSessionSummary()
        if (active?.id === workflowId) {
          return {
            success: false,
            error: 'Cannot delete an active workflow. Stop recording first.',
          }
        }

        // Delete from cloud (non-fatal on failure)
        try {
          const apiClient = getSyncApiClient()
          const response = await apiClient.deleteWorkflow(workflowId)
          if (!response.success && response.statusCode !== 404) {
            console.warn(
              `[Storage IPC] Cloud delete failed for workflow ${workflowId}:`,
              response.error
            )
          }
        } catch (cloudError) {
          console.warn(
            `[Storage IPC] Cloud delete error for workflow ${workflowId}:`,
            cloudError
          )
        }

        const deleteResult = storage.deleteWorkflowData(workflowId)
        if (deleteResult.deletedCount === 0) {
          return { success: false, error: 'Workflow not found' }
        }

        return { success: true }
      } catch (error) {
        console.error('[Storage IPC] Error deleting workflow:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        }
      }
    }
  )

  // -------------------------------------------------------------------------
  // Sync Queue Operations
  // -------------------------------------------------------------------------

  ipcMain.handle(
    StorageChannels.GET_SYNC_QUEUE,
    async (
      _event: IpcMainInvokeEvent,
      batchSize: number = 10
    ): Promise<{
      items: Array<{
        id: number
        capture_id: string
        priority: string
        created_at: number
      }>
      captures: LocalCapture[]
    }> => {
      return storage.getNextSyncBatch(batchSize)
    }
  )

  ipcMain.handle(
    StorageChannels.MARK_SYNCED,
    async (
      _event: IpcMainInvokeEvent,
      captureIds: string | string[]
    ): Promise<void> => {
      const ids = Array.isArray(captureIds) ? captureIds : [captureIds]
      storage.markBatchAsSynced(ids)
    }
  )

  ipcMain.handle(
    StorageChannels.MARK_FAILED,
    async (
      _event: IpcMainInvokeEvent,
      captureIds: string | string[]
    ): Promise<void> => {
      const ids = Array.isArray(captureIds) ? captureIds : [captureIds]
      storage.markBatchAsFailed(ids)
    }
  )

  ipcMain.handle(
    StorageChannels.REQUEUE_FAILED,
    async (
      _event: IpcMainInvokeEvent,
      maxAttempts: number = 3
    ): Promise<number> => {
      return storage.requeueFailedCaptures(maxAttempts)
    }
  )

  // -------------------------------------------------------------------------
  // Storage Metrics
  // -------------------------------------------------------------------------

  ipcMain.handle(
    StorageChannels.GET_STATS,
    async (_event: IpcMainInvokeEvent): Promise<StorageMetrics | null> => {
      try {
        return storage.getStorageMetrics()
      } catch (error) {
        if (error instanceof Error && error.message.includes('shutting down')) {
          return null
        }
        throw error
      }
    }
  )

  // -------------------------------------------------------------------------
  // Settings
  // -------------------------------------------------------------------------

  ipcMain.handle(
    StorageChannels.GET_SETTINGS,
    async (_event: IpcMainInvokeEvent): Promise<LocalSettings | null> => {
      try {
        return storage.getLocalSettings()
      } catch (error) {
        if (error instanceof Error && error.message.includes('shutting down')) {
          return null
        }
        throw error
      }
    }
  )

  ipcMain.handle(
    StorageChannels.UPDATE_SETTINGS,
    async (
      _event: IpcMainInvokeEvent,
      settings: Partial<LocalSettings>
    ): Promise<LocalSettings> => {
      storage.updateLocalSettings(settings)
      return storage.getLocalSettings()
    }
  )

  // -------------------------------------------------------------------------
  // Maintenance Operations
  // -------------------------------------------------------------------------

  ipcMain.handle(
    StorageChannels.BACKUP,
    async (_event: IpcMainInvokeEvent): Promise<boolean> => {
      return storage.backupDatabase()
    }
  )

  ipcMain.handle(
    StorageChannels.CLEANUP,
    async (
      _event: IpcMainInvokeEvent
    ): Promise<{
      capturesDeleted: number
      screenshotsDeleted: number
      bytesFreed: number
    }> => {
      return await storage.performAutoCleanup()
    }
  )

  ipcMain.handle(
    StorageChannels.ENFORCE_LIMIT,
    async (
      _event: IpcMainInvokeEvent
    ): Promise<{
      capturesDeleted: number
      bytesFreed: number
    }> => {
      return await storage.enforceStorageLimit()
    }
  )

  // -------------------------------------------------------------------------
  // Retention Operations
  // -------------------------------------------------------------------------

  ipcMain.handle(
    StorageChannels.SET_RETENTION_DAYS,
    async (
      _event: IpcMainInvokeEvent,
      days: number
    ): Promise<void> => {
      database.setSetting('cleanup_after_days', String(days))
      console.log(`[Storage IPC] Retention days set to ${days}`)
    }
  )

  ipcMain.handle(
    StorageChannels.RENEW_RETENTION,
    async (
      _event: IpcMainInvokeEvent,
      payload: { captureIds?: string[]; olderThanMs?: number }
    ): Promise<{ renewed: number }> => {
      let ids = payload.captureIds ?? []

      // If olderThanMs provided, find all expiring captures and renew them
      if (!payload.captureIds && payload.olderThanMs) {
        const settings = database.getLocalSettings()
        const expiring = database.getExpiringCaptures(settings.cleanup_after_days)
        ids = expiring.map((c) => c.id)
      }

      const renewed = database.renewCaptureRetention(ids)
      console.log(`[Storage IPC] Renewed retention for ${renewed} captures`)
      return { renewed }
    }
  )

  console.log('[Storage IPC] Handlers registered')
}

/**
 * Unregister all storage IPC handlers
 * Should be called during app shutdown
 */
export function unregisterStorageIpcHandlers(): void {
  const channels = Object.values(StorageChannels)

  for (const channel of channels) {
    ipcMain.removeHandler(channel)
  }

  console.log('[Storage IPC] Handlers unregistered')
}
