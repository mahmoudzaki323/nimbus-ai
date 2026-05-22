/**
 * Question System Module
 *
 * Exports all question-related functionality for the main process.
 */

// Types
export type {
  Question,
  QuestionWithCapture,
  CreateQuestionParams,
  AnswerQuestionParams,
  QuestionMode,
  LocalQuestion,
  QuestionQueryOptions,
  QuestionStats,
  QuestionEvents
} from './types'

export { QUESTION_MODE_CONFIG } from './types'

// Service functions
export {
  initQuestionService,
  shutdownQuestionService,
  setMainWindow,
  createQuestion,
  getPendingQuestions,
  getQuestion,
  answerQuestion,
  dismissQuestion,
  snoozeQuestion,
  getQuestionStats,
  getPendingCount,
  shouldAskQuestion,
  createMockQuestion,
  onNewQuestion,
  onQuestionAnswered,
  onQuestionExpired
} from './service'

// Database functions
export {
  initQuestionDatabase,
  closeQuestionDatabase,
  insertQuestion,
  getQuestionById,
  updateQuestion,
  deleteQuestion,
  getQuestions,
  getExpiredQuestions,
  getQuestionsForWorkflow,
  getPendingQuestionCount,
  cleanupOldQuestions
} from './database'

// IPC handlers
export { QuestionChannels, registerQuestionIpcHandlers, unregisterQuestionIpcHandlers } from './ipc'
