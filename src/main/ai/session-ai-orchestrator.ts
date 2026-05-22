import { sessionManager, type AnsweredQuestion, type CaptureReference } from './session'
import { getSessionAIService } from './session-ai-service'
import type { QuestionMode } from '../../types/database'

class SessionAIOrchestrator {
  private initialized = false
  private inFlightSessionEnd = new Set<string>()
  private sessionEndPromises = new Map<string, Promise<void>>()

  async initialize(): Promise<void> {
    if (this.initialized) {
      return
    }

    const service = getSessionAIService()
    await service.initializeApiKey()
    this.initialized = true
  }

  onSessionStarted(sessionId: string): void {
    const service = getSessionAIService()
    const state = sessionManager.getSessionState(sessionId)
    const mode: QuestionMode = state?.questionMode ?? 'curious'
    // Fire-and-forget async start with error handling
    void service.start(mode).catch((error) => {
      console.error('[SessionAIOrchestrator] Failed to start AI service:', error)
    })
  }

  onCapturePersisted(capture: CaptureReference): void {
    const service = getSessionAIService()
    service.onCapture(capture)
  }

  onQuestionAnswered(question: AnsweredQuestion): void {
    const service = getSessionAIService()
    service.onQuestionAnswered(question)
  }

  onSessionStopped(sessionId: string): void {
    if (this.inFlightSessionEnd.has(sessionId)) {
      return
    }

    this.inFlightSessionEnd.add(sessionId)
    const service = getSessionAIService()

    const promise = service
      .processSessionEnd()
      .catch((error) => {
        const message = error instanceof Error ? error.message : 'Unknown session-end processing error'
        sessionManager.error(message, sessionId)
      })
      .finally(() => {
        this.inFlightSessionEnd.delete(sessionId)
        this.sessionEndPromises.delete(sessionId)
      })

    this.sessionEndPromises.set(sessionId, promise)
  }

  /**
   * Wait for an in-flight Prompt B to complete, with a timeout.
   * Returns true if completed (or no in-flight call), false if timed out.
   * Used during graceful quit to give Prompt B a chance to finish.
   */
  async awaitSessionEnd(sessionId: string, timeoutMs: number): Promise<boolean> {
    const promise = this.sessionEndPromises.get(sessionId)
    if (!promise) {
      return true
    }

    return Promise.race([
      promise.then(() => true),
      new Promise<false>((resolve) => setTimeout(() => resolve(false), timeoutMs))
    ])
  }

  /**
   * Re-run Prompt B for a completed workflow with answered questions.
   * Called by the question service when all questions for a session are resolved.
   */
  async rerunPromptB(workflowId: string, answeredQuestions: AnsweredQuestion[]): Promise<void> {
    const service = getSessionAIService()
    await service.rerunPromptBForWorkflow(workflowId, answeredQuestions)
  }

  shutdown(): void {
    const service = getSessionAIService()
    service.stop()
    service.destroyApiKey()
    this.initialized = false
    this.inFlightSessionEnd.clear()
    this.sessionEndPromises.clear()
  }
}

const sessionAIOrchestrator = new SessionAIOrchestrator()

export function getSessionAIOrchestrator(): SessionAIOrchestrator {
  return sessionAIOrchestrator
}
