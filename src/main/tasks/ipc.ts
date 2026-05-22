/**
 * Tasks IPC Handlers
 *
 * Exposes task operations to the renderer process via IPC.
 * Reads from local SQLite for instant loading.
 */

import { ipcMain, IpcMainInvokeEvent } from 'electron'
import {
  getLocalTasks,
  getLocalTaskDetail,
  updateLocalTask,
  deleteLocalTask,
  deleteLocalAgentNote,
  createLocalAgentNote,
} from '../storage/database'
import { readScreenshot } from '../storage/service'
import type { Task } from '../../shared/types'

// ============================================================================
// IPC Channel Names
// ============================================================================

export const TasksChannels = {
  GET_TASKS: 'tasks:get-all',
  GET_TASK_DETAIL: 'tasks:get-detail',
  UPDATE_TASK: 'tasks:update',
  DELETE_TASK: 'tasks:delete',
  DELETE_AGENT_NOTE: 'tasks:delete-agent-note',
  ADD_AGENT_NOTE: 'tasks:add-agent-note',
} as const

// ============================================================================
// Handler Types
// ============================================================================

interface UpdateTaskPayload {
  taskId: string
  updates: {
    name?: string
    description?: string
    user_verified?: boolean
  }
}

// ============================================================================
// IPC Handler Registration
// ============================================================================

/**
 * Register all tasks IPC handlers
 * Should be called during app initialization
 */
export function registerTasksIpcHandlers(): void {
  // -------------------------------------------------------------------------
  // Get All Tasks (from local SQLite)
  // -------------------------------------------------------------------------

  ipcMain.handle(
    TasksChannels.GET_TASKS,
    async (
      _event: IpcMainInvokeEvent
    ): Promise<{ success: boolean; tasks?: Task[]; error?: string }> => {
      try {
        const tasks = getLocalTasks()
        return { success: true, tasks }
      } catch (error) {
        console.error('[Tasks IPC] Error fetching tasks:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        }
      }
    }
  )

  // -------------------------------------------------------------------------
  // Get Task Detail (from local SQLite)
  // -------------------------------------------------------------------------

  ipcMain.handle(
    TasksChannels.GET_TASK_DETAIL,
    async (
      _event: IpcMainInvokeEvent,
      taskId: string
    ): Promise<{ success: boolean; data?: unknown; error?: string }> => {
      try {
        const data = getLocalTaskDetail(taskId)
        if (!data) {
          return {
            success: false,
            error: 'Task not found',
          }
        }

        // Inline screenshot base64 for each step so the renderer
        // doesn't need a second IPC call to load images
        for (const exec of data.executions) {
          for (const step of exec.steps) {
            if (step.captureId) {
              try {
                const buffer = await readScreenshot(step.captureId)
                ;(step as Record<string, unknown>).screenshotBase64 = buffer ? buffer.toString('base64') : null
              } catch {
                ;(step as Record<string, unknown>).screenshotBase64 = null
              }
            }
          }
        }

        return { success: true, data }
      } catch (error) {
        console.error('[Tasks IPC] Error fetching task detail:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        }
      }
    }
  )

  // -------------------------------------------------------------------------
  // Update Task (local SQLite, sync pushes to cloud)
  // -------------------------------------------------------------------------

  ipcMain.handle(
    TasksChannels.UPDATE_TASK,
    async (
      _event: IpcMainInvokeEvent,
      payload: UpdateTaskPayload
    ): Promise<{ success: boolean; error?: string }> => {
      try {
        updateLocalTask(payload.taskId, payload.updates)
        return { success: true }
      } catch (error) {
        console.error('[Tasks IPC] Error updating task:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        }
      }
    }
  )

  // -------------------------------------------------------------------------
  // Delete Task (local SQLite)
  // -------------------------------------------------------------------------

  ipcMain.handle(
    TasksChannels.DELETE_TASK,
    async (
      _event: IpcMainInvokeEvent,
      taskId: string
    ): Promise<{ success: boolean; error?: string }> => {
      try {
        deleteLocalTask(taskId)
        return { success: true }
      } catch (error) {
        console.error('[Tasks IPC] Error deleting task:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        }
      }
    }
  )

  // -------------------------------------------------------------------------
  // Delete Agent Note (local SQLite)
  // -------------------------------------------------------------------------

  ipcMain.handle(
    TasksChannels.DELETE_AGENT_NOTE,
    async (
      _event: IpcMainInvokeEvent,
      payload: { taskId: string; noteId: string }
    ): Promise<{ success: boolean; error?: string }> => {
      try {
        deleteLocalAgentNote(payload.noteId)
        return { success: true }
      } catch (error) {
        console.error('[Tasks IPC] Error deleting agent note:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        }
      }
    }
  )

  // -------------------------------------------------------------------------
  // Add Agent Note (local SQLite, source = "user")
  // -------------------------------------------------------------------------

  ipcMain.handle(
    TasksChannels.ADD_AGENT_NOTE,
    async (
      _event: IpcMainInvokeEvent,
      payload: { taskId: string; content: string }
    ): Promise<{ success: boolean; note?: { id: string; content: string; source: string; created_at: string }; error?: string }> => {
      try {
        const note = createLocalAgentNote(payload.taskId, payload.content)
        return {
          success: true,
          note: {
            id: note.id,
            content: note.content,
            source: note.source,
            created_at: new Date(note.created_at).toISOString(),
          }
        }
      } catch (error) {
        console.error('[Tasks IPC] Error adding agent note:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        }
      }
    }
  )
}
