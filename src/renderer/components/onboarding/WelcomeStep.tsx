/**
 * Welcome Step Component
 * Step 0 of the onboarding flow
 *
 * Per task22-order5.md:
 * - Friendly illustration
 * - Value proposition ("Nimbus learns how you work")
 * - "Get Started" button
 */

import { ArrowRight } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { OnboardingIllustration } from './OnboardingIllustration'
import type { StepProps } from './types'

export function WelcomeStep({ onNext }: StepProps) {
  return (
    <div className="flex flex-col items-center py-6 text-center">
      {/* Illustration */}
      <OnboardingIllustration type="welcome" className="mb-6" />

      {/* Heading */}
      <h2 className="text-2xl font-semibold mb-2">Welcome to Nimbus</h2>

      {/* Description */}
      <p className="text-muted-foreground mb-8 max-w-sm">
        Nimbus learns how you work, so that your agent can learn to do it your
        way. Let&apos;s get you set up in just a few steps.
      </p>

      {/* CTA Button */}
      <Button onClick={onNext} size="lg" className="min-w-[160px]">
        Get Started
        <ArrowRight className="ml-2 h-4 w-4" />
      </Button>
    </div>
  )
}
