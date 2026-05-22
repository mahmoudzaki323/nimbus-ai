/**
 * Question IPC Handlers
 *
 * Exposes question operations to the renderer process via IPC.
 * All handlers are registered with ipcMain and can be invoked from the renderer.
 */

import { ipcMain, IpcMainInvokeEvent } from 'electron'
import { createLogger } from '../lib/logger'
const log = createLogger('questions')
import * as questionService from './service'
import type { QuestionWithCapture, QuestionStats, QuestionQueryOptions } from './types'

// ============================================================================
// IPC Channel Names
// ============================================================================

export const QuestionChannels = {
  // Question operations
  GET_PENDING: 'questions:get-pending',
  GET_QUESTION: 'questions:get-question',
  GET_ALL: 'questions:get-all',
  ANSWER: 'questions:answer',
  DISMISS: 'questions:dismiss',
  SNOOZE: 'questions:snooze',

  // Statistics
  GET_STATS: 'questions:get-stats',
  GET_PENDING_COUNT: 'questions:get-pending-count',

  // Testing/Development
  CREATE_MOCK: 'questions:create-mock',

  // Events sent to renderer
  NEW_QUESTION: 'questions:new',
  SHOW_PANEL: 'questions:show-panel',
  ANSWERED: 'questions:answered',
  UPDATED: 'questions:updated'
} as const

// ============================================================================
// Handler Types
// ============================================================================

interface AnswerPayload {
  questionId: string
  answer: string
}

interface SnoozePayload {
  questionId: string
  hours?: number
}

interface GetQuestionsPayload {
  userId: string
  options?: QuestionQueryOptions
}

// ============================================================================
// IPC Handler Registration
// ============================================================================

/**
 * Register all question IPC handlers
 * Should be called during app initialization
 */
export function registerQuestionIpcHandlers(): void {
  // -------------------------------------------------------------------------
  // Get Pending Questions
  // -------------------------------------------------------------------------
  ipcMain.handle(
    QuestionChannels.GET_PENDING,
    async (
      _event: IpcMainInvokeEvent,
      payload: GetQuestionsPayload
    ): Promise<{
      questions: QuestionWithCapture[]
      count: number
    }> => {
      const questions = questionService.getPendingQuestions(payload.userId, payload.options)
      const count = questionService.getPendingCount(payload.userId)
      return { questions, count }
    }
  )

  // -------------------------------------------------------------------------
  // Get Single Question
  // -------------------------------------------------------------------------
  ipcMain.handle(
    QuestionChannels.GET_QUESTION,
    async (
      _event: IpcMainInvokeEvent,
      questionId: string
    ): Promise<QuestionWithCapture | null> => {
      return questionService.getQuestion(questionId)
    }
  )

  // -------------------------------------------------------------------------
  // Get All Questions (with options)
  // -------------------------------------------------------------------------
  ipcMain.handle(
    QuestionChannels.GET_ALL,
    async (
      _event: IpcMainInvokeEvent,
      payload: GetQuestionsPayload
    ): Promise<QuestionWithCapture[]> => {
      return questionService.getPendingQuestions(payload.userId, {
        ...payload.options,
        // Override status to get all if not specified
      })
    }
  )

  // -------------------------------------------------------------------------
  // Answer Question
  // -------------------------------------------------------------------------
  ipcMain.handle(
    QuestionChannels.ANSWER,
    async (
      _event: IpcMainInvokeEvent,
      payload: AnswerPayload
    ): Promise<{ success: boolean; error?: string }> => {
      try {
        const success = questionService.answerQuestion({
          questionId: payload.questionId,
          answer: payload.answer
        })

        if (!success) {
          return { success: false, error: 'Question not found or already processed' }
        }

        return { success: true }
      } catch (error) {
        log.error({ err: error }, 'error answering question')
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        }
      }
    }
  )

  // -------------------------------------------------------------------------
  // Dismiss Question
  // -------------------------------------------------------------------------
  ipcMain.handle(
    QuestionChannels.DISMISS,
    async (
      _event: IpcMainInvokeEvent,
      questionId: string
    ): Promise<{ success: boolean; error?: string }> => {
      try {
        const success = questionService.dismissQuestion(questionId)

        if (!success) {
          return { success: false, error: 'Question not found or already processed' }
        }

        return { success: true }
      } catch (error) {
        log.error({ err: error }, 'error dismissing question')
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        }
      }
    }
  )

  // -------------------------------------------------------------------------
  // Snooze Question
  // -------------------------------------------------------------------------
  ipcMain.handle(
    QuestionChannels.SNOOZE,
    async (
      _event: IpcMainInvokeEvent,
      payload: SnoozePayload
    ): Promise<{ success: boolean; error?: string }> => {
      try {
        const success = questionService.snoozeQuestion(payload.questionId, payload.hours || 1)

        if (!success) {
          return { success: false, error: 'Question not found or already processed' }
        }

        return { success: true }
      } catch (error) {
        log.error({ err: error }, 'error snoozing question')
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        }
      }
    }
  )

  // -------------------------------------------------------------------------
  // Get Statistics
  // -------------------------------------------------------------------------
  ipcMain.handle(
    QuestionChannels.GET_STATS,
    async (_event: IpcMainInvokeEvent, userId: string): Promise<QuestionStats> => {
      return questionService.getQuestionStats(userId)
    }
  )

  // -------------------------------------------------------------------------
  // Get Pending Count
  // -------------------------------------------------------------------------
  ipcMain.handle(
    QuestionChannels.GET_PENDING_COUNT,
    async (_event: IpcMainInvokeEvent, userId: string): Promise<number> => {
      return questionService.getPendingCount(userId)
    }
  )

  // -------------------------------------------------------------------------
  // Create Mock Question (for testing)
  // -------------------------------------------------------------------------
  ipcMain.handle(
    QuestionChannels.CREATE_MOCK,
    async (
      _event: IpcMainInvokeEvent,
      payload: { userId: string }
    ): Promise<QuestionWithCapture | null> => {
      return questionService.createMockQuestion(payload.userId)
    }
  )

  log.info('handlers registered')
}

/**
 * Unregister all question IPC handlers
 * Should be called during app shutdown
 */
export function unregisterQuestionIpcHandlers(): void {
  const channels = [
    QuestionChannels.GET_PENDING,
    QuestionChannels.GET_QUESTION,
    QuestionChannels.GET_ALL,
    QuestionChannels.ANSWER,
    QuestionChannels.DISMISS,
    QuestionChannels.SNOOZE,
    QuestionChannels.GET_STATS,
    QuestionChannels.GET_PENDING_COUNT,
    QuestionChannels.CREATE_MOCK
  ]

  for (const channel of channels) {
    ipcMain.removeHandler(channel)
  }

  log.info('handlers unregistered')
}
