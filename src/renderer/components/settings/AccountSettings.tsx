/**
 * AccountSettings Component
 * Account tab content for settings page
 *
 * Per task15-order3.md specification:
 * - Email display
 * - Subscription management (Free/Pro with Stripe)
 * - Change password link
 * - Sign out button
 * - Delete account (danger zone)
 * Note: MCP API key moved to IntegrationsSettings tab for visibility
 */

import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { LogOut, Mail, Crown, Loader2 } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { Input } from '@/renderer/components/ui/input'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/renderer/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/renderer/components/ui/dialog'
import { Badge } from '@/renderer/components/ui/badge'
import { Separator } from '@/renderer/components/ui/separator'
import { UsageCard } from './UsageCard'
import { DangerZone } from './DangerZone'
import { useAuthStore } from '@/renderer/stores/auth-store'
import { useSubscription } from '@/renderer/stores'
import {
  PasswordRequirementsChecklist,
  meetsPasswordRequirements
} from '@/renderer/components/shared/PasswordRequirementsChecklist'
import { normalizeSubscriptionErrorMessage } from '@/renderer/lib/subscription-errors'
import { toast } from 'sonner'

export function AccountSettings() {
  const navigate = useNavigate()
  const {
    user,
    signOut,
    requestPasswordChangeNonce,
    confirmPasswordChange,
    changeEmail
  } = useAuthStore()
  const [isPasswordDialogOpen, setIsPasswordDialogOpen] = useState(false)
  const [isEmailDialogOpen, setIsEmailDialogOpen] = useState(false)
  const [isSigningOut, setIsSigningOut] = useState(false)
  const [passwordStep, setPasswordStep] = useState<'credentials' | 'nonce' | 'newPassword'>('credentials')
  const [passwordNonce, setPasswordNonce] = useState('')
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  })
  const [emailForm, setEmailForm] = useState({
    newEmail: '',
    currentPassword: '',
  })
  const [passwordError, setPasswordError] = useState('')
  const [emailError, setEmailError] = useState('')
  const [isPasswordSubmitting, setIsPasswordSubmitting] = useState(false)
  const [isEmailSubmitting, setIsEmailSubmitting] = useState(false)
  const [appVersion, setAppVersion] = useState('...')
  const hasEmailPasswordProvider =
    user?.authProviders?.includes('email') || user?.primaryAuthProvider === 'email'
  const newPasswordsMatch = passwordForm.newPassword === passwordForm.confirmPassword
  const passwordRequirementsMet = meetsPasswordRequirements(passwordForm.newPassword)

  const getReadableError = (err: unknown, fallback: string) => {
    const message = (err as { message?: string } | null)?.message
      ?.replace(/^Error invoking remote method '[^']+': Error:\s*/i, '')
      ?.trim()
    if (!message) return fallback
    if (
      message.includes('Incorrect email or password') ||
      message.includes('Current password is incorrect')
    ) {
      return 'Current password is incorrect'
    }
    return message
  }

  // Subscription state from shared Zustand store (debounced internally)
  const { plan, status, currentPeriodEnd, isLoading: isLoadingSub, error: subError, fetchStatus } = useSubscription()
  const [isUpgrading, setIsUpgrading] = useState(false)
  const [isOpeningPortal, setIsOpeningPortal] = useState(false)

  // Fetch on mount + re-fetch on focus (store debounces at 30s)
  useEffect(() => {
    fetchStatus()
    const handleFocus = () => { fetchStatus() }
    window.addEventListener('focus', handleFocus)
    return () => window.removeEventListener('focus', handleFocus)
  }, [fetchStatus])

  // Detect upgrade to Pro (e.g. user returns from Stripe checkout)
  const prevPlanRef = useRef<string | null>(null)
  useEffect(() => {
    if (prevPlanRef.current && prevPlanRef.current !== 'pro' && plan === 'pro') {
      toast.success('Welcome to Nimbus Pro!')
    }
    prevPlanRef.current = plan
  }, [plan])

  // Handle not_authenticated from store
  const authExpiryHandledRef = useRef(false)
  useEffect(() => {
    if (subError === 'not_authenticated' && !authExpiryHandledRef.current) {
      authExpiryHandledRef.current = true
      toast.error('Session expired. Please sign in again.')
      signOut().catch(() => {}).finally(() => navigate('/auth/login'))
    }
  }, [subError, signOut, navigate])

  useEffect(() => {
    window.api.app.getVersion().then(setAppVersion).catch(() => setAppVersion('unknown'))
  }, [])

  const handleSignOut = async () => {
    setIsSigningOut(true)
    try {
      await signOut()
      toast.success('Signed out successfully')
      navigate('/auth/login')
    } catch {
      toast.error('Failed to sign out')
    } finally {
      setIsSigningOut(false)
    }
  }

  const resetPasswordDialogState = () => {
    setPasswordStep('credentials')
    setPasswordNonce('')
    setPasswordForm({
      currentPassword: '',
      newPassword: '',
      confirmPassword: '',
    })
    setPasswordError('')
  }

  const handleRequestPasswordCode = async () => {
    setPasswordError('')

    if (hasEmailPasswordProvider && !passwordForm.currentPassword) {
      setPasswordError('Enter your current password')
      setIsPasswordDialogOpen(true)
      return
    }

    try {
      setIsPasswordSubmitting(true)
      await requestPasswordChangeNonce(passwordForm.currentPassword)
      setPasswordStep('nonce')
      toast.success('Verification code sent to your email')
    } catch (err) {
      const message = getReadableError(err, 'Failed to send verification code')
      setPasswordError(message)
      setIsPasswordDialogOpen(true)
    } finally {
      setIsPasswordSubmitting(false)
    }
  }

  const handleConfirmPasswordChange = async () => {
    setPasswordError('')

    if (!passwordForm.newPassword || !passwordForm.confirmPassword) {
      setPasswordError('Please fill in all fields')
      setIsPasswordDialogOpen(true)
      return
    }

    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setPasswordError('New passwords do not match')
      setIsPasswordDialogOpen(true)
      return
    }

    if (!passwordRequirementsMet) {
      setPasswordError(
        'Password must be at least 8 characters and include uppercase, lowercase, and a number'
      )
      setIsPasswordDialogOpen(true)
      return
    }

    if (!passwordNonce.trim()) {
      setPasswordError('Enter the verification code from your email')
      setIsPasswordDialogOpen(true)
      return
    }

    try {
      setIsPasswordSubmitting(true)
      await confirmPasswordChange(passwordForm.newPassword, passwordNonce.trim())
      toast.success('Password changed successfully')
      setIsPasswordDialogOpen(false)
      resetPasswordDialogState()
    } catch (err) {
      const message = getReadableError(err, 'Failed to change password')
      setPasswordError(message)
      setIsPasswordDialogOpen(true)
    } finally {
      setIsPasswordSubmitting(false)
    }
  }

  const handleContinueFromCode = async () => {
    setPasswordError('')

    if (!passwordNonce.trim()) {
      setPasswordError('Enter the verification code from your email')
      setIsPasswordDialogOpen(true)
      return
    }

    setPasswordStep('newPassword')
  }

  const resetEmailDialogState = () => {
    setEmailForm({ newEmail: '', currentPassword: '' })
    setEmailError('')
  }

  const handleChangeEmail = async () => {
    setEmailError('')
    const newEmail = emailForm.newEmail.trim().toLowerCase()

    if (!newEmail || (hasEmailPasswordProvider && !emailForm.currentPassword)) {
      setEmailError('Please fill in all fields')
      return
    }

    if (newEmail === (user?.email || '').toLowerCase()) {
      setEmailError('Enter a different email address')
      return
    }

    try {
      setIsEmailSubmitting(true)
      await changeEmail(emailForm.currentPassword, newEmail)
      toast.success('Email change confirmation sent. Check both old and new inboxes.')
      setIsEmailDialogOpen(false)
      resetEmailDialogState()
    } catch (err) {
      const error = err as { message?: string }
      setEmailError(error.message || 'Failed to request email change')
    } finally {
      setIsEmailSubmitting(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Account Information */}
      <Card>
        <CardHeader>
          <CardTitle>Account Information</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Email */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted">
                <Mail className="h-5 w-5 text-muted-foreground" />
              </div>
              <div>
                <p className="text-sm font-medium">Email</p>
                <p className="text-sm text-muted-foreground">
                  {user?.email || 'Not signed in'}
                </p>
              </div>
            </div>
            <Dialog
              open={isEmailDialogOpen}
              onOpenChange={(open) => {
                setIsEmailDialogOpen(open)
                if (!open) {
                  resetEmailDialogState()
                }
              }}
            >
              <DialogTrigger asChild>
                <Button variant="outline">Change Email</Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Change Email</DialogTitle>
                  <DialogDescription>
                    We will send a confirmation link to your old and new email addresses.
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-4">
                  <div className="space-y-2">
                    <label className="text-sm font-medium">New Email</label>
                    <Input
                      type="email"
                      autoComplete="email"
                      value={emailForm.newEmail}
                      onChange={(e) =>
                        setEmailForm((prev) => ({
                          ...prev,
                          newEmail: e.target.value,
                        }))
                      }
                    />
                  </div>
                  <div className="space-y-2">
                      <label className="text-sm font-medium">
                        {hasEmailPasswordProvider ? 'Current Password' : 'Current Password (optional)'}
                      </label>
                      <Input
                        type="password"
                        autoComplete="current-password"
                        value={emailForm.currentPassword}
                        onChange={(e) =>
                          setEmailForm((prev) => ({
                            ...prev,
                            currentPassword: e.target.value,
                          }))
                        }
                        placeholder={hasEmailPasswordProvider ? '' : 'Only required if you set a password'}
                      />
                  </div>
                  {emailError && <p className="text-sm text-destructive">{emailError}</p>}
                </div>
                <DialogFooter>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setIsEmailDialogOpen(false)
                      resetEmailDialogState()
                    }}
                  >
                    Cancel
                  </Button>
                  <Button onClick={handleChangeEmail} disabled={isEmailSubmitting}>
                    {isEmailSubmitting ? 'Saving...' : 'Send confirmation'}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>

          <Separator />

          {/* Subscription */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted">
                <Crown className="h-5 w-5 text-muted-foreground" />
              </div>
              <div>
                <p className="text-sm font-medium">Subscription</p>
                <div className="flex items-center gap-2">
                  {isLoadingSub ? (
                    <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                  ) : plan === 'pro' ? (
                    <>
                      <Badge>Pro</Badge>
                      {status === 'past_due' && (
                        <Badge variant="destructive">Payment Issue</Badge>
                      )}
                      {status === 'canceled' && (
                        <span className="text-sm text-muted-foreground">
                          Cancels {currentPeriodEnd
                            ? new Date(currentPeriodEnd).toLocaleDateString()
                            : 'at period end'}
                        </span>
                      )}
                      {status === 'active' && currentPeriodEnd && (
                        <span className="text-sm text-muted-foreground">
                          Renews {new Date(currentPeriodEnd).toLocaleDateString()}
                        </span>
                      )}
                    </>
                  ) : (
                    <Badge variant="secondary">Free</Badge>
                  )}
                </div>
              </div>
            </div>
            {plan === 'pro' ? (
              <Button
                variant="outline"
                size="sm"
                disabled={isOpeningPortal}
                onClick={async () => {
                  setIsOpeningPortal(true)
                  try {
                    if (!window.api?.subscription?.createPortal) {
                      toast.error('Billing portal is unavailable in this build.')
                      return
                    }
                    const result = await window.api.subscription.createPortal()
                    if (!result.success) {
                      toast.error(
                        normalizeSubscriptionErrorMessage(
                          result.error,
                          'Failed to open billing portal'
                        )
                      )
                    }
                  } catch (err) {
                    toast.error(
                      normalizeSubscriptionErrorMessage(err, 'Failed to open billing portal')
                    )
                  } finally {
                    setIsOpeningPortal(false)
                  }
                }}
              >
                {isOpeningPortal ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Opening...
                  </>
                ) : (
                  'Manage'
                )}
              </Button>
            ) : (
              <Button
                size="sm"
                disabled={isLoadingSub || isUpgrading}
                onClick={async () => {
                  setIsUpgrading(true)
                  try {
                    if (!window.api?.subscription?.createCheckout) {
                      toast.error('Checkout is unavailable in this build.')
                      return
                    }
                    const result = await window.api.subscription.createCheckout()
                    if (!result.success) {
                      toast.error(
                        normalizeSubscriptionErrorMessage(
                          result.error,
                          'Failed to start checkout'
                        )
                      )
                    }
                  } catch (err) {
                    toast.error(
                      normalizeSubscriptionErrorMessage(err, 'Failed to start checkout')
                    )
                  } finally {
                    setIsUpgrading(false)
                  }
                }}
              >
                {isUpgrading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Opening...
                  </>
                ) : (
                  'Upgrade to Pro'
                )}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Monthly AI Usage */}
      <UsageCard plan={plan} />

      {/* Security */}
      <Card>
        <CardHeader>
          <CardTitle>Security</CardTitle>
          <CardDescription>Manage your password and session.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Change Password */}
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium">Password</p>
              <p className="text-sm text-muted-foreground">
                Change your account password
              </p>
            </div>
            <Dialog
              open={isPasswordDialogOpen}
              onOpenChange={(open) => {
                if (!open && isPasswordSubmitting) {
                  return
                }
                setIsPasswordDialogOpen(open)
                if (!open) {
                  resetPasswordDialogState()
                }
              }}
            >
              <DialogTrigger asChild>
                <Button variant="outline">Change Password</Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Change Password</DialogTitle>
                  <DialogDescription>
                    {passwordStep === 'credentials'
                      ? 'Step 1 of 3: enter your current password to receive a verification code.'
                      : passwordStep === 'nonce'
                        ? 'Step 2 of 3: enter the verification code from your email (validated on final submit).'
                        : 'Step 3 of 3: set your new password.'}
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-4">
                  {passwordStep === 'credentials' ? (
                    <div className="space-y-2">
                      <label className="text-sm font-medium">
                        {hasEmailPasswordProvider
                          ? 'Current Password'
                          : 'Current Password (optional)'}
                      </label>
                      <Input
                        type="password"
                        autoComplete="current-password"
                        value={passwordForm.currentPassword}
                        onChange={(e) =>
                          setPasswordForm((prev) => ({
                            ...prev,
                            currentPassword: e.target.value,
                          }))
                        }
                        placeholder={hasEmailPasswordProvider ? '' : 'Only required if you set a password'}
                      />
                    </div>
                  ) : passwordStep === 'nonce' ? (
                    <div className="space-y-2">
                      <label className="text-sm font-medium">Verification Code</label>
                      <Input
                        type="text"
                        inputMode="numeric"
                        placeholder="Enter code from email"
                        value={passwordNonce}
                        onChange={(e) => setPasswordNonce(e.target.value)}
                      />
                    </div>
                  ) : (
                    <>
                      <div className="space-y-2">
                        <label className="text-sm font-medium">New Password</label>
                        <Input
                          type="password"
                          autoComplete="new-password"
                          value={passwordForm.newPassword}
                          onChange={(e) =>
                            setPasswordForm((prev) => ({
                              ...prev,
                              newPassword: e.target.value,
                            }))
                          }
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-sm font-medium">Confirm New Password</label>
                        <Input
                          type="password"
                          autoComplete="new-password"
                          value={passwordForm.confirmPassword}
                          onChange={(e) =>
                            setPasswordForm((prev) => ({
                              ...prev,
                              confirmPassword: e.target.value,
                            }))
                          }
                          className={
                            passwordForm.confirmPassword.length > 0 && !newPasswordsMatch
                              ? 'border-destructive'
                              : ''
                          }
                        />
                      </div>
                      <PasswordRequirementsChecklist
                        password={passwordForm.newPassword}
                        confirmPassword={passwordForm.confirmPassword}
                        show
                      />
                    </>
                  )}
                  {passwordError && (
                    <p className="text-sm text-destructive">{passwordError}</p>
                  )}
                </div>
                <DialogFooter>
                  {passwordStep !== 'credentials' && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setPasswordStep(passwordStep === 'newPassword' ? 'nonce' : 'credentials')
                        setPasswordError('')
                      }}
                    >
                      Back
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setIsPasswordDialogOpen(false)
                      resetPasswordDialogState()
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    onClick={
                      passwordStep === 'credentials'
                        ? handleRequestPasswordCode
                        : passwordStep === 'nonce'
                          ? handleContinueFromCode
                          : handleConfirmPasswordChange
                    }
                    disabled={
                      isPasswordSubmitting ||
                      (passwordStep === 'newPassword' &&
                        (!passwordRequirementsMet || !newPasswordsMatch))
                    }
                  >
                    {isPasswordSubmitting
                      ? (passwordStep === 'credentials' ? 'Sending...' : 'Saving...')
                      : passwordStep === 'credentials'
                        ? 'Send verification code'
                        : passwordStep === 'nonce'
                          ? 'Continue'
                          : 'Change Password'}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>

          <Separator />

          {/* Sign Out */}
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium">Sign Out</p>
              <p className="text-sm text-muted-foreground">
                Sign out of your account on this device
              </p>
            </div>
            <Button
              variant="outline"
              onClick={handleSignOut}
              disabled={isSigningOut}
            >
              <LogOut className="mr-2 h-4 w-4" />
              {isSigningOut ? 'Signing out...' : 'Sign Out'}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* About */}
      <Card>
        <CardHeader>
          <CardTitle>About Nimbus</CardTitle>
          <CardDescription>Version information and links.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">Version</p>
            <p className="text-sm font-medium">{appVersion}</p>
          </div>
          <Separator />
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">Build</p>
            <Badge variant="outline">{__BUILD_ENV__ === 'production' ? 'Production' : 'Development'}</Badge>
          </div>
          <Separator />
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">Support</p>
            <Button
              variant="link"
              size="sm"
              className="h-auto p-0"
              onClick={() => window.api.shell.openExternal('mailto:support@nimbusai.cloud')}
            >
              support@nimbusai.cloud
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Danger Zone */}
      <DangerZone userEmail={user?.email} />
    </div>
  )
}
