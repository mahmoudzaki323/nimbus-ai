/**
 * Onboarding Dialog Component
 * Main container for the multi-step onboarding flow
 *
 * Per task22-order5.md:
 * - Detect first-time user
 * - Show onboarding on app start
 * - Block main app until complete
 * - Progress indicator with step dots
 * - Smooth step transitions
 * - Skip option for essential steps only
 */

import { useCallback, useEffect } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { cn } from '@/renderer/lib/utils'
import { variants, transitions } from '@/renderer/lib/animations'
import { useOnboardingStore, type OnboardingStep } from '@/renderer/stores/onboarding-store'
import { useAuthStore } from '@/renderer/stores/auth-store'
import { useShallow } from 'zustand/react/shallow'
import { WelcomeStep } from './WelcomeStep'
import { PermissionsStep } from './PermissionsStep'
import { AccountStep } from './AccountStep'
import { PrivacyStep } from './PrivacyStep'
import { PrivacyQuestionsStep } from './PrivacyQuestionsStep'
import { DataDisclosureStep } from './DataDisclosureStep'
import { ReadyStep } from './ReadyStep'
import { ProgressDots } from './ProgressDots'
import type { StepProps } from './types'

// Total number of steps
const TOTAL_STEPS = 7

// Step components array
const STEP_COMPONENTS: React.ComponentType<StepProps>[] = [
  WelcomeStep,
  PermissionsStep,
  AccountStep,
  PrivacyStep,
  PrivacyQuestionsStep,
  DataDisclosureStep,
  ReadyStep,
]

// Step titles for accessibility
const STEP_TITLES = [
  'Welcome to Nimbus',
  'Permissions',
  'Create Account',
  'Blocked Apps',
  'Questions & Capture',
  'Data Processing',
  'Ready to Start',
]

export function OnboardingDialog() {
  const {
    hasCompleted,
    currentStep,
    setStep,
    nextStep,
    prevStep,
    completeOnboarding,
    setAccountCreated,
    setEmailVerified,
  } = useOnboardingStore(
    useShallow((state) => ({
      hasCompleted: state.hasCompleted,
      currentStep: state.currentStep,
      setStep: state.setStep,
      nextStep: state.nextStep,
      prevStep: state.prevStep,
      completeOnboarding: state.completeOnboarding,
      setAccountCreated: state.setAccountCreated,
      setEmailVerified: state.setEmailVerified,
    }))
  )

  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)

  // Navigation handlers - must be defined before any early returns
  const handleNext = useCallback(() => {
    nextStep()
  }, [nextStep])

  const handleBack = useCallback(() => {
    // If going back from step 3 (privacy) while authenticated, skip account step
    // (the useEffect on step 2 would immediately bounce us forward again)
    if (currentStep === 3 && isAuthenticated) {
      setStep(1 as OnboardingStep)
    } else {
      prevStep()
    }
  }, [currentStep, isAuthenticated, prevStep, setStep])

  const handleComplete = useCallback(() => {
    // Just mark onboarding as complete - don't start recording
    // User will manually start recording from the dashboard
    completeOnboarding()
  }, [completeOnboarding])

  const handleSkip = useCallback(() => {
    // Skip account step (step 2) and go to privacy step (step 3)
    if (currentStep === 2) {
      setStep(3 as OnboardingStep)
    }
  }, [currentStep, setStep])

  useEffect(() => {
    if (currentStep !== 2 || !isAuthenticated) return
    setAccountCreated(true)
    setEmailVerified(true)
    setStep(3 as OnboardingStep)
  }, [
    currentStep,
    isAuthenticated,
    setAccountCreated,
    setEmailVerified,
    setStep,
  ])

  // If onboarding is complete, don't render anything
  if (hasCompleted) {
    return null
  }

  // Get the current step component
  const CurrentStepComponent = STEP_COMPONENTS[currentStep]

  return (
    <DialogPrimitive.Root open={true}>
      <DialogPrimitive.Portal>
        {/* Overlay */}
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/80 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />

        {/* Content - custom version without close button */}
        <DialogPrimitive.Content
          className={cn(
            'fixed left-[50%] top-[50%] z-50 flex w-[90vw] max-w-lg translate-x-[-50%] translate-y-[-50%] flex-col',
            'max-h-[90vh] gap-4 border bg-background p-6 shadow-lg duration-200',
            'data-[state=open]:animate-in data-[state=closed]:animate-out',
            'data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
            'data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95',
            'data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%]',
            'data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%]',
            'sm:rounded-lg max-h-[80vh] overflow-y-auto'
          )}
          // Prevent closing the dialog
          onEscapeKeyDown={(e) => e.preventDefault()}
          onPointerDownOutside={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
        >
          {/* Accessible title (hidden visually) */}
          <DialogPrimitive.Title className="sr-only">
            {STEP_TITLES[currentStep]}
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">
            Onboarding step {currentStep + 1} of {TOTAL_STEPS}
          </DialogPrimitive.Description>

          {/* Step content with animation */}
          <div className="flex-1 overflow-y-auto pr-1">
            <AnimatePresence mode="wait">
              <motion.div
                key={currentStep}
                variants={variants.slideUp}
                initial="initial"
                animate="animate"
                exit="exit"
                transition={transitions.gentle}
              >
                <CurrentStepComponent
                  onNext={handleNext}
                  onBack={handleBack}
                  onComplete={handleComplete}
                  onSkip={handleSkip}
                />
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Progress dots */}
          <ProgressDots
            current={currentStep}
            total={TOTAL_STEPS}
            className="mt-4 shrink-0"
          />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
