import { useState, useEffect, useCallback, useMemo } from 'react'
import { format } from 'date-fns'
import { motion, AnimatePresence } from 'framer-motion'
import {
  ChevronLeft,
  ChevronRight,
  Trash2,
  Copy,
  MousePointerClick,
  Keyboard,
  AppWindow,
  Globe,
  Clock,
  ExternalLink,
  Brain,
} from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/renderer/components/ui/dialog'
import { Button } from '@/renderer/components/ui/button'
import { Badge } from '@/renderer/components/ui/badge'
import { Separator } from '@/renderer/components/ui/separator'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/renderer/components/ui/tooltip'
import { variants, transitions } from '@/renderer/lib/animations'
import { useCapturesStore } from '@/renderer/stores/captures-store'
import { toast } from 'sonner'
import { Progress } from '@/renderer/components/ui/progress'

interface CaptureAnalysis {
  id: string
  understanding: string
  confidence: number
  understanding_changed: number
  latency_ms: number
  created_at: number
}

interface CaptureDetailProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

// Trigger type icons
const TriggerIcon = {
  click: MousePointerClick,
  keypress: Keyboard,
  app_switch: AppWindow,
  url_change: Globe,
  periodic: Clock,
}

function MetadataRow({ label, value, icon: Icon }: { label: string; value: string; icon?: React.ComponentType<{ className?: string }> }) {
  return (
    <div className="flex items-start gap-3 py-2">
      {Icon && <Icon className="h-4 w-4 text-muted-foreground mt-0.5" />}
      <div className="flex-1 min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="text-sm truncate">{value}</p>
      </div>
    </div>
  )
}

export function CaptureDetail({ open, onOpenChange }: CaptureDetailProps) {
  const [screenshot, setScreenshot] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [analysis, setAnalysis] = useState<CaptureAnalysis | null>(null)

  const {
    getSelectedCapture,
    getScreenshot,
    navigateCaptures,
    deleteCapture,
  } = useCapturesStore()

  const capture = getSelectedCapture()

  // Load screenshot when capture changes
  useEffect(() => {
    if (!capture) {
      setScreenshot(null)
      return
    }

    let mounted = true
    setIsLoading(true)

    async function loadScreenshot() {
      try {
        const data = await getScreenshot(capture!.id)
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
  // eslint-disable-next-line react-hooks/exhaustive-deps -- capture is derived and stable when id is stable
  }, [capture?.id, getScreenshot])

  // Load analysis for this capture
  useEffect(() => {
    if (!capture) {
      setAnalysis(null)
      return
    }

    let mounted = true

    async function loadAnalysis() {
      try {
        const result = await window.api.ai.getAnalysisForCapture(capture!.id)
        if (mounted && result) {
          setAnalysis(result as CaptureAnalysis)
        } else if (mounted) {
          setAnalysis(null)
        }
      } catch {
        if (mounted) setAnalysis(null)
      }
    }

    loadAnalysis()

    return () => {
      mounted = false
    }
  }, [capture?.id])

  // Confidence percentage for display
  const confidencePercent = useMemo(
    () => analysis ? Math.round(analysis.confidence * 100) : 0,
    [analysis]
  )

  // Keyboard navigation
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (!open) return

      switch (e.key) {
        case 'ArrowLeft':
          e.preventDefault()
          navigateCaptures('prev')
          break
        case 'ArrowRight':
          e.preventDefault()
          navigateCaptures('next')
          break
        case 'Escape':
          onOpenChange(false)
          break
      }
    },
    [open, navigateCaptures, onOpenChange]
  )

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [handleKeyDown])

  // Handle delete
  const handleDelete = async () => {
    if (!capture) return

    const success = await deleteCapture(capture.id)
    if (success) {
      toast.success('Capture deleted')
    } else {
      toast.error('Failed to delete capture')
    }
  }

  // Copy to clipboard
  const handleCopy = async () => {
    if (!screenshot) return

    try {
      const response = await fetch(screenshot)
      const blob = await response.blob()
      await navigator.clipboard.write([
        new ClipboardItem({ [blob.type]: blob }),
      ])
      toast.success('Screenshot copied to clipboard')
    } catch {
      toast.error('Failed to copy screenshot')
    }
  }

  if (!capture) return null

  const TriggerIconComponent = TriggerIcon[capture.trigger_type as keyof typeof TriggerIcon] || Clock
  const appName = capture.parsedActiveApp?.name || 'Unknown App'
  const windowTitle = capture.parsedActiveApp?.window_title || ''

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-hidden flex flex-col">
        <DialogHeader className="flex-shrink-0">
          <div className="flex items-center justify-between">
            <div>
              <DialogTitle className="flex items-center gap-2">
                <AppWindow className="h-5 w-5" />
                {appName}
              </DialogTitle>
              <DialogDescription className="truncate max-w-[400px]">
                {windowTitle || format(new Date(capture.timestamp), 'EEEE, MMMM d, yyyy')}
              </DialogDescription>
            </div>

            {/* Navigation arrows */}
            <div className="flex items-center gap-2">
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => navigateCaptures('prev')}
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Previous (←)</TooltipContent>
                </Tooltip>
              </TooltipProvider>

              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => navigateCaptures('next')}
                    >
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Next (→)</TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </div>
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-hidden flex gap-6 min-h-0">
          {/* Screenshot */}
          <div className="flex-1 min-w-0 flex flex-col">
            <AnimatePresence mode="wait">
              <motion.div
                key={capture.id}
                variants={variants.scaleIn}
                initial="initial"
                animate="animate"
                exit="exit"
                transition={transitions.snappy}
                className="relative flex-1 bg-muted rounded-lg overflow-hidden"
              >
                {isLoading ? (
                  <Skeleton className="absolute inset-0" />
                ) : screenshot ? (
                  <img
                    src={screenshot}
                    alt={`Screenshot from ${appName}`}
                    className="absolute inset-0 w-full h-full object-contain"
                  />
                ) : (
                  <div className="absolute inset-0 flex items-center justify-center">
                    <AppWindow className="h-12 w-12 text-muted-foreground/50" />
                  </div>
                )}
              </motion.div>
            </AnimatePresence>

            {/* Actions */}
            <div className="flex items-center gap-2 mt-4">
              <Button variant="outline" size="sm" onClick={handleCopy} disabled={!screenshot}>
                <Copy className="mr-2 h-4 w-4" />
                Copy
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="text-destructive hover:text-destructive"
                onClick={handleDelete}
              >
                <Trash2 className="mr-2 h-4 w-4" />
                Delete
              </Button>
            </div>
          </div>

          {/* Metadata sidebar */}
          <div className="w-72 flex-shrink-0 overflow-y-auto">
            <div className="space-y-4">
              {/* Timestamp */}
              <div>
                <p className="text-sm font-medium mb-2">Captured at</p>
                <p className="text-sm text-muted-foreground">
                  {format(new Date(capture.timestamp), 'MMMM d, yyyy h:mm:ss a')}
                </p>
              </div>

              <Separator />

              {/* Trigger type */}
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="gap-1">
                  <TriggerIconComponent className="h-3 w-3" />
                  <span className="capitalize">{capture.trigger_type.replace('_', ' ')}</span>
                </Badge>
              </div>

              <Separator />

              {/* App context */}
              <div>
                <p className="text-sm font-medium mb-2">App Context</p>
                <MetadataRow
                  label="Application"
                  value={appName}
                  icon={AppWindow}
                />
                {windowTitle && (
                  <MetadataRow label="Window Title" value={windowTitle} />
                )}
                {capture.parsedActiveApp?.bundle_id && (
                  <MetadataRow
                    label="Bundle ID"
                    value={capture.parsedActiveApp.bundle_id}
                  />
                )}
              </div>

              {/* URL */}
              {capture.active_url && (
                <>
                  <Separator />
                  <div>
                    <p className="text-sm font-medium mb-2">URL</p>
                    <a
                      href={capture.active_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm text-primary hover:underline flex items-center gap-1"
                    >
                      {capture.active_url.slice(0, 40)}...
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </>
              )}

              {/* AI Understanding */}
              {analysis && (
                <>
                  <Separator />
                  <div>
                    <div className="flex items-center gap-2 mb-2">
                      <Brain className="h-4 w-4 text-primary" />
                      <p className="text-sm font-medium">AI Understanding</p>
                    </div>
                    <p className="text-sm text-muted-foreground leading-relaxed">
                      {analysis.understanding}
                    </p>
                    <div className="flex items-center gap-3 mt-3">
                      <div className="flex-1">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-xs text-muted-foreground">Confidence</span>
                          <span className="text-xs font-medium">{confidencePercent}%</span>
                        </div>
                        <Progress value={confidencePercent} className="h-1.5" />
                      </div>
                    </div>
                    {analysis.understanding_changed === 1 && (
                      <Badge variant="outline" className="mt-2 text-xs">
                        Understanding updated
                      </Badge>
                    )}
                  </div>
                </>
              )}

              {/* Mouse position */}
              {capture.parsedMousePosition && (
                <>
                  <Separator />
                  <div>
                    <p className="text-sm font-medium mb-2">Mouse Position</p>
                    <p className="text-sm text-muted-foreground">
                      X: {capture.parsedMousePosition.x}, Y: {capture.parsedMousePosition.y}
                    </p>
                  </div>
                </>
              )}

              {/* Sync status */}
              <Separator />
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">Sync status:</span>
                <Badge
                  variant={
                    capture.sync_status === 'synced'
                      ? 'default'
                      : capture.sync_status === 'failed'
                        ? 'destructive'
                        : 'secondary'
                  }
                  className="text-xs"
                >
                  {capture.sync_status}
                </Badge>
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
