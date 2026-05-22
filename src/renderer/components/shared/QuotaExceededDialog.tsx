/**
 * Quota Exceeded Dialog
 * Shown when AI usage limit is reached and recording is blocked.
 * Prompts free-tier users to upgrade to Pro.
 */

import { useState } from 'react'
import { Crown, Loader2 } from 'lucide-react'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
} from '@/renderer/components/ui/alert-dialog'
import { Button } from '@/renderer/components/ui/button'
import { useQuotaExceeded, useSubscriptionPlan } from '@/renderer/stores'
import { toast } from 'sonner'
import { normalizeSubscriptionErrorMessage } from '@/renderer/lib/subscription-errors'

export function QuotaExceededDialog() {
  const { quotaExceeded, periodEnd, clearQuotaExceeded } = useQuotaExceeded()
  const { plan } = useSubscriptionPlan()
  const [isUpgrading, setIsUpgrading] = useState(false)

  // Don't render in the floating window — it's too small for a dialog.
  // The floating panel switches to the main window on quota error instead.
  if (typeof window !== 'undefined' && window.location.hash.includes('/floating')) {
    return null
  }

  const resetDate = periodEnd
    ? new Date(periodEnd).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    : 'the start of next billing period'

  const handleUpgrade = async () => {
    setIsUpgrading(true)
    try {
      if (!window.api?.subscription?.createCheckout) {
        toast.error('Checkout is unavailable in this build.')
        return
      }
      const result = await window.api.subscription.createCheckout()
      if (!result.success) {
        toast.error(
          normalizeSubscriptionErrorMessage(result.error, 'Failed to start checkout')
        )
      }
    } catch (err) {
      toast.error(normalizeSubscriptionErrorMessage(err, 'Failed to start checkout'))
    } finally {
      setIsUpgrading(false)
    }
  }

  return (
    <AlertDialog open={quotaExceeded} onOpenChange={(open) => { if (!open) clearQuotaExceeded() }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Out of AI Usage</AlertDialogTitle>
          <AlertDialogDescription>
            You&apos;ve reached your monthly AI usage limit. Recording requires
            AI to analyze your workflows, so it has been paused until your usage
            resets on {resetDate}.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Close</AlertDialogCancel>
          {plan !== 'pro' && (
            <Button onClick={handleUpgrade} disabled={isUpgrading}>
              {isUpgrading ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Crown className="mr-2 h-4 w-4" />
              )}
              {isUpgrading ? 'Opening checkout...' : 'Upgrade to Pro'}
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
