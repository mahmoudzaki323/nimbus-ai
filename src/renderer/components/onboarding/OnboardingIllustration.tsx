/**
 * Onboarding Illustration Component
 * Displays animated illustrations for each onboarding step
 *
 * Per task22-order5.md:
 * - Friendly illustration for each step
 * - Illustration animations
 */

import { motion } from 'framer-motion'
import {
  Monitor,
  Shield,
  Sparkles,
  CheckCircle2,
  User,
  CloudUpload,
} from 'lucide-react'
import { cn } from '@/renderer/lib/utils'
import { transitions, variants } from '@/renderer/lib/animations'
import { NimbusLogoMark } from '@/renderer/components/brand/NimbusLogo'
import type { OnboardingIllustrationProps, IllustrationType } from './types'

// Icon mapping for each illustration type (except welcome which uses custom logo)
const illustrationIcons: Record<Exclude<IllustrationType, 'welcome'>, React.ElementType> = {
  permissions: Monitor,
  account: User,
  privacy: Shield,
  'data-disclosure': CloudUpload,
  success: CheckCircle2,
}

// Background colors for each type (subtle gradient effect)
const illustrationColors: Record<IllustrationType, string> = {
  welcome: 'from-primary/20 to-primary/5',
  permissions: 'from-blue-500/20 to-blue-500/5',
  account: 'from-emerald-500/20 to-emerald-500/5',
  privacy: 'from-amber-500/20 to-amber-500/5',
  'data-disclosure': 'from-violet-500/20 to-violet-500/5',
  success: 'from-green-500/20 to-green-500/5',
}

// Icon colors for each type
const iconColors: Record<IllustrationType, string> = {
  welcome: 'text-primary',
  permissions: 'text-blue-400',
  account: 'text-emerald-400',
  privacy: 'text-amber-400',
  'data-disclosure': 'text-violet-400',
  success: 'text-green-400',
}

export function OnboardingIllustration({
  type,
  className,
}: OnboardingIllustrationProps) {
  // Get icon for non-welcome types
  const Icon = type !== 'welcome' ? illustrationIcons[type] : null

  return (
    <motion.div
      className={cn('relative flex items-center justify-center', className)}
      initial="initial"
      animate="animate"
      variants={variants.scaleIn}
      transition={transitions.gentle}
    >
      {/* Background glow */}
      <div
        className={cn(
          'absolute h-32 w-32 rounded-full bg-gradient-radial opacity-50 blur-2xl',
          illustrationColors[type]
        )}
      />

      {/* Outer ring */}
      <motion.div
        className={cn(
          'relative flex h-28 w-28 items-center justify-center rounded-full',
          'bg-gradient-to-br',
          illustrationColors[type]
        )}
        animate={{
          scale: [1, 1.02, 1],
        }}
        transition={{
          duration: 3,
          repeat: Infinity,
          ease: 'easeInOut',
        }}
      >
        {/* Inner circle */}
        <div
          className={cn(
            'flex h-20 w-20 items-center justify-center rounded-full',
            'bg-background/80 backdrop-blur-sm',
            'border border-border/50'
          )}
        >
          {/* Icon */}
          <motion.div
            animate={{
              y: [0, -2, 0],
            }}
            transition={{
              duration: 2,
              repeat: Infinity,
              ease: 'easeInOut',
            }}
          >
            {type === 'welcome' ? (
              <NimbusLogoMark size={44} className={iconColors[type]} />
            ) : (
              Icon && <Icon className={cn('h-10 w-10', iconColors[type])} strokeWidth={1.5} />
            )}
          </motion.div>
        </div>
      </motion.div>

      {/* Sparkle decorations for success */}
      {type === 'success' && (
        <>
          <motion.div
            className="absolute -right-2 -top-2"
            animate={{
              scale: [0, 1, 0],
              opacity: [0, 1, 0],
            }}
            transition={{
              duration: 2,
              repeat: Infinity,
              delay: 0.5,
            }}
          >
            <Sparkles className="h-4 w-4 text-green-400" />
          </motion.div>
          <motion.div
            className="absolute -bottom-1 -left-3"
            animate={{
              scale: [0, 1, 0],
              opacity: [0, 1, 0],
            }}
            transition={{
              duration: 2,
              repeat: Infinity,
              delay: 1,
            }}
          >
            <Sparkles className="h-3 w-3 text-green-400" />
          </motion.div>
          <motion.div
            className="absolute -right-4 bottom-2"
            animate={{
              scale: [0, 1, 0],
              opacity: [0, 1, 0],
            }}
            transition={{
              duration: 2,
              repeat: Infinity,
              delay: 1.5,
            }}
          >
            <Sparkles className="h-3 w-3 text-green-400" />
          </motion.div>
        </>
      )}
    </motion.div>
  )
}
