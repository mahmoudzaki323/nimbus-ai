/**
 * Auto-Name Tracking
 *
 * Tracks which workflow sessions were auto-named (user did not provide a name).
 * Used to decide whether Prompt B should auto-rename the session.
 *
 * Separate module to avoid circular dependencies between recording-control
 * and session-ai.
 */

const autoNamedSessions = new Set<string>()

export function markSessionAutoNamed(sessionId: string): void {
  autoNamedSessions.add(sessionId)
}

export function isSessionAutoNamed(sessionId: string): boolean {
  return autoNamedSessions.has(sessionId)
}

export function markSessionUserNamed(sessionId: string): void {
  autoNamedSessions.delete(sessionId)
}

export function clearAutoNamedTracking(sessionId: string): void {
  autoNamedSessions.delete(sessionId)
}
