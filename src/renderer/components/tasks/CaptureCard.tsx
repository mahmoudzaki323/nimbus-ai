import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { Camera } from 'lucide-react'
import { format } from 'date-fns'
import { Badge } from '@/renderer/components/ui/badge'
import { useCapturesStore } from '@/renderer/stores/captures-store'
import { cn } from '@/renderer/lib/utils'
import type { TimelineCapture } from '@/renderer/types'

interface CaptureCardProps {
  capture: TimelineCapture
  isSelected: boolean
  onSelect: () => void
  onViewDetail: () => void
  onDelete?: () => void
}

export function CaptureCard({
  capture,
  isSelected,
  onSelect,
  onViewDetail,
}: CaptureCardProps) {
  const [screenshot, setScreenshot] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const getScreenshot = useCapturesStore((state) => state.getScreenshot)

  const appName = capture.parsedActiveApp?.name || 'Unknown App'
  const windowTitle = capture.parsedActiveApp?.window_title || ''
  const timeLabel = format(new Date(capture.timestamp), 'h:mm a')

  useEffect(() => {
    let mounted = true

    async function loadScreenshot() {
      setIsLoading(true)
      try {
        if (capture.screenshotData) {
          if (mounted) {
            setScreenshot(capture.screenshotData)
          }
          return
        }

        const data = await getScreenshot(capture.id)
        if (mounted && data) {
          setScreenshot(`data:image/webp;base64,${data}`)
        }
      } catch (error) {
        console.error('Failed to load screenshot:', error)
      } finally {
        if (mounted) {
          setIsLoading(false)
        }
      }
    }

    loadScreenshot()

    return () => {
      mounted = false
    }
  }, [capture.id, capture.screenshotData, getScreenshot])

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      whileHover={{ scale: 1.02 }}
      className={cn(
        'relative cursor-pointer rounded-lg overflow-hidden border-2 transition-all duration-200',
        'bg-card hover:border-accent',
        isSelected ? 'border-primary ring-1 ring-primary' : 'border-transparent'
      )}
      onClick={() => {
        onSelect()
        onViewDetail()
      }}
    >
      <div className="aspect-video bg-muted relative">
        {isLoading ? (
          <div className="absolute inset-0 animate-pulse bg-muted" />
        ) : screenshot ? (
          <img
            src={screenshot}
            alt={`Screenshot from ${appName}`}
            className="h-full w-full object-cover"
            loading="lazy"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-muted-foreground">
            <Camera className="h-8 w-8 opacity-50" />
          </div>
        )}

        <div className="absolute top-2 left-2">
          <Badge variant="secondary" className="text-[10px] bg-black/60 text-white border-0">
            {timeLabel}
          </Badge>
        </div>

        <div className="absolute top-2 right-2">
          <Badge variant="outline" className="text-[10px] bg-black/40 text-white border-white/20 capitalize">
            {capture.trigger_type.replace('_', ' ')}
          </Badge>
        </div>
      </div>

      <div className="p-2.5 space-y-1">
        <p className="text-xs font-medium truncate">{appName}</p>
        {windowTitle && (
          <p className="text-[11px] text-muted-foreground truncate">{windowTitle}</p>
        )}
      </div>
    </motion.div>
  )
}
