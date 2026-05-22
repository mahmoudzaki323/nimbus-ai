/**
 * Onboarding Component Types
 * Shared types for onboarding flow components
 */

import type { ReactNode } from 'react'

/**
 * Step component props
 * All step components receive these navigation callbacks
 */
export interface StepProps {
  onNext: () => void
  onBack: () => void
  onComplete: () => void
  onSkip?: () => void
}

/**
 * Permission card props
 */
export interface PermissionCardProps {
  icon: ReactNode
  title: string
  description: string
  status: 'granted' | 'needed' | 'optional' | 'denied'
  onRequest: () => void
  isLoading?: boolean
}

/**
 * Blocked app entry for privacy step
 */
export interface BlockedAppEntry {
  bundleId: string
  name: string
  icon?: string
}

/**
 * Illustration types for onboarding
 */
export type IllustrationType = 'welcome' | 'permissions' | 'account' | 'privacy' | 'data-disclosure' | 'success'

/**
 * Illustration props
 */
export interface OnboardingIllustrationProps {
  type: IllustrationType
  className?: string
}

/**
 * Progress dots props
 */
export interface ProgressDotsProps {
  current: number
  total: number
  className?: string
}
