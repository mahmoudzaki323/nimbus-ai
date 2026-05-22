/**
 * Permissions Check Dialog
 * Shown on app start if required permissions (Screen Recording + Accessibility)
 * are missing, even after onboarding is complete. Polls periodically so it
 * auto-dismisses once the user grants both permissions in System Settings.
 */

import { useState, useEffect, useCallback } from 'react'
import { Monitor, MousePointer2 } from 'lucide-react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { cn } from '@/renderer/lib/utils'
import { PermissionCard } from '@/renderer/components/onboarding/PermissionCard'
import { useOnboardingStore } from '@/renderer/stores/onboarding-store'
import type { PermissionStatus } from '@/renderer/stores/onboarding-store'

const POLL_INTERVAL_MS = 2000

export function PermissionsCheckDialog() {
  const hasCompletedOnboarding = useOnboardingStore((s) => s.hasCompleted)
  const [screenStatus, setScreenStatus] = useState<PermissionStatus>('unknown')
  const [accessibilityStatus, setAccessibilityStatus] = useState<PermissionStatus>('unknown')
  const [isRequestingScreen, setIsRequestingScreen] = useState(false)
  const [isRequestingAccessibility, setIsRequestingAccessibility] = useState(false)
  const [checked, setChecked] = useState(false)

  const checkPermissions = useCallback(async () => {
    try {
      if (!window.api?.permissions?.check) return
      const status = await window.api.permissions.check()
      setScreenStatus(status.screenRecording === 'granted' ? 'granted' : 'denied')
      setAccessibilityStatus(status.accessibility === 'granted' ? 'granted' : 'denied')
      setChecked(true)
    } catch {
      // Ignore — will retry on next poll
    }
  }, [])

  // Initial check + polling so the dialog dismisses when user grants in System Settings
  useEffect(() => {
    if (!hasCompletedOnboarding) return

    checkPermissions()
    const id = setInterval(checkPermissions, POLL_INTERVAL_MS)
    return () => clearInterval(id)
  }, [hasCompletedOnboarding, checkPermissions])

  const requestScreenRecording = async () => {
    setIsRequestingScreen(true)
    try {
      if (window.api?.permissions?.requestScreenRecording) {
        const granted = await window.api.permissions.requestScreenRecording()
        setScreenStatus(granted ? 'granted' : 'denied')
      }
    } finally {
      setIsRequestingScreen(false)
    }
  }

  const requestAccessibility = async () => {
    setIsRequestingAccessibility(true)
    try {
      if (window.api?.permissions?.requestAccessibility) {
        const granted = await window.api.permissions.requestAccessibility()
        setAccessibilityStatus(granted ? 'granted' : 'denied')
      }
    } finally {
      setIsRequestingAccessibility(false)
    }
  }

  // Only show after onboarding is done and we've checked permissions
  // Both Screen Recording AND Accessibility are required for recording to work
  const shouldShow =
    hasCompletedOnboarding &&
    checked &&
    (screenStatus !== 'granted' || accessibilityStatus !== 'granted')

  if (!shouldShow) return null

  const getCardStatus = (
    perm: PermissionStatus
  ): 'granted' | 'needed' | 'optional' | 'denied' => {
    if (perm === 'granted') return 'granted'
    if (perm === 'denied') return 'denied'
    return 'needed'
  }

  return (
    <DialogPrimitive.Root open>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/80 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          className={cn(
            'fixed left-[50%] top-[50%] z-50 w-[90vw] max-w-md translate-x-[-50%] translate-y-[-50%]',
            'border bg-background p-6 shadow-lg duration-200',
            'data-[state=open]:animate-in data-[state=closed]:animate-out',
            'data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
            'data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95',
            'data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%]',
            'data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%]',
            'sm:rounded-lg'
          )}
          onEscapeKeyDown={(e) => e.preventDefault()}
          onPointerDownOutside={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
        >
          <DialogPrimitive.Title className="text-xl font-semibold mb-2">
            Permissions Required
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="text-muted-foreground mb-6">
            Nimbus needs both Screen Recording and Accessibility permissions to
            record your workflows. Please grant access to continue.
          </DialogPrimitive.Description>

          <div className="space-y-4">
            <PermissionCard
              icon={<Monitor className="h-5 w-5 text-muted-foreground" />}
              title="Screen Recording"
              description="Required to capture screenshots"
              status={getCardStatus(screenStatus)}
              onRequest={requestScreenRecording}
              isLoading={isRequestingScreen}
            />

            <PermissionCard
              icon={<MousePointer2 className="h-5 w-5 text-muted-foreground" />}
              title="Accessibility"
              description="Required for event tracking during recording"
              status={getCardStatus(accessibilityStatus)}
              onRequest={requestAccessibility}
              isLoading={isRequestingAccessibility}
            />
          </div>

          {(screenStatus === 'denied' || accessibilityStatus === 'denied') && (
            <p className="mt-4 text-sm text-amber-400">
              Please enable the required permissions in System Settings &gt;
              Privacy &amp; Security. This dialog will close automatically once
              both are granted.
            </p>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
