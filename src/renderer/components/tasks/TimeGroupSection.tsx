import type { TimeGroup } from '@/renderer/types'
import { CaptureCard } from '@/renderer/components/tasks/CaptureCard'

interface TimeGroupSectionProps {
  group: TimeGroup
  selectedCaptureId: string | null
  onSelectCapture: (id: string) => void
  onViewDetail: (id: string) => void
}

export function TimeGroupSection({
  group,
  selectedCaptureId,
  onSelectCapture,
  onViewDetail,
}: TimeGroupSectionProps) {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <div className="h-px flex-1 bg-border/50" />
        <span className="text-xs font-medium text-muted-foreground px-2">
          {group.label}
        </span>
        <div className="h-px flex-1 bg-border/50" />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
        {group.captures.map((capture) => (
          <CaptureCard
            key={capture.id}
            capture={capture}
            isSelected={selectedCaptureId === capture.id}
            onSelect={() => onSelectCapture(capture.id)}
            onViewDetail={() => onViewDetail(capture.id)}
            onDelete={() => {}}
          />
        ))}
      </div>
    </div>
  )
}
