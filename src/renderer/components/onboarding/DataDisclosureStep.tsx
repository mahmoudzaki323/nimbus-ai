/**
 * Data Disclosure Step Component
 * Step 5 of the onboarding flow
 *
 * Informs users that screen captures are sent to AI for analysis
 * and synced to the cloud. Users must acknowledge before proceeding.
 */

import { useState } from 'react'
import { Monitor, Cloud, Brain } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { Checkbox } from '@/renderer/components/ui/checkbox'
import { useOnboardingStore } from '@/renderer/stores/onboarding-store'
import type { StepProps } from './types'

export function DataDisclosureStep({ onNext, onBack }: StepProps) {
  const [acknowledged, setAcknowledged] = useState(false)
  const setDataDisclosureAcknowledged = useOnboardingStore(
    (state) => state.setDataDisclosureAcknowledged
  )

  const handleContinue = () => {
    setDataDisclosureAcknowledged(true)
    onNext()
  }

  return (
    <div className="py-6">
      {/* Heading */}
      <div className="mb-4">
        <h2 className="text-xl font-semibold">How Nimbus uses your data</h2>
        <p className="text-muted-foreground text-sm">
          Before you start recording, here's what happens with your screen
          captures.
        </p>
      </div>

      {/* Data flow explanation */}
      <div className="space-y-3">
        <div className="flex items-center gap-3 p-3 rounded-lg bg-muted/30">
          <Monitor className="h-5 w-5 text-blue-400 shrink-0" />
          <div>
            <p className="text-sm font-medium">Screen captures</p>
            <p className="text-xs text-muted-foreground">
              Nimbus captures screenshots while recording. All data is
              encrypted and stored locally first.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 p-3 rounded-lg bg-muted/30">
          <Brain className="h-5 w-5 text-purple-400 shrink-0" />
          <div>
            <p className="text-sm font-medium">AI analysis</p>
            <p className="text-xs text-muted-foreground">
              Captures are securely analyzed by AI to understand your
              workflows. Your data is never used for model training.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 p-3 rounded-lg bg-muted/30">
          <Cloud className="h-5 w-5 text-cyan-400 shrink-0" />
          <div>
            <p className="text-sm font-medium">Cloud sync</p>
            <p className="text-xs text-muted-foreground">
              Encrypted data syncs to the cloud so that your AI agent can
              query through MCP.
            </p>
          </div>
        </div>
      </div>

      {/* Privacy reminder */}
      <div className="mt-4 p-3 rounded-lg border border-amber-500/20 bg-amber-500/5">
        <p className="text-xs text-muted-foreground">
          <span className="font-medium text-amber-400">Good to know:</span>{' '}
          Sensitive apps and sites are blocked before anything leaves your
          device. You can customize what's blocked in Settings anytime.
        </p>
      </div>

      {/* Acknowledgment checkbox */}
      <div className="mt-6 flex items-start gap-3">
        <Checkbox
          id="data-disclosure"
          checked={acknowledged}
          onCheckedChange={(checked) => setAcknowledged(checked === true)}
          className="mt-0.5"
        />
        <label
          htmlFor="data-disclosure"
          className="text-sm text-muted-foreground cursor-pointer leading-relaxed"
        >
          I understand how Nimbus handles my screen captures
        </label>
      </div>

      {/* Navigation buttons */}
      <div className="flex justify-between mt-8">
        <Button variant="ghost" onClick={onBack}>
          Back
        </Button>
        <Button onClick={handleContinue} disabled={!acknowledged}>
          Continue
        </Button>
      </div>
    </div>
  )
}
