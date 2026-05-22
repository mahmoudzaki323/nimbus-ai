import {
  differenceInMinutes,
  format,
  isToday,
  isYesterday,
  startOfDay,
} from 'date-fns'
import type { WorkflowSummary } from '@/shared/types'
import type { TimelineCapture, DateGroup, TimeGroup } from '@/renderer/types'

export const TIME_GROUP_INTERVAL_MINUTES = 15

export interface TaskDateGroup {
  label: string
  date: Date
  sessions: WorkflowSummary[]
}

export function formatDateLabel(date: Date): string {
  if (isToday(date)) return 'Today'
  if (isYesterday(date)) return 'Yesterday'
  return format(date, 'EEEE, MMMM d')
}

export function formatTimeRange(start: Date, end: Date): string {
  return `${format(start, 'h:mm a')} - ${format(end, 'h:mm a')}`
}

export function groupTasksByDate(sessions: WorkflowSummary[]): TaskDateGroup[] {
  const groups = new Map<string, TaskDateGroup>()

  for (const session of sessions) {
    const date = new Date(session.startedAt)
    const dayStart = startOfDay(date)
    const key = dayStart.toISOString()

    if (!groups.has(key)) {
      groups.set(key, {
        label: formatDateLabel(date),
        date: dayStart,
        sessions: [],
      })
    }

    groups.get(key)!.sessions.push(session)
  }

  return Array.from(groups.values()).sort(
    (a, b) => b.date.getTime() - a.date.getTime()
  )
}

export function groupCapturesByDate(captures: TimelineCapture[]): DateGroup[] {
  const groups = new Map<string, DateGroup>()

  for (const capture of captures) {
    const date = new Date(capture.timestamp)
    const dayStart = startOfDay(date)
    const key = dayStart.toISOString()

    if (!groups.has(key)) {
      groups.set(key, {
        label: formatDateLabel(date),
        date: dayStart,
        captures: [],
      })
    }

    groups.get(key)!.captures.push(capture)
  }

  return Array.from(groups.values()).sort(
    (a, b) => b.date.getTime() - a.date.getTime()
  )
}

export function groupCapturesByTime(captures: TimelineCapture[]): TimeGroup[] {
  if (captures.length === 0) return []

  const groups: TimeGroup[] = []
  let currentGroup: TimeGroup | null = null

  const sorted = [...captures].sort((a, b) => b.timestamp - a.timestamp)

  for (const capture of sorted) {
    const captureTime = new Date(capture.timestamp)

    if (!currentGroup) {
      currentGroup = {
        startTime: capture.timestamp,
        endTime: capture.timestamp,
        label: '',
        captures: [capture],
      }
    } else {
      const minutesDiff = differenceInMinutes(
        new Date(currentGroup.startTime),
        captureTime
      )

      if (minutesDiff <= TIME_GROUP_INTERVAL_MINUTES) {
        currentGroup.captures.push(capture)
        currentGroup.endTime = capture.timestamp
      } else {
        currentGroup.label = formatTimeRange(
          new Date(currentGroup.endTime),
          new Date(currentGroup.startTime)
        )
        groups.push(currentGroup)

        currentGroup = {
          startTime: capture.timestamp,
          endTime: capture.timestamp,
          label: '',
          captures: [capture],
        }
      }
    }
  }

  if (currentGroup) {
    currentGroup.label = formatTimeRange(
      new Date(currentGroup.endTime),
      new Date(currentGroup.startTime)
    )
    groups.push(currentGroup)
  }

  return groups
}
