/**
 * Ready Step Component
 * Step 4 (final) of the onboarding flow
 *
 * Per task22-order5.md:
 * - Success illustration
 * - "Start Recording" button
 * - Quick tips for getting started
 */

import { ArrowRight } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { OnboardingIllustration } from './OnboardingIllustration'
import type { StepProps } from './types'

export function ReadyStep({ onComplete }: StepProps) {
  return (
    <div className="flex flex-col items-center py-6 text-center">
      {/* Success illustration */}
      <OnboardingIllustration type="success" className="mb-6" />

      {/* Heading */}
      <h2 className="text-2xl font-semibold mb-2">You&apos;re all set!</h2>

      {/* Description */}
      <p className="text-muted-foreground mb-8 max-w-sm">
        You can start recording whenever you&apos;re ready.
        Nimbus will run quietly in the background, learning your workflows.
      </p>

      {/* Open Dashboard button */}
      <Button onClick={onComplete} size="lg" className="w-full max-w-sm">
        Open Dashboard
        <ArrowRight className="ml-2 h-4 w-4" />
      </Button>
    </div>
  )
}
