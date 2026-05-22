import { Check, X } from 'lucide-react'
import { cn } from '@/renderer/lib/utils'

export const PASSWORD_REQUIREMENTS = [
  { id: 'length', label: 'At least 8 characters', test: (p: string) => p.length >= 8 },
  { id: 'uppercase', label: 'One uppercase letter', test: (p: string) => /[A-Z]/.test(p) },
  { id: 'lowercase', label: 'One lowercase letter', test: (p: string) => /[a-z]/.test(p) },
  { id: 'number', label: 'One number', test: (p: string) => /\d/.test(p) }
]

export function meetsPasswordRequirements(password: string): boolean {
  return PASSWORD_REQUIREMENTS.every((req) => req.test(password))
}

interface PasswordRequirementsChecklistProps {
  password: string
  confirmPassword?: string
  show: boolean
  className?: string
}

/**
 * Shared password policy UI used across auth/account flows.
 * Renders live requirement status and optional password-match status.
 */
export function PasswordRequirementsChecklist({
  password,
  confirmPassword,
  show,
  className
}: PasswordRequirementsChecklistProps) {
  if (!show) {
    return null
  }

  const hasConfirm = typeof confirmPassword === 'string'
  const passwordsMatch = hasConfirm && confirmPassword.length > 0 && password === confirmPassword

  return (
    <div className={cn('space-y-1 rounded-lg bg-muted/50 p-3', className)}>
      {PASSWORD_REQUIREMENTS.map((req) => {
        const met = req.test(password)
        return (
          <div
            key={req.id}
            className={cn(
              'flex items-center gap-2 text-xs',
              met ? 'text-green-500' : 'text-muted-foreground'
            )}
          >
            {met ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
            {req.label}
          </div>
        )
      })}

      {hasConfirm && (
        <div
          className={cn(
            'flex items-center gap-2 text-xs',
            passwordsMatch ? 'text-green-500' : 'text-destructive'
          )}
        >
          {passwordsMatch ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
          {passwordsMatch ? 'Passwords match' : 'Passwords do not match'}
        </div>
      )}
    </div>
  )
}
