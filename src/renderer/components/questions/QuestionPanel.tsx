/**
 * QuestionPanel Component
 *
 * Slides in from bottom-right when a question needs to be answered.
 * Shows question text, quick answer options, and free text input.
 *
 * Per Product_spec.md Section 9.12 - Question Notification UI
 */

import { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { HelpCircle, X, Clock, ArrowUp } from 'lucide-react'
import { Card, CardHeader, CardContent, CardTitle } from '@/renderer/components/ui/card'
import { Button } from '@/renderer/components/ui/button'
import { Input } from '@/renderer/components/ui/input'
import { useQuestionPanel } from '@/renderer/stores'
import { variants, transitions } from '@/renderer/lib/animations'


/**
 * QuestionPanel Component
 */
export function QuestionPanel() {
  const { activeQuestion, isPanelVisible, hidePanel, answerQuestion, snoozeQuestion } =
    useQuestionPanel()

  const [customAnswer, setCustomAnswer] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Handle answering with a suggested option
  const handleSuggestedAnswer = async (answer: string) => {
    if (!activeQuestion || isSubmitting) return
    setIsSubmitting(true)

    try {
      await answerQuestion(activeQuestion.id, answer)
    } finally {
      setIsSubmitting(false)
    }
  }

  // Handle answering with custom text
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

  // Handle snooze
  const handleSnooze = async () => {
    if (!activeQuestion) return
    await snoozeQuestion(activeQuestion.id, 1)
  }

  // Handle keyboard submit
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleCustomAnswer()
    }
  }

  return (
    <AnimatePresence>
      {isPanelVisible && activeQuestion && (
        <motion.div
          variants={variants.slideFromBottom}
          initial="initial"
          animate="animate"
          exit="exit"
          transition={transitions.gentle}
          className="fixed bottom-6 right-6 w-80 z-50"
        >
          <Card className="shadow-lg border-primary/20 bg-card/95 backdrop-blur-sm">
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm flex items-center gap-2">
                  <HelpCircle className="w-4 h-4 text-primary" />
                  Quick question
                </CardTitle>
                {/* Close button */}
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  onClick={hidePanel}
                >
                  <X className="h-4 w-4" />
                  <span className="sr-only">Close</span>
                </Button>
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              {/* Question text */}
              <p className="max-h-40 overflow-y-auto pr-1 text-sm text-foreground whitespace-pre-wrap break-words">
                {activeQuestion.question_text}
              </p>

              {/* Suggested answers */}
              {activeQuestion.suggested_answers && activeQuestion.suggested_answers.length > 0 && (
                <div className="space-y-2">
                  {activeQuestion.suggested_answers.map((suggestion, i) => (
                    <Button
                      key={i}
                      variant="outline"
                      size="sm"
                      className="w-full justify-start text-left h-auto py-2 px-3 whitespace-normal break-words"
                      onClick={() => handleSuggestedAnswer(suggestion)}
                      disabled={isSubmitting}
                    >
                      <span className="line-clamp-2">{suggestion}</span>
                    </Button>
                  ))}
                </div>
              )}

              {/* Free text input */}
              <div className="flex gap-2">
                <Input
                  placeholder="Or type your answer..."
                  value={customAnswer}
                  onChange={(e) => setCustomAnswer(e.target.value)}
                  onKeyDown={handleKeyDown}
                  className="flex-1"
                  disabled={isSubmitting}
                />
                <Button
                  size="icon"
                  onClick={handleCustomAnswer}
                  disabled={!customAnswer.trim() || isSubmitting}
                >
                  <ArrowUp className="h-4 w-4" />
                  <span className="sr-only">Send</span>
                </Button>
              </div>

              {/* Answer later (snooze) */}
              <Button
                variant="ghost"
                size="sm"
                className="w-full text-muted-foreground"
                onClick={handleSnooze}
                disabled={isSubmitting}
              >
                <Clock className="w-4 h-4 mr-2" />
                Answer later (snooze 1 hour)
              </Button>
            </CardContent>
          </Card>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
