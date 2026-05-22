/**
 * Onboarding Components
 * Multi-step onboarding flow for new users
 *
 * Per task22-order5.md
 */

// Main dialog
export { OnboardingDialog } from './OnboardingDialog'

// Step components
export { WelcomeStep } from './WelcomeStep'
export { PermissionsStep } from './PermissionsStep'
export { AccountStep } from './AccountStep'
export { PrivacyStep } from './PrivacyStep'
export { PrivacyQuestionsStep } from './PrivacyQuestionsStep'
export { DataDisclosureStep } from './DataDisclosureStep'
export { ReadyStep } from './ReadyStep'

// Shared components
export { ProgressDots } from './ProgressDots'
export { PermissionCard } from './PermissionCard'
export { OnboardingIllustration } from './OnboardingIllustration'

// Types
export type {
  StepProps,
  PermissionCardProps,
  BlockedAppEntry,
  IllustrationType,
  OnboardingIllustrationProps,
  ProgressDotsProps,
} from './types'
