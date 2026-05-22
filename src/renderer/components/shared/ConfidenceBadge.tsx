/**
 * ConfidenceBadge Component
 * Color-coded confidence percentage badge (green >= 80%, yellow >= 50%, red < 50%)
 */

import { Badge } from '@/renderer/components/ui/badge'
import { cn } from '@/renderer/lib/utils'

export function ConfidenceBadge({ confidence }: { confidence: number }) {
  const percent = Math.round(confidence * 100)
  const color =
    confidence >= 0.8
      ? 'text-green-400 border-green-400/30'
      : confidence >= 0.5
        ? 'text-yellow-400 border-yellow-400/30'
        : 'text-red-400 border-red-400/30'

  return (
    <Badge variant="outline" className={cn('text-xs gap-1 font-medium', color)}>
      {percent}%
    </Badge>
  )
}
