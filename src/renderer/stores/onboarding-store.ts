/**
 * Onboarding Store
 * Zustand store for managing onboarding state and persistence
 *
 * Per task22-order5.md requirements:
 * - Track completion status
 * - Resume if interrupted
 * - Don't show again after complete
 */

import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { useShallow } from 'zustand/react/shallow'
import type { QuestionMode } from './settings-store'

// Onboarding step enum
export type OnboardingStep = 0 | 1 | 2 | 3 | 4 | 5 | 6

// Permission status
export type PermissionStatus = 'unknown' | 'granted' | 'denied' | 'prompt'

// Onboarding state interface
export interface OnboardingState {
  // Completion status
  hasCompleted: boolean
  currentStep: OnboardingStep

  // Permission states (from step 1)
  screenRecordingPermission: PermissionStatus
  accessibilityPermission: PermissionStatus

  // Account states (from step 2)
  accountCreated: boolean
  emailVerified: boolean
  skippedAccount: boolean

  // Privacy preferences (from step 3)
  privacyConfigured: boolean
  questionModePreference: QuestionMode

  // Data disclosure (from step 5)
  dataDisclosureAcknowledged: boolean

  // Ready state
  recordingStarted: boolean
}

// Onboarding actions interface
interface OnboardingActions {
  // Navigation
  setStep: (step: OnboardingStep) => void
  nextStep: () => void
  prevStep: () => void

  // Permissions
  setScreenRecordingPermission: (status: PermissionStatus) => void
  setAccessibilityPermission: (status: PermissionStatus) => void

  // Account
  setAccountCreated: (created: boolean) => void
  setEmailVerified: (verified: boolean) => void
  setSkippedAccount: (skipped: boolean) => void

  // Privacy
  setPrivacyConfigured: (configured: boolean) => void
  setQuestionModePreference: (mode: QuestionMode) => void

  // Data disclosure
  setDataDisclosureAcknowledged: (acknowledged: boolean) => void

  // Completion
  completeOnboarding: () => void
  resetOnboarding: () => void
  reopenPermissions: () => void

  // Recording
  setRecordingStarted: (started: boolean) => void
}

type OnboardingStore = OnboardingState & OnboardingActions

// Initial state
const DEFAULT_STATE: OnboardingState = {
  hasCompleted: false,
  currentStep: 0,
  screenRecordingPermission: 'unknown',
  accessibilityPermission: 'unknown',
  accountCreated: false,
  emailVerified: false,
  skippedAccount: false,
  privacyConfigured: false,
  questionModePreference: 'curious',
  dataDisclosureAcknowledged: false,
  recordingStarted: false,
}

// Create the onboarding store with persistence
export const useOnboardingStore = create<OnboardingStore>()(
  persist(
    (set) => ({
      // Initial state
      ...DEFAULT_STATE,

      // Navigation
      setStep: (step) => set({ currentStep: step }),

      nextStep: () =>
        set((state) => ({
          currentStep: Math.min(state.currentStep + 1, 6) as OnboardingStep,
        })),

      prevStep: () =>
        set((state) => ({
          currentStep: Math.max(state.currentStep - 1, 0) as OnboardingStep,
        })),

      // Permissions
      setScreenRecordingPermission: (status) =>
        set({ screenRecordingPermission: status }),

      setAccessibilityPermission: (status) =>
        set({ accessibilityPermission: status }),

      // Account
      setAccountCreated: (created) => set({ accountCreated: created }),
      setEmailVerified: (verified) => set({ emailVerified: verified }),
      setSkippedAccount: (skipped) => set({ skippedAccount: skipped }),

      // Privacy
      setPrivacyConfigured: (configured) =>
        set({ privacyConfigured: configured }),

      setQuestionModePreference: (mode) =>
        set({ questionModePreference: mode }),

      // Data disclosure
      setDataDisclosureAcknowledged: (acknowledged) =>
        set({ dataDisclosureAcknowledged: acknowledged }),

      // Completion
      completeOnboarding: () =>
        set({
          hasCompleted: true,
          currentStep: 6 as OnboardingStep,
        }),

      resetOnboarding: () => set(DEFAULT_STATE),

      reopenPermissions: () =>
        set({
          hasCompleted: false,
          currentStep: 1 as OnboardingStep,
          screenRecordingPermission: 'unknown',
          accessibilityPermission: 'unknown',
        }),

      // Recording
      setRecordingStarted: (started) => set({ recordingStarted: started }),
    }),
    {
      name: 'nimbus-onboarding',
      storage: createJSONStorage(() => localStorage),
    }
  )
)

// Selector hooks (using useShallow to prevent infinite loops)
export const useOnboardingStatus = () =>
  useOnboardingStore(
    useShallow((state) => ({
      hasCompleted: state.hasCompleted,
      currentStep: state.currentStep,
    }))
  )

export const useOnboardingPermissions = () =>
  useOnboardingStore(
    useShallow((state) => ({
      screenRecordingPermission: state.screenRecordingPermission,
      accessibilityPermission: state.accessibilityPermission,
      setScreenRecordingPermission: state.setScreenRecordingPermission,
      setAccessibilityPermission: state.setAccessibilityPermission,
    }))
  )
