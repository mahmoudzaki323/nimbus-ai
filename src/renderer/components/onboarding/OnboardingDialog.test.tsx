import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, beforeEach } from 'vitest'
import { useOnboardingStore } from '@/renderer/stores/onboarding-store'
import { OnboardingDialog } from './OnboardingDialog'

// Mock the auth store
vi.mock('@/renderer/stores/auth-store', () => ({
  useAuthStore: vi.fn((selector) => {
    const state = { isAuthenticated: false, isLoading: false, error: null, user: null }
    return typeof selector === 'function' ? selector(state) : state
  }),
  setupAuthStateListener: vi.fn(),
}))

describe('OnboardingDialog', () => {
  beforeEach(() => {
    useOnboardingStore.getState().resetOnboarding()
  })

  it('renders when onboarding is not complete', () => {
    render(<OnboardingDialog />)
    // Welcome step is step 0 - there may be multiple "Welcome to Nimbus" elements
    // (dialog title + visible heading), so use getAllByText
    const elements = screen.getAllByText('Welcome to Nimbus')
    expect(elements.length).toBeGreaterThanOrEqual(1)
  })

  it('does not render when onboarding is complete', () => {
    useOnboardingStore.setState({ hasCompleted: true })
    const { container } = render(<OnboardingDialog />)
    expect(container.innerHTML).toBe('')
  })

  it('shows progress dots', () => {
    render(<OnboardingDialog />)
    // There should be 6 dots for 6 steps
    const dots = document.querySelectorAll('[class*="rounded-full"]')
    // At least some dots rendered
    expect(dots.length).toBeGreaterThan(0)
  })

  it('advances from Welcome to Permissions step', async () => {
    const user = userEvent.setup()
    render(<OnboardingDialog />)

    // On welcome step, click "Get Started"
    const getStarted = screen.getByRole('button', { name: /get started/i })
    await user.click(getStarted)

    // The store's step should advance
    expect(useOnboardingStore.getState().currentStep).toBe(1)
  })

  it('completes onboarding', () => {
    useOnboardingStore.getState().completeOnboarding()
    expect(useOnboardingStore.getState().hasCompleted).toBe(true)
    expect(useOnboardingStore.getState().currentStep).toBe(6)
  })

  it('step navigation works correctly in the store', () => {
    // Start at step 0
    expect(useOnboardingStore.getState().currentStep).toBe(0)

    // Next step
    useOnboardingStore.getState().nextStep()
    expect(useOnboardingStore.getState().currentStep).toBe(1)

    // Next step
    useOnboardingStore.getState().nextStep()
    expect(useOnboardingStore.getState().currentStep).toBe(2)

    // Previous step
    useOnboardingStore.getState().prevStep()
    expect(useOnboardingStore.getState().currentStep).toBe(1)
  })

  it('nextStep does not exceed max step', () => {
    useOnboardingStore.setState({ currentStep: 6 })
    useOnboardingStore.getState().nextStep()
    expect(useOnboardingStore.getState().currentStep).toBe(6)
  })

  it('prevStep does not go below 0', () => {
    useOnboardingStore.setState({ currentStep: 0 })
    useOnboardingStore.getState().prevStep()
    expect(useOnboardingStore.getState().currentStep).toBe(0)
  })

  it('setStep sets specific step', () => {
    useOnboardingStore.getState().setStep(3)
    expect(useOnboardingStore.getState().currentStep).toBe(3)
  })

  it('resetOnboarding resets all state', () => {
    useOnboardingStore.setState({
      hasCompleted: true,
      currentStep: 6,
      accountCreated: true,
      emailVerified: true,
    })

    useOnboardingStore.getState().resetOnboarding()

    expect(useOnboardingStore.getState().hasCompleted).toBe(false)
    expect(useOnboardingStore.getState().currentStep).toBe(0)
    expect(useOnboardingStore.getState().accountCreated).toBe(false)
    expect(useOnboardingStore.getState().emailVerified).toBe(false)
  })
})
