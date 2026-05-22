/**
 * Privacy Questions Step Component
 * Step 4 of the onboarding flow
 *
 * Per task22-order5.md:
 * - Question mode preference
 * - Explain what gets captured
 */

import * as SelectPrimitive from '@radix-ui/react-select'
import { Check } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { Label } from '@/renderer/components/ui/label'
import {
  Select,
  SelectContent,
  SelectTrigger,
  SelectValue,
} from '@/renderer/components/ui/select'
import { cn } from '@/renderer/lib/utils'
import { useSettingsStore, type QuestionMode } from '@/renderer/stores/settings-store'
import { useOnboardingStore } from '@/renderer/stores/onboarding-store'
import type { StepProps } from './types'

export function PrivacyQuestionsStep({ onNext, onBack }: StepProps) {
  const { questionMode, setQuestionMode } = useSettingsStore()
  const { setPrivacyConfigured, setQuestionModePreference } =
    useOnboardingStore()

  const handleModeChange = (value: QuestionMode) => {
    setQuestionMode(value)
    setQuestionModePreference(value)
  }

  const handleContinue = () => {
    setPrivacyConfigured(true)
    onNext()
  }

  return (
    <div className="py-6">
      {/* Heading */}
      <div className="mb-4">
        <h2 className="text-xl font-semibold">Questions & capture</h2>
      </div>

      {/* Question mode */}
      <div className="space-y-4">
        <Label className="text-sm font-medium">
          How should Nimbus learn about your workflows?
        </Label>
        <p className="text-xs text-muted-foreground">
          Nimbus can ask questions to understand your workflows, or observe and
          figure things out on its own. You can adjust this anytime.
        </p>
        <Select value={questionMode} onValueChange={handleModeChange}>
          <SelectTrigger className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {[
              {
                value: 'off',
                label: 'Off',
                description: 'Don\'t ask me anything - infer everything',
              },
              {
                value: 'curious',
                label: 'Curious (recommended)',
                description: 'Nimbus can ask when it\'s genuinely confused',
              },
              {
                value: 'interactive',
                label: 'Interactive',
                description:
                  'I\'m okay with Nimbus asking questions to improve accuracy',
              },
            ].map((option) => (
              <SelectPrimitive.Item
                key={option.value}
                value={option.value}
                className={cn(
                  'relative flex w-full cursor-default select-none flex-col items-start rounded-sm py-1.5 pl-2 pr-8 text-sm outline-none focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50'
                )}
              >
                <span className="absolute right-2 top-1.5 flex h-3.5 w-3.5 items-center justify-center">
                  <SelectPrimitive.ItemIndicator>
                    <Check className="h-4 w-4" />
                  </SelectPrimitive.ItemIndicator>
                </span>
                <SelectPrimitive.ItemText>
                  {option.label}
                </SelectPrimitive.ItemText>
                <span className="text-xs text-muted-foreground">
                  {option.description}
                </span>
              </SelectPrimitive.Item>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* What gets captured info */}
      <div className="mt-6 p-4 bg-muted/30 rounded-lg">
        <p className="text-sm font-medium mb-2">What Nimbus captures:</p>
        <ul className="text-sm text-muted-foreground space-y-1">
          <li>• Screenshots of your active window</li>
          <li>• App names and window titles</li>
          <li>• Timestamps of your activities</li>
          <li>• Browser URLs (optional)</li>
        </ul>
      </div>

      {/* Navigation buttons */}
      <div className="flex justify-between mt-8">
        <Button variant="ghost" onClick={onBack}>
          Back
        </Button>
        <Button onClick={handleContinue}>Continue</Button>
      </div>
    </div>
  )
}
