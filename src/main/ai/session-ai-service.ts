/**
 * Session AI Service Accessor
 *
 * Provides access to the SessionAIService singleton for workflow recovery.
 */

import { SessionAIService } from './session-ai'

// Singleton instance
let sessionAIServiceInstance: SessionAIService | null = null

/**
 * Get or create the SessionAIService singleton.
 */
export function getSessionAIService(): SessionAIService {
  if (!sessionAIServiceInstance) {
    sessionAIServiceInstance = new SessionAIService()
  }
  return sessionAIServiceInstance
}

/**
 * Set the SessionAIService instance (for testing or custom initialization).
 */
export function setSessionAIService(service: SessionAIService): void {
  sessionAIServiceInstance = service
}

/**
 * Reset the SessionAIService instance (for testing).
 */
export function resetSessionAIService(): void {
  sessionAIServiceInstance = null
}
