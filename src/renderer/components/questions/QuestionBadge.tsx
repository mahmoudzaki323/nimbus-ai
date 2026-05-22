/**
 * QuestionBadge Component
 *
 * Shows the count of pending questions as a badge.
 * Used in the sidebar navigation to indicate questions that need attention.
 *
 * Per task20-order4.md requirements
 */

import { motion, AnimatePresence } from 'framer-motion'
import { useQuestionBadge } from '@/renderer/stores'
import { cn } from '@/renderer/lib/utils'
import { transitions } from '@/renderer/lib/animations'

interface QuestionBadgeProps {
  className?: string
}

/**
 * QuestionBadge Component
 */
export function QuestionBadge({ className }: QuestionBadgeProps) {
  const count = useQuestionBadge()

  if (count === 0) return null

  return (
    <AnimatePresence>
      <motion.span
        initial={{ scale: 0, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0, opacity: 0 }}
        transition={transitions.spring}
        className={cn(
          'inline-flex items-center justify-center',
          'min-w-5 h-5 px-1.5 text-xs font-medium',
          'bg-primary text-primary-foreground rounded-full',
          className
        )}
      >
        {count > 99 ? '99+' : count}
      </motion.span>
    </AnimatePresence>
  )
}

/**
 * Inline badge variant for menu items
 */
export function QuestionBadgeInline({ className }: QuestionBadgeProps) {
  const count = useQuestionBadge()

  if (count === 0) return null

  return (
    <span
      className={cn(
        'inline-flex items-center justify-center',
        'min-w-4 h-4 px-1 text-[10px] font-medium',
        'bg-yellow-500/20 text-yellow-500 rounded-full',
        className
      )}
    >
      {count > 99 ? '99+' : count}
    </span>
  )
}
