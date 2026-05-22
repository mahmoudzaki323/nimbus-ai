/**
 * Tasks IPC Handler Tests
 *
 * Tests the IPC handlers that expose task CRUD operations
 * to the renderer process via Electron IPC.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'

// ============================================================================
// Mocks
// ============================================================================

const mockHandlers = new Map<string, Function>()

vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: Function) => {
      mockHandlers.set(channel, handler)
    }),
  },
}))

const mockGetLocalTasks = vi.fn()
const mockGetLocalTaskDetail = vi.fn()
const mockUpdateLocalTask = vi.fn()
const mockDeleteLocalTask = vi.fn()

vi.mock('../storage/database', () => ({
  getLocalTasks: (...args: any[]) => mockGetLocalTasks(...args),
  getLocalTaskDetail: (...args: any[]) => mockGetLocalTaskDetail(...args),
  updateLocalTask: (...args: any[]) => mockUpdateLocalTask(...args),
  deleteLocalTask: (...args: any[]) => mockDeleteLocalTask(...args),
}))

const mockReadScreenshot = vi.fn()

vi.mock('../storage/service', () => ({
  readScreenshot: (...args: any[]) => mockReadScreenshot(...args),
}))

import { registerTasksIpcHandlers, TasksChannels } from './ipc'

// ============================================================================
// Helpers
// ============================================================================

function getHandler(channel: string): Function {
  const handler = mockHandlers.get(channel)
  if (!handler) throw new Error(`No handler registered for channel: ${channel}`)
  return handler
}

const mockEvent = {} as any

// ============================================================================
// Tests
// ============================================================================

describe('Tasks IPC Handlers', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockHandlers.clear()
    registerTasksIpcHandlers()
  })

  // =========================================================================
  // Channel Registration
  // =========================================================================

  describe('Channel Registration', () => {
    it('registers all expected channels', () => {
      expect(mockHandlers.has(TasksChannels.GET_TASKS)).toBe(true)
      expect(mockHandlers.has(TasksChannels.GET_TASK_DETAIL)).toBe(true)
      expect(mockHandlers.has(TasksChannels.UPDATE_TASK)).toBe(true)
      expect(mockHandlers.has(TasksChannels.DELETE_TASK)).toBe(true)
    })
  })

  // =========================================================================
  // GET_TASKS
  // =========================================================================

  describe('tasks:get-all', () => {
    it('returns tasks on success', async () => {
      const mockTasks = [
        { id: 'task-1', name: 'Login', description: 'Login flow', platforms: ['Chrome'] },
        { id: 'task-2', name: 'Deploy', description: 'Deploy flow', platforms: [] },
      ]
      mockGetLocalTasks.mockReturnValue(mockTasks)

      const handler = getHandler(TasksChannels.GET_TASKS)
      const result = await handler(mockEvent)

      expect(result.success).toBe(true)
      expect(result.tasks).toEqual(mockTasks)
    })

    it('returns error when database throws', async () => {
      mockGetLocalTasks.mockImplementation(() => {
        throw new Error('Database is locked')
      })

      const handler = getHandler(TasksChannels.GET_TASKS)
      const result = await handler(mockEvent)

      expect(result.success).toBe(false)
      expect(result.error).toBe('Database is locked')
    })

    it('returns "Unknown error" for non-Error throws', async () => {
      mockGetLocalTasks.mockImplementation(() => {
        throw 'string error'
      })

      const handler = getHandler(TasksChannels.GET_TASKS)
      const result = await handler(mockEvent)

      expect(result.success).toBe(false)
      expect(result.error).toBe('Unknown error')
    })
  })

  // =========================================================================
  // GET_TASK_DETAIL
  // =========================================================================

  describe('tasks:get-detail', () => {
    it('returns task detail with inline screenshots', async () => {
      const mockDetail = {
        task: { id: 'task-1', name: 'Login', platforms: [] },
        executions: [{
          id: 'exec-1',
          workflow_id: 'wf-1',
          workflow_name: 'Session',
          workflow_started_at: '2024-01-01T00:00:00Z',
          started_at: '2024-01-01T00:00:00Z',
          context: null,
          steps: [
            { id: 'step-1', position: 1, description: 'Click login', captureId: 'cap-1' },
            { id: 'step-2', position: 2, description: 'Type password', captureId: null },
          ],
        }],
      }
      mockGetLocalTaskDetail.mockReturnValue(mockDetail)
      mockReadScreenshot.mockResolvedValue(Buffer.from('fake-image-data'))

      const handler = getHandler(TasksChannels.GET_TASK_DETAIL)
      const result = await handler(mockEvent, 'task-1')

      expect(result.success).toBe(true)
      expect(mockGetLocalTaskDetail).toHaveBeenCalledWith('task-1')
      expect(mockReadScreenshot).toHaveBeenCalledWith('cap-1')
      expect(mockReadScreenshot).toHaveBeenCalledTimes(1) // only called for step with captureId
      expect(result.data.executions[0].steps[0].screenshotBase64).toBe(Buffer.from('fake-image-data').toString('base64'))
      expect(result.data.executions[0].steps[1].screenshotBase64).toBeUndefined()
    })

    it('returns task detail with no executions', async () => {
      const mockDetail = {
        task: { id: 'task-1', name: 'Login', platforms: [] },
        executions: [],
      }
      mockGetLocalTaskDetail.mockReturnValue(mockDetail)

      const handler = getHandler(TasksChannels.GET_TASK_DETAIL)
      const result = await handler(mockEvent, 'task-1')

      expect(result.success).toBe(true)
      expect(result.data).toEqual(mockDetail)
    })

    it('handles screenshot read failure gracefully', async () => {
      const mockDetail = {
        task: { id: 'task-1', name: 'Login', platforms: [] },
        executions: [{
          id: 'exec-1',
          workflow_id: 'wf-1',
          workflow_name: null,
          workflow_started_at: '2024-01-01T00:00:00Z',
          started_at: '2024-01-01T00:00:00Z',
          context: null,
          steps: [
            { id: 'step-1', position: 1, description: 'Click', captureId: 'cap-1' },
          ],
        }],
      }
      mockGetLocalTaskDetail.mockReturnValue(mockDetail)
      mockReadScreenshot.mockRejectedValue(new Error('File not found'))

      const handler = getHandler(TasksChannels.GET_TASK_DETAIL)
      const result = await handler(mockEvent, 'task-1')

      expect(result.success).toBe(true)
      expect(result.data.executions[0].steps[0].screenshotBase64).toBeNull()
    })

    it('returns error when task not found', async () => {
      mockGetLocalTaskDetail.mockReturnValue(null)

      const handler = getHandler(TasksChannels.GET_TASK_DETAIL)
      const result = await handler(mockEvent, 'nonexistent')

      expect(result.success).toBe(false)
      expect(result.error).toBe('Task not found')
    })

    it('returns error when database throws', async () => {
      mockGetLocalTaskDetail.mockImplementation(() => {
        throw new Error('SQL error')
      })

      const handler = getHandler(TasksChannels.GET_TASK_DETAIL)
      const result = await handler(mockEvent, 'task-1')

      expect(result.success).toBe(false)
      expect(result.error).toBe('SQL error')
    })
  })

  // =========================================================================
  // UPDATE_TASK
  // =========================================================================

  describe('tasks:update', () => {
    it('updates task on success', async () => {
      mockUpdateLocalTask.mockReturnValue(undefined)

      const handler = getHandler(TasksChannels.UPDATE_TASK)
      const payload = { taskId: 'task-1', updates: { name: 'Renamed Task' } }
      const result = await handler(mockEvent, payload)

      expect(result.success).toBe(true)
      expect(mockUpdateLocalTask).toHaveBeenCalledWith('task-1', { name: 'Renamed Task' })
    })

    it('passes multiple update fields', async () => {
      mockUpdateLocalTask.mockReturnValue(undefined)

      const handler = getHandler(TasksChannels.UPDATE_TASK)
      const payload = {
        taskId: 'task-1',
        updates: { name: 'New Name', description: 'New Desc', user_verified: true },
      }
      const result = await handler(mockEvent, payload)

      expect(result.success).toBe(true)
      expect(mockUpdateLocalTask).toHaveBeenCalledWith('task-1', {
        name: 'New Name',
        description: 'New Desc',
        user_verified: true,
      })
    })

    it('returns error when database throws', async () => {
      mockUpdateLocalTask.mockImplementation(() => {
        throw new Error('Constraint violation')
      })

      const handler = getHandler(TasksChannels.UPDATE_TASK)
      const result = await handler(mockEvent, { taskId: 'task-1', updates: { name: 'X' } })

      expect(result.success).toBe(false)
      expect(result.error).toBe('Constraint violation')
    })
  })

  // =========================================================================
  // DELETE_TASK
  // =========================================================================

  describe('tasks:delete', () => {
    it('deletes task on success', async () => {
      mockDeleteLocalTask.mockReturnValue(undefined)

      const handler = getHandler(TasksChannels.DELETE_TASK)
      const result = await handler(mockEvent, 'task-1')

      expect(result.success).toBe(true)
      expect(mockDeleteLocalTask).toHaveBeenCalledWith('task-1')
    })

    it('returns error when database throws', async () => {
      mockDeleteLocalTask.mockImplementation(() => {
        throw new Error('FK constraint')
      })

      const handler = getHandler(TasksChannels.DELETE_TASK)
      const result = await handler(mockEvent, 'task-1')

      expect(result.success).toBe(false)
      expect(result.error).toBe('FK constraint')
    })
  })
})
