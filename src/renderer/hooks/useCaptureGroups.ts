import { useMemo } from 'react'
import type { TimelineCapture, DateGroup, TimeGroup } from '@/renderer/types'
import { groupCapturesByDate, groupCapturesByTime } from '@/renderer/lib/grouping'

export function useCaptureGroups(captures: TimelineCapture[]): DateGroup[] {
  return useMemo(() => groupCapturesByDate(captures), [captures])
}

export function useTimeGroups(captures: TimelineCapture[]): TimeGroup[] {
  return useMemo(() => groupCapturesByTime(captures), [captures])
}
