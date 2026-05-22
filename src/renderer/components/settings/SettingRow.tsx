/**
 * SettingRow Component
 * Reusable row for settings with label, description, and control
 *
 * Per task15-order3.md specification
 */

import { Label } from '@/renderer/components/ui/label'

interface SettingRowProps {
  label: string
  description?: string
  htmlFor?: string
  children: React.ReactNode
}

export function SettingRow({ label, description, htmlFor, children }: SettingRowProps) {
  return (
    <div className="flex items-center justify-between py-4">
      <div className="space-y-0.5 pr-4">
        <Label htmlFor={htmlFor} className="text-sm font-medium leading-none">
          {label}
        </Label>
        {description && (
          <p className="text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      <div className="flex-shrink-0">{children}</div>
    </div>
  )
}
