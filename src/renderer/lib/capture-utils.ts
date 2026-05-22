import type { LocalCapture, TimelineCapture } from '@/renderer/types'

export function safeJsonParse<T>(value: string | null | undefined): T | undefined {
  if (!value) return undefined
  try {
    return JSON.parse(value) as T
  } catch {
    return undefined
  }
}

export function parseCapture(capture: LocalCapture): TimelineCapture {
  return {
    ...capture,
    parsedActiveApp: safeJsonParse(capture.active_app),
    parsedMousePosition: safeJsonParse(capture.mouse_position),
  }
}
