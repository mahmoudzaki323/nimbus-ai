import { motion } from 'framer-motion'
import { cn } from '@/renderer/lib/utils'
import { recordingPulse, prefersReducedMotion } from '@/renderer/lib/animations'
import { useAiStatus, useAnalysisCount, useWorkflowStore } from '@/renderer/stores/workflow-store'

interface RecordingStatusProps {
  isRecording?: boolean
  className?: string
}

/**
 * Recording status indicator for the sidebar footer
 * Shows a pulsing green dot when recording, muted dot when paused
 * Also displays AI analysis status and count
 * Per Product_spec.md Section 9.9
 */
export function RecordingStatus({ isRecording = false, className }: RecordingStatusProps) {
  const activeWorkflow = useWorkflowStore((state) => state.activeWorkflow)
  const aiStatus = useAiStatus()
  const analysisCount = useAnalysisCount()

  const isAnalyzing = aiStatus === 'analyzing'
  const hasActiveWorkflow = !!activeWorkflow
  const statusText = isRecording ? 'Observing' : hasActiveWorkflow ? 'Paused' : 'Ready'
  const statusAriaLabel = isRecording
    ? 'Observing'
    : hasActiveWorkflow
      ? 'Recording paused'
      : 'Recording ready'

  return (
    <div
      className={cn(
        'flex items-center gap-2.5 px-3 py-2.5 rounded-md',
        'transition-colors duration-150',
        'hover:bg-sidebar-accent/50',
        className
      )}
      role="status"
      aria-live="polite"
      aria-label={statusAriaLabel}
    >
      {/* Status indicator */}
      <div className="relative flex items-center justify-center">
        {/* Pulse ring animation when recording */}
        {isRecording && !prefersReducedMotion && (
          <motion.div
            className="absolute inset-0 rounded-full bg-status-recording/30"
            initial={{ scale: 1, opacity: 1 }}
            animate={{ scale: 2, opacity: 0 }}
            transition={{
              duration: 1.5,
              repeat: Infinity,
              repeatType: 'loop',
              ease: 'easeOut'
            }}
          />
        )}

        {/* Main dot */}
        {isRecording && !prefersReducedMotion ? (
          <motion.div
            className="h-2 w-2 rounded-full bg-status-recording relative"
            variants={recordingPulse}
            animate="animate"
          />
        ) : (
          <div
            className={cn(
              'h-2 w-2 rounded-full transition-colors duration-300 relative',
              isRecording ? 'bg-status-recording' : 'bg-muted-foreground/50'
            )}
          />
        )}
      </div>

      {/* Status text */}
      <div className="flex flex-col group-data-[collapsible=icon]:hidden">
        <span className={cn(
          "text-xs font-medium transition-colors duration-200",
          isRecording ? "text-status-recording" : "text-muted-foreground"
        )}>
          {statusText}
        </span>

        {/* AI status indicator */}
        {hasActiveWorkflow && (
          <span className="text-[10px] text-muted-foreground">
            {isAnalyzing ? 'AI analyzing...' : `${analysisCount} analyses`}
          </span>
        )}
      </div>
    </div>
  )
}
