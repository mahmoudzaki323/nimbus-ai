/**
 * Progress Dots Component
 * Displays step indicator dots for the onboarding flow
 *
 * Per task22-order5.md:
 * - Step dots at bottom
 * - Current step highlighted
 * - Animated progress dot transitions
 */

import { motion } from 'framer-motion'
import { cn } from '@/renderer/lib/utils'
import { transitions } from '@/renderer/lib/animations'
import type { ProgressDotsProps } from './types'

export function ProgressDots({ current, total, className }: ProgressDotsProps) {
  return (
    <div
      className={cn('flex justify-center gap-2', className)}
      role="progressbar"
      aria-valuenow={current + 1}
      aria-valuemin={1}
      aria-valuemax={total}
      aria-label={`Step ${current + 1} of ${total}`}
    >
      {Array.from({ length: total }).map((_, index) => (
        <motion.div
          key={index}
          className={cn(
            'h-2 w-2 rounded-full transition-colors',
            index === current ? 'bg-primary' : 'bg-muted'
          )}
          animate={{
            scale: index === current ? 1.2 : 1,
          }}
          transition={transitions.snappy}
          aria-hidden="true"
        />
      ))}
    </div>
  )
}
