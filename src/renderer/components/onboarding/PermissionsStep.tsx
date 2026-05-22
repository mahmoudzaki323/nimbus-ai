/**
 * Permissions Step Component
 * Step 1 of the onboarding flow
 *
 * Per task22-order5.md:
 * - Explain screen recording permission
 * - Show permission card with status
 * - Trigger system permission dialog
 * - Explain accessibility permission (optional)
 * - Visual feedback when granted
 */

import { useState, useEffect, useCallback, useRef } from 'react'
import { Monitor, MousePointer2 } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { PermissionCard } from './PermissionCard'
import { useOnboardingStore } from '@/renderer/stores/onboarding-store'
import type { StepProps } from './types'
import type { PermissionStatus } from '@/renderer/stores/onboarding-store'
import { toast } from 'sonner'

const PERMISSIONS_POLL_INTERVAL_MS = 2000

export function PermissionsStep({ onNext, onBack }: StepProps) {
  const {
    screenRecordingPermission,
    accessibilityPermission,
    setScreenRecordingPermission,
    setAccessibilityPermission,
  } = useOnboardingStore()

  const [isRequestingScreen, setIsRequestingScreen] = useState(false)
  const [isRequestingAccessibility, setIsRequestingAccessibility] = useState(false)
  const [hasCheckedPermissions, setHasCheckedPermissions] = useState(false)
  const permissionCheckRequestIdRef = useRef(0)
  const hasObservedMissingPermissionRef = useRef(false)
  const hasTriggeredRelaunchRef = useRef(false)

  const checkPermissions = useCallback(async () => {
    const requestId = ++permissionCheckRequestIdRef.current

    try {
      // Check permissions using the check() method
      if (window.api?.permissions?.check) {
        const status = await window.api.permissions.check()

        // Ignore stale responses from earlier overlapping checks.
        if (requestId !== permissionCheckRequestIdRef.current) {
          return
        }

        // Map permission status to our internal state
        const mapStatus = (perm: 'granted' | 'denied' | 'not-determined'): PermissionStatus => {
          if (perm === 'granted') return 'granted'
          if (perm === 'denied') return 'denied'
          return 'prompt'
        }

        setScreenRecordingPermission(mapStatus(status.screenRecording))
        setAccessibilityPermission(mapStatus(status.accessibility))
        setHasCheckedPermissions(true)
      }
    } catch (error) {
      if (requestId !== permissionCheckRequestIdRef.current) {
        return
      }
      console.error('Error checking permissions:', error)
    }
  }, [setScreenRecordingPermission, setAccessibilityPermission])

  // Keep permission state fresh while the step is visible and when focus returns from System Settings.
  useEffect(() => {
    void checkPermissions()

    const intervalId = window.setInterval(() => {
      void checkPermissions()
    }, PERMISSIONS_POLL_INTERVAL_MS)

    const handleWindowFocus = () => {
      void checkPermissions()
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void checkPermissions()
      }
    }

    window.addEventListener('focus', handleWindowFocus)
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      // Invalidate any in-flight check to prevent stale state writes after unmount.
      permissionCheckRequestIdRef.current += 1
      window.clearInterval(intervalId)
      window.removeEventListener('focus', handleWindowFocus)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [checkPermissions])

  const requestScreenRecording = async () => {
    // Prevent older polling responses from overriding explicit request results.
    permissionCheckRequestIdRef.current += 1
    setIsRequestingScreen(true)
    try {
      if (window.api?.permissions?.requestScreenRecording) {
        const granted = await window.api.permissions.requestScreenRecording()
        setScreenRecordingPermission(granted ? 'granted' : 'denied')
        setHasCheckedPermissions(true)
      } else {
        setScreenRecordingPermission('denied')
        setHasCheckedPermissions(true)
      }
    } catch (error) {
      console.error('Error requesting screen recording:', error)
      setScreenRecordingPermission('denied')
      setHasCheckedPermissions(true)
    } finally {
      setIsRequestingScreen(false)
    }
  }

  const requestAccessibility = async () => {
    // Prevent older polling responses from overriding explicit request results.
    permissionCheckRequestIdRef.current += 1
    setIsRequestingAccessibility(true)
    try {
      if (window.api?.permissions?.requestAccessibility) {
        const granted = await window.api.permissions.requestAccessibility()
        setAccessibilityPermission(granted ? 'granted' : 'denied')
        setHasCheckedPermissions(true)
      } else {
        setAccessibilityPermission('denied')
        setHasCheckedPermissions(true)
      }
    } catch (error) {
      console.error('Error requesting accessibility:', error)
      setAccessibilityPermission('denied')
      setHasCheckedPermissions(true)
    } finally {
      setIsRequestingAccessibility(false)
    }
  }

  // When users grant both permissions during onboarding, relaunch once so
  // macOS permission state is consistently picked up across app subsystems.
  useEffect(() => {
    if (!hasCheckedPermissions) {
      return
    }

    const bothGranted =
      screenRecordingPermission === 'granted' &&
      accessibilityPermission === 'granted'

    if (!bothGranted) {
      hasObservedMissingPermissionRef.current = true
      return
    }

    if (!hasObservedMissingPermissionRef.current || hasTriggeredRelaunchRef.current) {
      return
    }

    hasTriggeredRelaunchRef.current = true

    if (!window.api?.permissions?.finalizeAndRelaunch) {
      toast.error('Permissions granted. Please restart Nimbus to finish setup.')
      return
    }

    void window.api.permissions.finalizeAndRelaunch().then((result) => {
      if (!result?.success) {
        toast.error(
          `Permissions granted. Please restart Nimbus manually. ${result?.error ? `(${result.error})` : ''}`
        )
      }
    }).catch((error) => {
      console.error('[PermissionsStep] Failed to relaunch app after permissions were granted:', error)
      toast.error('Permissions granted. Please restart Nimbus manually.')
    })
  }, [hasCheckedPermissions, screenRecordingPermission, accessibilityPermission])

  // Map store permission status to card status
  const getCardStatus = (
    permission: PermissionStatus
  ): 'granted' | 'needed' | 'optional' | 'denied' => {
    switch (permission) {
      case 'granted':
        return 'granted'
      case 'denied':
        return 'denied'
      default:
        return 'needed'
    }
  }

  const getOptionalCardStatus = (
    permission: PermissionStatus
  ): 'granted' | 'needed' | 'optional' | 'denied' => {
    switch (permission) {
      case 'granted':
        return 'granted'
      case 'denied':
        return 'denied'
      default:
        return 'optional'
    }
  }

  // Can only proceed if screen recording is granted
  const canProceed = screenRecordingPermission === 'granted'

  return (
    <div className="py-6">
      {/* Heading */}
      <h2 className="text-xl font-semibold mb-2">
        Allow Nimbus to see your screen
      </h2>

      {/* Description */}
      <p className="text-muted-foreground mb-6">
        Nimbus needs screen recording permission to capture your workflows. Your
        data stays private and secure.
      </p>

      {/* Permission cards */}
      <div className="space-y-4">
        <PermissionCard
          icon={<Monitor className="h-5 w-5 text-muted-foreground" />}
          title="Screen Recording"
          description="Required to capture screenshots"
          status={getCardStatus(screenRecordingPermission)}
          onRequest={requestScreenRecording}
          isLoading={isRequestingScreen}
        />

        <PermissionCard
          icon={<MousePointer2 className="h-5 w-5 text-muted-foreground" />}
          title="Accessibility"
          description="Recommended, enables detailed event tracking"
          status={getOptionalCardStatus(accessibilityPermission)}
          onRequest={requestAccessibility}
          isLoading={isRequestingAccessibility}
        />
      </div>

      {/* Helper text */}
      {screenRecordingPermission === 'denied' && (
        <p className="mt-4 text-sm text-amber-400">
          Screen recording permission is required. Please enable it in System
          Settings &gt; Privacy &amp; Security &gt; Screen Recording.
        </p>
      )}

      {/* Additional permission prompts warning */}
      {canProceed && (
        <div className="mt-4 p-3 rounded-lg border border-amber-500/20 bg-amber-500/5">
          <p className="text-xs font-medium text-amber-400 mb-1.5">Heads up</p>
          <p className="text-xs text-muted-foreground mb-1.5">
            When you first start recording, macOS will show a couple more
            permission prompts — this is normal.
          </p>
          <ul className="text-xs text-muted-foreground space-y-1">
            <li>
              <span className="font-medium text-foreground/80">&quot;Wants to control [browser]&quot;</span>
              {' '}— Nimbus reads your current tab URL to know which sites you
              visit. It does not control your browser.
            </li>
            <li>
              <span className="font-medium text-foreground/80">&quot;Record screen and audio&quot;</span>
              {' '}— Standard macOS wording. Nimbus only captures silent
              screenshots — no audio is ever recorded.
            </li>
          </ul>
        </div>
      )}

      {/* Navigation buttons */}
      <div className="flex justify-between mt-4">
        <Button variant="ghost" onClick={onBack}>
          Back
        </Button>
        <Button onClick={onNext} disabled={!canProceed}>
          Continue
        </Button>
      </div>
    </div>
  )
}
