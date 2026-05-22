/**
 * QuestionsQueue Component
 *
 * Shows a list of pending questions that can be answered from the dashboard.
 * Users can view, answer, or dismiss questions from this queue.
 *
 * Per Product_spec.md Section 5.5 - Question queue
 * and task20-order4.md requirements
 */

import { useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { HelpCircle, AlertCircle, X } from 'lucide-react'
import { Card, CardHeader, CardContent, CardTitle } from '@/renderer/components/ui/card'
import { Button } from '@/renderer/components/ui/button'
import { Badge } from '@/renderer/components/ui/badge'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { usePendingQuestions, useQuestionPanel } from '@/renderer/stores'
import { transitions, staggerContainer, staggerItem } from '@/renderer/lib/animations'
import type { Question } from '@/renderer/stores/questions-store'

/**
 * Format relative time
 */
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
 * Single question item in the queue
 */
interface QuestionItemProps {
  question: Question
  onAnswer: (question: Question) => void
  onDismiss: (questionId: string) => void
}

function QuestionItem({ question, onAnswer, onDismiss }: QuestionItemProps) {
  const handleDismiss = (e: React.MouseEvent) => {
    e.stopPropagation() // Prevent triggering onAnswer
    onDismiss(question.id)
  }

  return (
    <motion.div variants={staggerItem} transition={transitions.snappy}>
      <Card
        className="cursor-pointer transition-colors hover:bg-accent/50 relative group"
        onClick={() => onAnswer(question)}
      >
        {/* Dismiss button */}
        <button
          onClick={handleDismiss}
          className="absolute top-2 right-2 p-1 rounded-md opacity-0 group-hover:opacity-100 transition-opacity hover:bg-muted z-10"
          aria-label="Dismiss question"
        >
          <X className="w-4 h-4 text-muted-foreground hover:text-foreground" />
        </button>

        <CardContent className="p-4">
          <div className="flex items-start justify-between gap-4">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-2">
                <HelpCircle className="w-4 h-4 text-primary" />
                <Badge variant="outline" className="text-xs border-primary/30 text-primary">
                  Question
                </Badge>
              </div>

              {/* Question text */}
              <p className="text-sm text-foreground line-clamp-2">{question.question_text}</p>

              {/* Metadata */}
              <div className="flex items-center gap-4 mt-2 text-xs text-muted-foreground">
                <span>{formatRelativeTime(question.created_at)}</span>
              </div>
            </div>

          </div>
        </CardContent>
      </Card>
    </motion.div>
  )
}

/**
 * Empty state when no questions
 */
function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-center">
      <div className="rounded-full bg-muted p-4 mb-4">
        <HelpCircle className="h-8 w-8 text-muted-foreground" />
      </div>
      <h3 className="text-lg font-medium mb-2">No pending questions</h3>
      <p className="text-sm text-muted-foreground max-w-sm">
        When Nimbus needs help understanding your workflows, questions will appear here.
      </p>
    </div>
  )
}

/**
 * Loading skeleton
 */
function LoadingSkeleton() {
  return (
    <div className="space-y-3">
      {[1, 2, 3].map((i) => (
        <Card key={i}>
          <CardContent className="p-4">
            <div className="flex items-start gap-4">
              <div className="flex-1 space-y-2">
                <div className="flex items-center gap-2">
                  <Skeleton className="h-4 w-4 rounded" />
                  <Skeleton className="h-5 w-16" />
                  <Skeleton className="h-4 w-20" />
                </div>
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-16 mt-2" />
              </div>
              <Skeleton className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

/**
 * QuestionsQueue Component
 */
export function QuestionsQueue() {
  const { questions, count, isLoading, error, fetchPendingQuestions } = usePendingQuestions()
  const { showPanel, dismissQuestion } = useQuestionPanel()

  // Fetch questions on mount
  useEffect(() => {
    fetchPendingQuestions()
  }, [fetchPendingQuestions])

  // Handle clicking a question to answer it
  const handleAnswerQuestion = (question: Question) => {
    showPanel(question)
  }

  // Handle dismissing a question
  const handleDismissQuestion = (questionId: string) => {
    dismissQuestion(questionId)
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              Pending Questions
              {count > 0 && (
                <Badge variant="secondary" className="ml-2">
                  {count}
                </Badge>
              )}
            </CardTitle>
          </div>
          {count > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => fetchPendingQuestions()}
            >
              Refresh
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {/* Error state */}
        {error && (
          <div className="flex items-center gap-2 text-destructive mb-4 p-3 bg-destructive/10 rounded-md">
            <AlertCircle className="w-4 h-4" />
            <span className="text-sm">{error}</span>
          </div>
        )}

        {/* Loading state */}
        {isLoading && <LoadingSkeleton />}

        {/* Empty state */}
        {!isLoading && questions.length === 0 && <EmptyState />}

        {/* Questions list */}
        {!isLoading && questions.length > 0 && (
          <motion.div
            variants={staggerContainer(0.05)}
            initial="initial"
            animate="animate"
            className="space-y-3"
          >
            <AnimatePresence>
              {questions.map((question) => (
                <QuestionItem
                  key={question.id}
                  question={question}
                  onAnswer={handleAnswerQuestion}
                  onDismiss={handleDismissQuestion}
                />
              ))}
            </AnimatePresence>
          </motion.div>
        )}
      </CardContent>
    </Card>
  )
}
