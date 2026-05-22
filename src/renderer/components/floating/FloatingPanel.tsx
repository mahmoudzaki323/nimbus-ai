import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Play, Pause, Square, Minus, LayoutDashboard, ArrowUp, HelpCircle } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { Input } from '@/renderer/components/ui/input'
import { Badge } from '@/renderer/components/ui/badge'
import { useWorkflowStore } from '@/renderer/stores/workflow-store'
import { useQuestionPanel } from '@/renderer/stores'
import { cn } from '@/renderer/lib/utils'
import { motion, AnimatePresence } from 'framer-motion'

type RecordingState = 'recording' | 'paused' | 'stopped'

/**
 * Floating recording panel - horizontal macOS-native control bar design
 * Per Product_spec.md Sections 9.1-9.7 (Design system)
 *
 * Design goals:
 * - Horizontal, compact control bar (like Zoom/Apple utility panels)
 * - Clean window chrome with proper traffic light handling
 * - Subtle shadows, minimal borders
 * - Native-feeling hover/press states
 * - Questions appear as FULLY EXPANDED PANEL with no scrolling
 */
export function FloatingPanel() {
  const [recordingState, setRecordingState] = useState<RecordingState>('stopped')
  const [customAnswer, setCustomAnswer] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isPrivacyBlocked, setIsPrivacyBlocked] = useState(false)
  const privacyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const { activeWorkflow, startWorkflow, stopWorkflow, fetchRecentWorkflows } = useWorkflowStore()
  const { activeQuestion, isPanelVisible, hidePanel, answerQuestion, snoozeQuestion } =
    useQuestionPanel()

  const statusLabel = useMemo(() => {
    if (recordingState === 'recording' && isPrivacyBlocked) return 'Private'
    if (recordingState === 'recording') return 'Observing'
    if (recordingState === 'paused') return 'Paused'
    return 'Stopped'
  }, [recordingState, isPrivacyBlocked])

  useEffect(() => {
    void fetchRecentWorkflows()
  }, [fetchRecentWorkflows])

  // CRITICAL: Resize window when question appears/disappears
  useEffect(() => {
    const updateWindowMode = async () => {
      try {
        const hasQuestion = isPanelVisible && activeQuestion

        // Don't show questions in the floating panel after recording stops.
        // The main window will handle display instead.
        if (hasQuestion && recordingState === 'stopped') {
          hidePanel()
          return
        }

        const mode = hasQuestion ? 'question' : 'compact'

        // Add small delay to ensure content is rendered before resize
        if (hasQuestion) {
          await new Promise(resolve => setTimeout(resolve, 50))
        }

        await window.api?.floating?.setMode?.(mode)
      } catch (error) {
        console.error('[FloatingPanel] Failed to set window mode:', error)
      }
    }
    updateWindowMode()
  }, [isPanelVisible, activeQuestion, recordingState, hidePanel])

  useEffect(() => {
    const syncRecordingState = async () => {
      try {
        if (window.api?.recording?.getStatus) {
          const status = await window.api.recording.getStatus()
          setRecordingState(status)
        }
      } catch (error) {
        console.error('[FloatingPanel] Error fetching recording status:', error)
      }
    }

    syncRecordingState()

    if (window.api?.captureEngine?.onStateChange) {
      const unsubscribe = window.api.captureEngine.onStateChange((state: RecordingState) => {
        setRecordingState(state)
      })
      return unsubscribe
    }
    return undefined
  }, [])

  // Listen for privacy block events — auto-clear after 6s of no events
  useEffect(() => {
    if (!window.api?.captureEngine?.onPrivacyBlock) return undefined

    const unsubscribe = window.api.captureEngine.onPrivacyBlock(() => {
      setIsPrivacyBlocked(true)

      if (privacyTimeoutRef.current) {
        clearTimeout(privacyTimeoutRef.current)
      }
      privacyTimeoutRef.current = setTimeout(() => {
        setIsPrivacyBlocked(false)
        privacyTimeoutRef.current = null
      }, 6000)
    })

    return () => {
      unsubscribe()
      if (privacyTimeoutRef.current) {
        clearTimeout(privacyTimeoutRef.current)
      }
    }
  }, [])

  // Switch to main window when quota is exceeded so the dialog shows there
  const switchToMainIfQuotaExceeded = useCallback(async () => {
    const { quotaExceeded } = useWorkflowStore.getState()
    if (quotaExceeded) {
      try {
        await window.api?.window?.show()
        await window.api?.floating?.hide()
      } catch (error) {
        console.error('[FloatingPanel] Error switching to main window:', error)
      }
      return true
    }
    return false
  }, [])

  const handlePauseResume = useCallback(async () => {
    try {
      if (recordingState === 'recording' && window.api?.recording?.pause) {
        const result = await window.api.recording.pause()
        if (result.success) {
          setRecordingState('paused')
        } else {
          console.error('[FloatingPanel] Pause failed:', result.error)
        }
        return
      }

      if (recordingState !== 'recording') {
        const resumed = await startWorkflow()
        if (!resumed) {
          await switchToMainIfQuotaExceeded()
        }
      }
    } catch (error) {
      console.error('[FloatingPanel] Error toggling recording:', error)
    }
  }, [recordingState, startWorkflow, switchToMainIfQuotaExceeded])

  const handleStop = useCallback(async () => {
    const stopped = await stopWorkflow()
    if (!stopped) {
      console.error('[FloatingPanel] Failed to stop workflow')
      return
    }

    setRecordingState('stopped')
    setIsPrivacyBlocked(false)
    if (privacyTimeoutRef.current) {
      clearTimeout(privacyTimeoutRef.current)
      privacyTimeoutRef.current = null
    }

    // Return to dashboard instead of disappearing
    try {
      await window.api?.window?.show()
      await window.api?.floating?.hide()
    } catch (error) {
      console.error('[FloatingPanel] Error returning to dashboard:', error)
    }
  }, [stopWorkflow])

  const handleMinimize = useCallback(async () => {
    try {
      await window.api?.floating?.minimize()
    } catch (error) {
      console.error('[FloatingPanel] Error minimizing:', error)
    }
  }, [])

  const handleOpenDashboard = useCallback(async () => {
    try {
      await window.api?.window?.show()
      await window.api?.floating?.hide()
    } catch (error) {
      console.error('[FloatingPanel] Error opening dashboard:', error)
    }
  }, [])

  const handleSuggestedAnswer = async (answer: string) => {
    if (!activeQuestion || isSubmitting) return
    setIsSubmitting(true)
    try {
      await answerQuestion(activeQuestion.id, answer)
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleCustomAnswer = async () => {
    if (!activeQuestion || !customAnswer.trim() || isSubmitting) return
    setIsSubmitting(true)
    try {
      await answerQuestion(activeQuestion.id, customAnswer.trim())
      setCustomAnswer('')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleSnooze = async () => {
    if (!activeQuestion) return
    await snoozeQuestion(activeQuestion.id, 1)
  }

  // Whether the panel is in expanded question mode
  const isQuestionMode = isPanelVisible && !!activeQuestion && recordingState !== 'stopped'

  // Status indicator color - SOLID (no pulse)
  const statusColor = useMemo(() => {
    if (recordingState === 'recording' && isPrivacyBlocked) return 'bg-status-paused'
    if (recordingState === 'recording') return 'bg-green-500'
    if (recordingState === 'paused') return 'bg-status-paused'
    return 'bg-muted-foreground/40'
  }, [recordingState, isPrivacyBlocked])

  return (
    <div className="flex flex-col h-full glass-bg">
      {/* Main Control Bar - Horizontal macOS-native design */}
      <div
        className={cn(
          "flex items-center gap-1.5 px-3 h-[44px] shrink-0",
          "bg-popover/95 backdrop-blur-sm",
          "border-b border-white/5"
        )}
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      >
        {/* Status indicator + Label */}
        <div
          className={cn(
            "flex items-center gap-2 select-none",
            isQuestionMode && "pr-3 mr-1 border-r border-white/10"
          )}
        >
          {/* SOLID recording indicator - no pulse */}
          <div className={cn(
            "h-2.5 w-2.5 rounded-full transition-colors duration-300",
            statusColor
          )} />
          <span className="text-xs font-medium text-foreground/90 whitespace-nowrap">
            {statusLabel}
          </span>
        </div>

        {/* Active workflow name - only in question mode */}
        {isQuestionMode && activeWorkflow && (
          <span className="text-xs text-muted-foreground truncate max-w-[160px] px-2 mr-1">
            {activeWorkflow.name || 'Untitled Workflow'}
          </span>
        )}

        {/* Spacer */}
        <div className="flex-1" />

        {/* Control Buttons */}
        <div
          className="flex items-center gap-1"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        >
          {/* Pause/Resume - only in question mode (isQuestionMode implies not stopped) */}
          {isQuestionMode && (
            <Button
              variant="ghost"
              size="icon"
              className={cn(
                "h-7 w-7 rounded-md",
                recordingState === 'paused' && "bg-primary/10 text-primary hover:bg-primary/20"
              )}
              onClick={handlePauseResume}
              title={recordingState === 'recording' ? 'Pause' : 'Resume'}
            >
              {recordingState === 'recording' ? (
                <Pause className="h-3.5 w-3.5" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
            </Button>
          )}

          {/* Minimize - only in compact mode */}
          {!isQuestionMode && (
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 rounded-md hover:bg-muted"
              onClick={handleMinimize}
              title="Minimize"
            >
              <Minus className="h-3.5 w-3.5" />
            </Button>
          )}

          {/* Stop/End - always visible */}
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 rounded-md hover:bg-destructive/10 hover:text-destructive"
            onClick={handleStop}
            title={activeWorkflow ? 'End Workflow' : 'Stop'}
          >
            <Square className="h-3.5 w-3.5 fill-current" />
          </Button>

          {/* Divider + Dashboard - only in question mode */}
          {isQuestionMode && (
            <>
              <div className="w-px h-4 bg-white/10 mx-1" />
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 rounded-md"
                onClick={handleOpenDashboard}
                title="Open Dashboard"
              >
                <LayoutDashboard className="h-3.5 w-3.5" />
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Question Panel - EXPANDS below control bar (not modal overlay) */}
      <AnimatePresence>
        {isPanelVisible && activeQuestion && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ type: "spring", stiffness: 400, damping: 35 }}
            className="glass-bg flex flex-col"
          >
            {/* Question Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 bg-primary/5 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/10">
                  <HelpCircle className="h-4 w-4 text-primary" />
                </div>
                <div>
                  <span className="text-sm font-medium">Quick Question</span>
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-xs px-2.5 border-white/10 hover:bg-white/10 text-muted-foreground hover:text-foreground"
                onClick={handleSnooze}
                disabled={isSubmitting}
              >
                Answer later
              </Button>
            </div>

            {/* Question Content - NO SCROLL, fits entire card */}
            <div className="px-4 pt-4 pb-2.5 space-y-4">
              {/* Question text */}
              <p className="text-sm text-foreground leading-relaxed break-words">
                {activeQuestion.question_text}
              </p>

              {/* Context badge */}
              <div className="flex items-center gap-2">
                <Badge variant="secondary" className="text-[11px] px-2 py-0.5 h-5 font-medium">
                  Question
                </Badge>
              </div>

              {/* Suggested Answers */}
              {activeQuestion.suggested_answers && activeQuestion.suggested_answers.length > 0 && (
                <div className="space-y-2">
                  <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide">
                    Suggested Answers
                  </span>
                  <div className="grid gap-2">
                    {activeQuestion.suggested_answers.slice(0, 3).map((suggestion, index) => (
                      <Button
                        key={index}
                        variant="outline"
                        className="h-auto min-h-9 w-full justify-start text-left px-3 py-2 text-sm border-white/10 hover:bg-primary/10 hover:text-primary hover:border-primary/30 transition-colors whitespace-normal break-words"
                        onClick={() => handleSuggestedAnswer(suggestion)}
                        disabled={isSubmitting}
                      >
                        <span className="line-clamp-2">{suggestion}</span>
                      </Button>
                    ))}
                  </div>
                </div>
              )}

              {/* Custom Answer Input */}
              <div className="space-y-2">
                <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide">
                  Or type your answer
                </span>
                <div className="flex gap-2">
                  <Input
                    placeholder="Type your answer..."
                    value={customAnswer}
                    onChange={(e) => setCustomAnswer(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault()
                        handleCustomAnswer()
                      }
                    }}
                    className="h-9 text-sm bg-background/50 border-white/10 flex-1"
                    disabled={isSubmitting}
                  />
                  <Button
                    size="icon"
                    className="h-9 w-9 shrink-0"
                    onClick={handleCustomAnswer}
                    disabled={!customAnswer.trim() || isSubmitting}
                  >
                    <ArrowUp className="h-4 w-4" strokeWidth={2.5} />
                  </Button>
                </div>
              </div>

            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
