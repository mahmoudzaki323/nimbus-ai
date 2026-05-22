/**
 * Reset Password Form Component
 * Handles both:
 * 1) "check your email" state after forgot-password request
 * 2) in-app password update after recovery deep link
 */

import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Mail, Loader2, Lock, Eye, EyeOff } from 'lucide-react'
import { useAuthStore } from '@/renderer/stores/auth-store'
import { Button } from '@/renderer/components/ui/button'
import { Input } from '@/renderer/components/ui/input'
import { AuthLayout } from './AuthLayout'
import { toast } from 'sonner'
import {
  PasswordRequirementsChecklist,
  meetsPasswordRequirements
} from '@/renderer/components/shared/PasswordRequirementsChecklist'

export function ResetPasswordForm() {
  const navigate = useNavigate()
  const {
    resetPasswordEmail,
    isPasswordRecovery,
    completePasswordRecovery,
    setPasswordRecoveryMode,
    signOut,
    isLoading,
    error,
    clearError
  } = useAuthStore()
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showRequirements, setShowRequirements] = useState(false)
  const [formError, setFormError] = useState('')
  const allRequirementsMet = meetsPasswordRequirements(newPassword)
  const passwordsMatch = newPassword === confirmPassword

  // Redirect to forgot-password only when this is not a recovery session.
  useEffect(() => {
    if (!isPasswordRecovery && !resetPasswordEmail) {
      navigate('/auth/forgot-password')
    }
  }, [isPasswordRecovery, resetPasswordEmail, navigate])

  const handleRecoverySubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError('')
    clearError()

    if (!newPassword || !confirmPassword) {
      setFormError('Please fill in all fields')
      return
    }
    if (!allRequirementsMet) {
      setFormError(
        'Password must be at least 8 characters and include uppercase, lowercase, and a number'
      )
      return
    }
    if (newPassword !== confirmPassword) {
      setFormError('Passwords do not match')
      return
    }

    try {
      await completePasswordRecovery(newPassword)
      setPasswordRecoveryMode(false)
      toast.success('Password updated. Please sign in with your new password.')
      navigate('/auth/login')
    } catch {
      // Error is handled by store.
    }
  }

  if (isPasswordRecovery) {
    return (
      <AuthLayout
        title="Set a new password"
        subtitle="Choose a new password to complete account recovery"
      >
        <form onSubmit={handleRecoverySubmit} className="space-y-4">
          {(error || formError) && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive"
            >
              {formError || error}
            </motion.div>
          )}

          <div className="space-y-2">
            <label htmlFor="newPassword" className="text-sm font-medium">
              New password
            </label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="newPassword"
                type={showPassword ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                onFocus={() => setShowRequirements(true)}
                className="pl-10 pr-10"
                autoComplete="new-password"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <label htmlFor="confirmPassword" className="text-sm font-medium">
              Confirm new password
            </label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="confirmPassword"
                type={showPassword ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className={`pl-10 ${
                  confirmPassword.length > 0 && !passwordsMatch ? 'border-destructive' : ''
                }`}
                autoComplete="new-password"
                required
              />
            </div>
          </div>

          {(showRequirements || confirmPassword.length > 0) && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
            >
              <PasswordRequirementsChecklist
                password={newPassword}
                confirmPassword={confirmPassword}
                show
              />
            </motion.div>
          )}

          <Button
            type="submit"
            className="w-full"
            disabled={isLoading || !newPassword || !confirmPassword || !allRequirementsMet || !passwordsMatch}
          >
            {isLoading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Updating password...
              </>
            ) : (
              'Update password'
            )}
          </Button>

          <Button
            type="button"
            variant="ghost"
            className="w-full"
            onClick={async () => {
              await signOut().catch(() => {})
              setPasswordRecoveryMode(false)
              navigate('/auth/login')
            }}
            disabled={isLoading}
          >
            Cancel
          </Button>
        </form>
      </AuthLayout>
    )
  }

  if (!resetPasswordEmail) {
    return null
  }

  return (
    <AuthLayout
      title="Check your email"
      subtitle={`We sent a password reset email to ${resetPasswordEmail}`}
    >
      <div className="space-y-4">
        {/* Error message */}
        {error && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive"
          >
            {error}
          </motion.div>
        )}

        <div className="flex justify-center">
          <div className="rounded-full bg-primary/10 p-4">
            <Mail className="h-8 w-8 text-primary" />
          </div>
        </div>

        <div className="rounded-lg border border-border/60 bg-muted/30 p-4 text-sm text-muted-foreground">
          <p>
            Open the reset email and follow the link to set a new password. After
            you finish, return here and sign in with your new password.
          </p>
        </div>

        <Button
          className="w-full"
          onClick={() => {
            clearError()
            navigate('/auth/login')
          }}
          disabled={isLoading}
        >
          {isLoading ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading...
            </>
          ) : (
            'Back to sign in'
          )}
        </Button>
      </div>
    </AuthLayout>
  )
}
