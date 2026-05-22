/**
 * Start Recording Banner Component
 * Prominent CTA shown to first-time users who haven't started recording yet
 *
 * Per manual recording start plan:
 * - Shows at top of main content area (Workflows page initially)
 * - Dismissible with X button
 * - Persists until user manually starts recording
 * - Framer Motion slideDown animation
 */

import { motion } from 'framer-motion'
import { Play, X } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { Card } from '@/renderer/components/ui/card'
import { variants, transitions } from '@/renderer/lib/animations'

interface StartRecordingBannerProps {
  onStartRecording: () => void
  onDismiss?: () => void
}

/**
 * Prominent banner shown to first-time users who haven't started recording yet
 * Appears at the top of the main content area
 * Persists until user manually starts recording
 */
export function StartRecordingBanner({
  onStartRecording,
  onDismiss,
}: StartRecordingBannerProps) {
  return (
    <motion.div
      variants={variants.slideUp}
      initial="initial"
      animate="animate"
      exit="exit"
      transition={transitions.snappy}
      className="mb-6"
    >
      <Card className="border-primary/50 bg-primary/5 p-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1">
            <div className="flex items-center gap-2 mb-2">
              <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center">
                <Play className="h-4 w-4 text-primary" />
              </div>
              <h3 className="font-semibold">Ready to start capturing?</h3>
            </div>
            <p className="text-sm text-muted-foreground mb-4">
              Start a workflow to begin capturing. Nimbus will group everything you do under this
              workflow and run quietly in the background. You can pause anytime.
            </p>
            <Button onClick={onStartRecording} size="lg" className="w-full sm:w-auto">
              Start Workflow
              <Play className="ml-2 h-4 w-4" />
            </Button>
          </div>
          {onDismiss && (
            <Button
              variant="ghost"
              size="icon"
              onClick={onDismiss}
              className="h-8 w-8 shrink-0"
              aria-label="Dismiss banner"
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </Card>
    </motion.div>
  )
}
