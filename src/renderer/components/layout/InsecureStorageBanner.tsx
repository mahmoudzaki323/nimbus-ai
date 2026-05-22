import { useEffect, useState } from 'react'
import { ShieldAlert, X } from 'lucide-react'
import { cn } from '@/renderer/lib/utils'

/**
 * Warning banner shown when Electron's safeStorage (OS keychain) is unavailable.
 * Tokens fall back to weak obfuscation-only storage in this case.
 *
 * On macOS this is always available after app.isReady(); this banner
 * primarily surfaces on Linux systems without a keyring configured.
 */
export function InsecureStorageBanner() {
  const [isInsecure, setIsInsecure] = useState(false)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    if (!window.api?.auth?.isStorageSecure) return

    window.api.auth.isStorageSecure().then((secure) => {
      setIsInsecure(!secure)
    }).catch(() => {
      // If the IPC call fails, don't show the banner
    })
  }, [])

  if (!isInsecure || dismissed) return null

  return (
    <div
      className={cn(
        'flex items-center gap-2 px-4 py-2',
        'bg-status-paused/10 border-b border-status-paused/20',
        'text-xs text-status-paused'
      )}
    >
      <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
      <span className="flex-1">
        Authentication tokens are stored with reduced security. Install a system keyring for full protection.
      </span>
      <button
        onClick={() => setDismissed(true)}
        className="shrink-0 rounded p-0.5 hover:bg-status-paused/20 transition-colors"
        aria-label="Dismiss warning"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}
