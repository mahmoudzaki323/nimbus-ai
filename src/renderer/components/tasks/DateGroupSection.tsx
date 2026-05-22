import { useTimeGroups } from '@/renderer/hooks/useCaptureGroups'
import { TimeGroupSection } from '@/renderer/components/tasks/TimeGroupSection'
import type { DateGroup } from '@/renderer/types'

interface DateGroupSectionProps {
  group: DateGroup
  selectedCaptureId: string | null
  onSelectCapture: (id: string) => void
  onViewDetail: (id: string) => void
}

export function DateGroupSection({
  group,
  selectedCaptureId,
  onSelectCapture,
  onViewDetail,
}: DateGroupSectionProps) {
  const timeGroups = useTimeGroups(group.captures)

  return (
    <div className="space-y-4">
      <h3 className="text-sm font-medium text-muted-foreground sticky top-0 glass-bg py-2 z-10 border-b">
        {group.label}
      </h3>

      <div className="space-y-6">
        {timeGroups.map((timeGroup, index) => (
          <TimeGroupSection
            key={`${group.date.toISOString()}-${index}`}
            group={timeGroup}
            selectedCaptureId={selectedCaptureId}
            onSelectCapture={onSelectCapture}
            onViewDetail={onViewDetail}
          />
        ))}
      </div>
    </div>
  )
}
