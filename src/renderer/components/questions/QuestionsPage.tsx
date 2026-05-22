/**
 * QuestionsPage Component
 *
 * Main page for viewing and managing all pending questions.
 * Each question expands inline to show suggested answers and custom answer input.
 *
 * Per task20-order4.md requirements
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import { usePendingQuestions, useQuestionStats, useQuestionsStore } from '@/renderer/stores'
import { Card, CardHeader, CardContent, CardTitle, CardDescription } from '@/renderer/components/ui/card'
import { Badge } from '@/renderer/components/ui/badge'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { Button } from '@/renderer/components/ui/button'
import { Input } from '@/renderer/components/ui/input'
import { cn } from '@/renderer/lib/utils'
import {
  MessageSquareText,
  ArrowUp,
  RefreshCw,
  X,
  ChevronDown,
  Image as ImageIcon,
} from 'lucide-react'

/**
 * Lazy-loads and displays the screenshot for the capture that triggered a question.
 * Shows a small thumbnail that can be clicked to view an enlarged version.
 */
function CaptureScreenshot({ captureId }: { captureId: string }) {
  const [src, setSrc] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [enlarged, setEnlarged] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setFailed(false)
    setSrc(null)

    window.api.storage
      .getScreenshot(captureId)
      .then((base64: string | null) => {
        if (cancelled) return
        if (base64) {
          setSrc(`data:image/webp;base64,${base64}`)
        } else {
          setFailed(true)
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => { cancelled = true }
  }, [captureId])

  // Close lightbox on Escape key
  useEffect(() => {
    if (!enlarged) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEnlarged(false)
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [enlarged])

  if (failed) return null
  if (loading) return <Skeleton className="h-20 w-36 rounded-md" />

  return (
    <>
      <button
        type="button"
        onClick={() => setEnlarged(true)}
        className="block rounded-md overflow-hidden border border-border/50 hover:border-primary/40 transition-colors cursor-zoom-in"
      >
        <img
          src={src!}
          alt="Screen capture when question was asked"
          className="h-20 w-36 rounded-md object-cover"
        />
      </button>

      {/* Lightbox overlay */}
      {enlarged && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm cursor-zoom-out"
          onClick={() => setEnlarged(false)}
        >
          <img
            src={src!}
            alt="Screen capture when question was asked (enlarged)"
            className="max-h-[85vh] max-w-[90vw] rounded-lg border border-border/30 shadow-2xl object-contain"
          />
        </div>
      )}
    </>
  )
}

function formatRelativeTime(timestamp: number): string {
  const now = Date.now()
  const diff = now - timestamp
  const minutes = Math.floor(diff / (1000 * 60))
  const hours = Math.floor(diff / (1000 * 60 * 60))
  const days = Math.floor(diff / (1000 * 60 * 60 * 24))

  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes}m ago`
  if (hours < 24) return `${hours}h ago`
  return `${days}d ago`
}

/**
 * QuestionsPage Component
 */
export function QuestionsPage() {
  const { questions, count, isLoading, error, fetchPendingQuestions } = usePendingQuestions()
  const { fetchQuestionStats } = useQuestionStats()
  const answerQuestion = useQuestionsStore((state) => state.answerQuestion)
  const dismissQuestion = useQuestionsStore((state) => state.dismissQuestion)
  const hidePanel = useQuestionsStore((state) => state.hidePanel)
  const isPanelVisible = useQuestionsStore((state) => state.isPanelVisible)

  const [selectedQuestionId, setSelectedQuestionId] = useState<string | null>(null)
  const [customAnswer, setCustomAnswer] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const selectedQuestion = useMemo(
    () => questions.find((question) => question.id === selectedQuestionId) ?? null,
    [questions, selectedQuestionId]
  )

  const refreshQuestionData = useCallback(async () => {
    await Promise.all([fetchPendingQuestions(), fetchQuestionStats()])
  }, [fetchPendingQuestions, fetchQuestionStats])

  useEffect(() => {
    void refreshQuestionData()
  }, [refreshQuestionData])

  useEffect(() => {
    if (selectedQuestionId && !questions.some((question) => question.id === selectedQuestionId)) {
      setSelectedQuestionId(null)
      setCustomAnswer('')
    }
  }, [questions, selectedQuestionId])

  useEffect(() => {
    if (isPanelVisible) {
      hidePanel()
    }
  }, [hidePanel, isPanelVisible])

  const handleSelectQuestion = (questionId: string) => {
    setSelectedQuestionId((currentQuestionId) =>
      currentQuestionId === questionId ? null : questionId
    )
    setCustomAnswer('')
  }

  const handleDismissQuestion = async (questionId: string) => {
    const wasDismissed = await dismissQuestion(questionId)
    if (!wasDismissed) return

    await refreshQuestionData()
    if (questionId === selectedQuestionId) {
      setSelectedQuestionId(null)
      setCustomAnswer('')
    }
  }

  const handleSuggestedAnswer = async (answer: string) => {
    if (!selectedQuestion || isSubmitting) return

    setIsSubmitting(true)
    try {
      const wasAnswered = await answerQuestion(selectedQuestion.id, answer)
      if (wasAnswered) {
        await refreshQuestionData()
        setCustomAnswer('')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleCustomAnswer = async () => {
    if (!selectedQuestion || !customAnswer.trim() || isSubmitting) return

    setIsSubmitting(true)
    try {
      const wasAnswered = await answerQuestion(selectedQuestion.id, customAnswer.trim())
      if (wasAnswered) {
        await refreshQuestionData()
        setCustomAnswer('')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleCustomAnswerKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      void handleCustomAnswer()
    }
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Questions
        </h1>
        <p className="text-sm text-muted-foreground mt-1.5">
          Help Nimbus understand your workflows by answering questions about your activity
        </p>
      </div>

      {/* Pending Questions */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              Pending Questions
              {count > 0 && (
                <Badge variant="secondary" className="ml-2">
                  {count}
                </Badge>
              )}
            </CardTitle>
            {count > 0 && (
              <Button variant="outline" size="sm" onClick={() => void refreshQuestionData()}>
                <RefreshCw className="mr-2 h-4 w-4" />
                Refresh
              </Button>
            )}
          </div>
          <CardDescription>Select a question to expand and answer it</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 px-6 pb-6 pt-1">
          {error && (
            <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <div className="flex items-center justify-between gap-2">
                <span>{error}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1.5 shrink-0 text-destructive hover:text-destructive"
                  onClick={() => void refreshQuestionData()}
                >
                  <RefreshCw className="h-3 w-3" />
                  Retry
                </Button>
              </div>
            </div>
          )}

          {isLoading && (
            <div className="space-y-3">
              {[1, 2, 3].map((item) => (
                <div key={item} className="rounded-lg border p-3 space-y-2">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-3 w-20" />
                </div>
              ))}
            </div>
          )}

          {!isLoading && questions.length === 0 && !error && (
            <div className="rounded-lg p-6 text-center">
              <p className="font-medium">No pending questions</p>
              <p className="text-sm text-muted-foreground mt-1">
                During recording, AI may ask clarification questions to better understand your workflow. They will appear here.
              </p>
            </div>
          )}

          {!isLoading &&
            questions.map((question) => {
              const isExpanded = selectedQuestionId === question.id
              return (
                <div
                  key={question.id}
                  className={cn(
                    'w-full rounded-lg border transition-colors',
                    isExpanded
                      ? 'border-primary/50 bg-primary/5'
                      : 'hover:bg-accent/50'
                  )}
                >
                  {/* Question header — always visible */}
                  <div className="flex items-start justify-between gap-3 p-3">
                    <button
                      type="button"
                      onClick={() => handleSelectQuestion(question.id)}
                      className="min-w-0 flex-1 text-left"
                      aria-expanded={isExpanded}
                    >
                      <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1">
                        <MessageSquareText className="h-3.5 w-3.5" />
                        <span>{formatRelativeTime(question.created_at)}</span>
                      </div>
                      <p className={cn('text-sm text-foreground', !isExpanded && 'line-clamp-2')}>
                        {question.question_text}
                      </p>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation()
                          void handleDismissQuestion(question.id)
                        }}
                        className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        aria-label="Dismiss question"
                      >
                        <X className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectQuestion(question.id)}
                        className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        aria-label={isExpanded ? 'Collapse question' : 'Expand question'}
                      >
                        <ChevronDown
                          className={cn(
                            'h-4 w-4 transition-transform duration-200',
                            isExpanded && 'rotate-180'
                          )}
                        />
                      </button>
                    </div>
                  </div>

                  {/* Expandable answer section */}
                  {isExpanded && (
                    <div className="border-t border-primary/20 px-3 pb-3 pt-3 space-y-3">
                      {question.suggested_answers && question.suggested_answers.length > 0 && (
                        <div className="space-y-2">
                          <p className="text-xs font-medium text-muted-foreground">Suggested Answers</p>
                          <div className="space-y-1.5">
                            {question.suggested_answers.map((suggestedAnswer, index) => (
                              <Button
                                key={`${question.id}-suggested-${index}`}
                                variant="outline"
                                className="w-full justify-start h-auto py-2.5 px-3 text-left text-sm whitespace-normal"
                                onClick={() => {
                                  void handleSuggestedAnswer(suggestedAnswer)
                                }}
                                disabled={isSubmitting}
                              >
                                {suggestedAnswer}
                              </Button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="space-y-1.5">
                        <p className="text-xs font-medium text-muted-foreground">Or type your own answer</p>
                        <div className="flex gap-2">
                          <Input
                            placeholder="Type your answer..."
                            value={customAnswer}
                            onChange={(event) => setCustomAnswer(event.target.value)}
                            onKeyDown={handleCustomAnswerKeyDown}
                            disabled={isSubmitting}
                            className="h-9"
                          />
                          <Button
                            size="icon"
                            className="h-9 w-9"
                            onClick={() => {
                              void handleCustomAnswer()
                            }}
                            disabled={!customAnswer.trim() || isSubmitting}
                          >
                            <ArrowUp className="h-4 w-4" />
                            <span className="sr-only">Submit answer</span>
                          </Button>
                        </div>
                      </div>

                      {/* Triggering capture screenshot — small thumbnail with click-to-enlarge */}
                      {question.capture_id && (
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            <ImageIcon className="h-3 w-3" />
                            <span>
                              Screen when asked
                              {question.capture?.active_app?.name && (
                                <> &mdash; {question.capture.active_app.name}</>
                              )}
                            </span>
                          </div>
                          <CaptureScreenshot captureId={question.capture_id} />
                        </div>
                      )}

                    </div>
                  )}
                </div>
              )
            })}
        </CardContent>
      </Card>
    </div>
  )
}
