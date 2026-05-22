/**
 * Workflow Sessions (Local)
 *
 * Manages manual workflow sessions and keeps capture engine in sync.
 */

import { BrowserWindow } from 'electron'
import * as storage from '../storage'
import { setActiveTaskSessionId } from '../capture/engine'
import { refreshTrayMenu } from '../tray-manager'
import type { WorkflowSessionSummary } from '../storage'

function withWorkflowSummaryDefaults(
  session: {
    id: string
    name: string
    started_at: number
    ended_at: number | null
    created_at: number
  },
  captureCount: number
): WorkflowSessionSummary {
  return {
    ...session,
    capture_count: captureCount,
    analysis_count: 0,
    status: 'recording',
    ai_summary: null
  }
}

export function initTaskSessions(): void {
  const active = storage.getActiveWorkflowSession()
  if (active) {
    setActiveTaskSessionId(active.id)
  }
}

function broadcastWorkflowSessionsChanged(): void {
  const windows = BrowserWindow.getAllWindows()
  windows.forEach((window) => {
    if (!window.isDestroyed()) {
      window.webContents.send('storage:workflow-sessions-changed')
      window.webContents.send('storage:task-sessions-changed')
    }
  })
  // Also refresh tray menu to show/hide End Workflow option
  refreshTrayMenu()
}

export function startWorkflowSession(name: string): WorkflowSessionSummary {
  const trimmed = name.trim()
  if (!trimmed) {
    throw new Error('Workflow name is required')
  }

  const active = storage.getActiveWorkflowSession()
  if (active) {
    throw new Error('A workflow session is already active')
  }

  const session = storage.createWorkflowSession(trimmed)
  setActiveTaskSessionId(session.id)
  broadcastWorkflowSessionsChanged()

  return (
    storage.getWorkflowSessionSummaryById(session.id) ?? {
      ...withWorkflowSummaryDefaults(session, 0)
    }
  )
}

export function startTaskSession(name: string): WorkflowSessionSummary {
  return startWorkflowSession(name)
}

export function endWorkflowSession(sessionId?: string): WorkflowSessionSummary | null {
  const active = sessionId ? storage.getWorkflowSessionSummaryById(sessionId) : null
  const targetId = sessionId ?? storage.getActiveWorkflowSession()?.id

  if (!targetId) {
    return null
  }

  const ended = storage.endWorkflowSession(targetId)
  setActiveTaskSessionId(null)
  broadcastWorkflowSessionsChanged()

  if (!ended) {
    return null
  }

  return (
    storage.getWorkflowSessionSummaryById(targetId) ?? {
      ...withWorkflowSummaryDefaults(ended, active?.capture_count ?? 0)
    }
  )
}

export function renameWorkflowSession(sessionId: string, name: string): WorkflowSessionSummary | null {
  const result = storage.renameWorkflowSession(sessionId, name)
  if (result) {
    broadcastWorkflowSessionsChanged()
  }
  return result
}

export function deleteWorkflowSession(sessionId: string): boolean {
  const active = storage.getActiveWorkflowSession()
  const deleted = storage.deleteWorkflowSession(sessionId)
  if (!deleted) {
    return false
  }

  if (active?.id === sessionId) {
    setActiveTaskSessionId(null)
  }

  broadcastWorkflowSessionsChanged()
  return true
}

export function endTaskSession(sessionId?: string): WorkflowSessionSummary | null {
  return endWorkflowSession(sessionId)
}

export function deleteTaskSession(sessionId: string): boolean {
  return deleteWorkflowSession(sessionId)
}

export function deleteAllWorkflowSessions(): number {
  const deletedCount = storage.deleteAllWorkflowSessions()
  if (deletedCount > 0) {
    setActiveTaskSessionId(null)
    broadcastWorkflowSessionsChanged()
  }
  return deletedCount
}

export function deleteAllTaskSessions(): number {
  return deleteAllWorkflowSessions()
}

export function getActiveWorkflowSessionSummary(): WorkflowSessionSummary | null {
  const active = storage.getActiveWorkflowSession()
  if (!active) return null

  return (
    storage.getWorkflowSessionSummaryById(active.id) ?? {
      ...withWorkflowSummaryDefaults(active, 0)
    }
  )
}

export function getActiveTaskSessionSummary(): WorkflowSessionSummary | null {
  return getActiveWorkflowSessionSummary()
}

export function listWorkflowSessions(): WorkflowSessionSummary[] {
  return storage.listWorkflowSessions()
}

export function listTaskSessions(): WorkflowSessionSummary[] {
  return listWorkflowSessions()
}
