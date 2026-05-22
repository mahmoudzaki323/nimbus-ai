import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Crown, X, Loader2 } from 'lucide-react'
import { Card } from '@/renderer/components/ui/card'
import { Button } from '@/renderer/components/ui/button'
import { variants, transitions } from '@/renderer/lib/animations'
import { useSubscriptionPlan } from '@/renderer/stores'
import { toast } from 'sonner'
import { normalizeSubscriptionErrorMessage } from '@/renderer/lib/subscription-errors'

const DISMISS_KEY = 'pro-banner-dismissed-at'

/** How long a dismissal lasts before the banner reappears (3 days). */
const DISMISS_DURATION_MS = 3 * 24 * 60 * 60 * 1000

/**
 * Upgrade banner shown to free-plan users below the titlebar.
 * Dismissable for 3 days. Uses shared subscription store.
 */
export function ProUpgradeBanner() {
  const { plan, fetchStatus } = useSubscriptionPlan()
  const [dismissed, setDismissed] = useState(() => {
    const ts = localStorage.getItem(DISMISS_KEY)
    return ts ? Date.now() - Number(ts) < DISMISS_DURATION_MS : false
  })
  const [isUpgrading, setIsUpgrading] = useState(false)

  // Initial fetch + re-check on focus (store handles debounce internally)
  useEffect(() => {
    fetchStatus()
    const handleFocus = () => { fetchStatus() }
    window.addEventListener('focus', handleFocus)
    return () => window.removeEventListener('focus', handleFocus)
  }, [fetchStatus])

  const visible = plan === 'free' && !dismissed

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

  const handleDismiss = () => {
    localStorage.setItem(DISMISS_KEY, String(Date.now()))
    setDismissed(true)
  }

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          className="px-6 pt-4"
          variants={variants.slideUp}
          initial="initial"
          animate="animate"
          exit="exit"
          transition={transitions.snappy}
        >
          <Card className="flex items-center gap-3 px-4 py-2.5 border-primary/20 bg-primary/5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10">
              <Crown className="h-3.5 w-3.5 text-primary" />
            </div>
            <span className="flex-1 text-sm text-muted-foreground">
              Unlock higher usage limits and priority support with{' '}
              <span className="font-medium text-foreground">Nimbus Pro</span>
            </span>
            <Button
              size="sm"
              className="h-7 px-3 text-xs"
              onClick={handleUpgrade}
              disabled={isUpgrading}
            >
              {isUpgrading ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Upgrade'}
            </Button>
            <button
              onClick={handleDismiss}
              className="shrink-0 rounded-md p-1 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              aria-label="Dismiss"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </Card>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
