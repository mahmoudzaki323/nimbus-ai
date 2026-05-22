import { describe, it, expect, beforeEach } from 'vitest'
import { useOnboardingStore } from './onboarding-store'

describe('Onboarding Store', () => {
  beforeEach(() => {
    useOnboardingStore.getState().resetOnboarding()
    vi.clearAllMocks()
  })

  describe('initial state', () => {
    it('has not completed', () => {
      expect(useOnboardingStore.getState().hasCompleted).toBe(false)
    })

    it('starts at step 0', () => {
      expect(useOnboardingStore.getState().currentStep).toBe(0)
    })

    it('has unknown permissions', () => {
      expect(useOnboardingStore.getState().screenRecordingPermission).toBe('unknown')
      expect(useOnboardingStore.getState().accessibilityPermission).toBe('unknown')
    })

    it('has no account created', () => {
      expect(useOnboardingStore.getState().accountCreated).toBe(false)
      expect(useOnboardingStore.getState().emailVerified).toBe(false)
      expect(useOnboardingStore.getState().skippedAccount).toBe(false)
    })

    it('has default privacy settings', () => {
      expect(useOnboardingStore.getState().privacyConfigured).toBe(false)
      expect(useOnboardingStore.getState().questionModePreference).toBe('curious')
    })

    it('has not acknowledged data disclosure', () => {
      expect(useOnboardingStore.getState().dataDisclosureAcknowledged).toBe(false)
    })

    it('has not started recording', () => {
      expect(useOnboardingStore.getState().recordingStarted).toBe(false)
    })
  })

  describe('navigation', () => {
    it('sets step directly', () => {
      useOnboardingStore.getState().setStep(3)
      expect(useOnboardingStore.getState().currentStep).toBe(3)
    })

    it('goes to next step', () => {
      useOnboardingStore.getState().nextStep()
      expect(useOnboardingStore.getState().currentStep).toBe(1)

      useOnboardingStore.getState().nextStep()
      expect(useOnboardingStore.getState().currentStep).toBe(2)
    })

    it('does not go past step 6', () => {
      useOnboardingStore.setState({ currentStep: 6 })
      useOnboardingStore.getState().nextStep()
      expect(useOnboardingStore.getState().currentStep).toBe(6)
    })

    it('goes to previous step', () => {
      useOnboardingStore.setState({ currentStep: 3 })
      useOnboardingStore.getState().prevStep()
      expect(useOnboardingStore.getState().currentStep).toBe(2)
    })

    it('does not go below step 0', () => {
      useOnboardingStore.setState({ currentStep: 0 })
      useOnboardingStore.getState().prevStep()
      expect(useOnboardingStore.getState().currentStep).toBe(0)
    })

    it('progresses through all steps', () => {
      for (let i = 0; i < 6; i++) {
        useOnboardingStore.getState().nextStep()
      }
      expect(useOnboardingStore.getState().currentStep).toBe(6)
    })
  })

  describe('permissions', () => {
    it('sets screen recording permission', () => {
      useOnboardingStore.getState().setScreenRecordingPermission('granted')
      expect(useOnboardingStore.getState().screenRecordingPermission).toBe('granted')
    })

    it('sets accessibility permission', () => {
      useOnboardingStore.getState().setAccessibilityPermission('denied')
      expect(useOnboardingStore.getState().accessibilityPermission).toBe('denied')
    })

    it('cycles through permission states', () => {
      useOnboardingStore.getState().setScreenRecordingPermission('prompt')
      expect(useOnboardingStore.getState().screenRecordingPermission).toBe('prompt')

      useOnboardingStore.getState().setScreenRecordingPermission('granted')
      expect(useOnboardingStore.getState().screenRecordingPermission).toBe('granted')
    })
  })

  describe('account', () => {
    it('sets account created', () => {
      useOnboardingStore.getState().setAccountCreated(true)
      expect(useOnboardingStore.getState().accountCreated).toBe(true)
    })

    it('sets email verified', () => {
      useOnboardingStore.getState().setEmailVerified(true)
      expect(useOnboardingStore.getState().emailVerified).toBe(true)
    })

    it('sets skipped account', () => {
      useOnboardingStore.getState().setSkippedAccount(true)
      expect(useOnboardingStore.getState().skippedAccount).toBe(true)
    })
  })

  describe('privacy', () => {
    it('sets privacy configured', () => {
      useOnboardingStore.getState().setPrivacyConfigured(true)
      expect(useOnboardingStore.getState().privacyConfigured).toBe(true)
    })

    it('sets question mode preference', () => {
      useOnboardingStore.getState().setQuestionModePreference('interactive')
      expect(useOnboardingStore.getState().questionModePreference).toBe('interactive')
    })
  })

  describe('data disclosure', () => {
    it('sets data disclosure acknowledged', () => {
      useOnboardingStore.getState().setDataDisclosureAcknowledged(true)
      expect(useOnboardingStore.getState().dataDisclosureAcknowledged).toBe(true)
    })
  })

  describe('recording', () => {
    it('sets recording started', () => {
      useOnboardingStore.getState().setRecordingStarted(true)
      expect(useOnboardingStore.getState().recordingStarted).toBe(true)
    })
  })

  describe('completeOnboarding', () => {
    it('marks onboarding as completed and sets step to 6', () => {
      useOnboardingStore.getState().completeOnboarding()

      expect(useOnboardingStore.getState().hasCompleted).toBe(true)
      expect(useOnboardingStore.getState().currentStep).toBe(6)
    })
  })

  describe('resetOnboarding', () => {
    it('resets all state to defaults', () => {
      // Modify various state
      useOnboardingStore.setState({
        hasCompleted: true,
        currentStep: 5,
        screenRecordingPermission: 'granted',
        accessibilityPermission: 'granted',
        accountCreated: true,
        emailVerified: true,
        privacyConfigured: true,
        questionModePreference: 'interactive',
        dataDisclosureAcknowledged: true,
        recordingStarted: true,
      })

      useOnboardingStore.getState().resetOnboarding()

      const state = useOnboardingStore.getState()
      expect(state.hasCompleted).toBe(false)
      expect(state.currentStep).toBe(0)
      expect(state.screenRecordingPermission).toBe('unknown')
      expect(state.accessibilityPermission).toBe('unknown')
      expect(state.accountCreated).toBe(false)
      expect(state.emailVerified).toBe(false)
      expect(state.skippedAccount).toBe(false)
      expect(state.privacyConfigured).toBe(false)
      expect(state.questionModePreference).toBe('curious')
      expect(state.dataDisclosureAcknowledged).toBe(false)
      expect(state.recordingStarted).toBe(false)
    })
  })
})
