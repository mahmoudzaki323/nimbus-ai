/**
 * Privacy Step Component
 * Step 3 of the onboarding flow
 *
 * - Show auto-blocked apps (password managers, etc.)
 * - Show auto-blocked URL patterns (banking, healthcare, etc.)
 * - Allow adding more blocked apps and URL patterns
 */

import { useMemo, useState } from 'react'
import { Check, Globe, Plus, Shield, X } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/renderer/components/ui/dialog'
import { Input } from '@/renderer/components/ui/input'
import { Label } from '@/renderer/components/ui/label'
import { useSettingsStore, DEFAULT_BLOCKED_URLS } from '@/renderer/stores/settings-store'
import type { StepProps } from './types'

const defaultUrlSet = new Set(DEFAULT_BLOCKED_URLS)

// App icon component (placeholder - in production would load actual app icons)
function AppIcon({ bundleId }: { bundleId: string }) {
  // Generate a color based on bundle ID for visual distinction
  const hue = bundleId.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0) % 360

  return (
    <div
      className="h-8 w-8 rounded-lg flex items-center justify-center text-xs font-medium text-white"
      style={{ backgroundColor: `oklch(0.6 0.15 ${hue})` }}
    >
      {bundleId.split('.').pop()?.charAt(0).toUpperCase() || '?'}
    </div>
  )
}

export function PrivacyStep({ onNext, onBack }: StepProps) {
  const [addAppDialogOpen, setAddAppDialogOpen] = useState(false)
  const [newAppName, setNewAppName] = useState('')
  const [newAppBundleId, setNewAppBundleId] = useState('')

  const [addUrlDialogOpen, setAddUrlDialogOpen] = useState(false)
  const [newUrlPattern, setNewUrlPattern] = useState('')
  const [urlError, setUrlError] = useState('')

  const {
    blockedApps,
    addBlockedApp,
    removeBlockedApp,
    blockedUrls,
    addBlockedUrl,
    removeBlockedUrl,
  } = useSettingsStore()

  const userAddedUrls = useMemo(
    () => blockedUrls.filter((u) => !defaultUrlSet.has(u)),
    [blockedUrls]
  )

  const handleAddApp = () => {
    const name = newAppName.trim()
    const bundleId = newAppBundleId.trim()
    if (name && bundleId) {
      addBlockedApp({ name, bundleId })
      window.api.captureEngine.addBlockedApp(bundleId)
      setNewAppName('')
      setNewAppBundleId('')
      setAddAppDialogOpen(false)
    }
  }

  const handleAddUrl = () => {
    const pattern = newUrlPattern.trim()

    if (!pattern) {
      setUrlError('Please enter a URL pattern')
      return
    }

    if (!pattern.includes('.') && !pattern.includes('*')) {
      setUrlError('Please enter a valid URL pattern (e.g., *.bank.com/*)')
      return
    }

    if (blockedUrls.includes(pattern)) {
      setUrlError('This pattern is already blocked')
      return
    }

    addBlockedUrl(pattern)
    window.api.captureEngine.addBlockedUrl(pattern)
    setNewUrlPattern('')
    setUrlError('')
    setAddUrlDialogOpen(false)
  }

  return (
    <div className="py-6">
      {/* Heading */}
      <div className="flex items-center gap-3 mb-2">
        <Shield className="h-6 w-6 text-amber-400" />
        <h2 className="text-xl font-semibold">Your privacy comes first</h2>
      </div>

      {/* Description */}
      <p className="text-muted-foreground mb-6">
        Screenshots are never captured of these Apps and URLs. You can add more anytime in Settings.
      </p>

      {/* Blocked apps list */}
      <div className="mb-1">
        <p className="text-xs font-medium text-muted-foreground mb-2">Blocked Apps</p>
      </div>
      <div className="space-y-2 mb-4 max-h-48 overflow-y-auto rounded-lg border border-border p-2">
        {blockedApps.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-4">
            No apps blocked yet
          </p>
        ) : (
          blockedApps.map((app) => (
            <div
              key={app.bundleId}
              className="flex items-center gap-3 p-2 bg-muted/50 rounded-lg group"
            >
              <AppIcon bundleId={app.bundleId} />
              <span className="text-sm flex-1 truncate">{app.name}</span>
              <Check className="h-4 w-4 text-muted-foreground" />
              <button
                onClick={() => {
                  removeBlockedApp(app.bundleId)
                  window.api.captureEngine.removeBlockedApp(app.bundleId)
                }}
                className="opacity-0 group-hover:opacity-100 transition-opacity p-1 hover:bg-destructive/10 rounded"
                title="Remove from blocked list"
              >
                <X className="h-3 w-3 text-muted-foreground hover:text-destructive" />
              </button>
            </div>
          ))
        )}
      </div>

      {/* Add app button */}
      <Dialog open={addAppDialogOpen} onOpenChange={setAddAppDialogOpen}>
        <DialogTrigger asChild>
          <Button variant="outline" size="sm">
            <Plus className="h-4 w-4 mr-2" />
            Add more apps
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add blocked app</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-4">
            <div className="space-y-2">
              <Label htmlFor="appName">App Name</Label>
              <Input
                id="appName"
                placeholder="e.g., Banking App"
                value={newAppName}
                onChange={(e) => setNewAppName(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="bundleId">Bundle ID</Label>
              <Input
                id="bundleId"
                placeholder="e.g., com.example.app"
                value={newAppBundleId}
                onChange={(e) => setNewAppBundleId(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                You can find this in the app&apos;s Info.plist or via Activity
                Monitor
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setAddAppDialogOpen(false)}>
                Cancel
              </Button>
              <Button onClick={handleAddApp}>Add App</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Blocked URLs */}
      <div className="mt-6 mb-1">
        <p className="text-xs font-medium text-muted-foreground mb-2">Blocked URLs</p>
      </div>
      <div className="mb-4 rounded-lg border border-border p-3">
        <div className="flex items-start gap-3">
          <Globe className="h-4 w-4 text-muted-foreground mt-0.5 shrink-0" />
          <div className="text-sm text-muted-foreground">
            Banking, healthcare, crypto, tax, and authentication sites are automatically blocked.
          </div>
        </div>
        {userAddedUrls.length > 0 && (
          <div className="mt-3 space-y-2 border-t border-border pt-3">
            {userAddedUrls.map((pattern) => (
              <div
                key={pattern}
                className="flex items-center gap-3 p-2 bg-muted/50 rounded-lg group"
              >
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted">
                  <Globe className="h-4 w-4 text-muted-foreground" />
                </div>
                <code className="text-sm flex-1 truncate">{pattern}</code>
                <button
                  onClick={() => {
                    removeBlockedUrl(pattern)
                    window.api.captureEngine.removeBlockedUrl(pattern)
                  }}
                  className="opacity-0 group-hover:opacity-100 transition-opacity p-1 hover:bg-destructive/10 rounded"
                  title="Remove from blocked list"
                >
                  <X className="h-3 w-3 text-muted-foreground hover:text-destructive" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add URL pattern button */}
      <Dialog open={addUrlDialogOpen} onOpenChange={(open) => {
        setAddUrlDialogOpen(open)
        if (!open) {
          setNewUrlPattern('')
          setUrlError('')
        }
      }}>
        <DialogTrigger asChild>
          <Button variant="outline" size="sm">
            <Plus className="h-4 w-4 mr-2" />
            Add URL pattern
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add blocked URL pattern</DialogTitle>
            <DialogDescription>
              Enter a URL pattern to block. Use * as a wildcard.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Input
                placeholder="e.g., *.bank.com/* or accounts.google.com/*"
                value={newUrlPattern}
                onChange={(e) => {
                  setNewUrlPattern(e.target.value)
                  setUrlError('')
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    handleAddUrl()
                  }
                }}
              />
              {urlError && <p className="text-sm text-destructive">{urlError}</p>}
            </div>
            <div className="rounded-lg bg-muted/50 p-3">
              <p className="text-xs font-medium text-muted-foreground">Examples:</p>
              <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                <li>
                  <code>*.bank.com/*</code> - Block all pages on bank.com subdomains
                </li>
                <li>
                  <code>mail.google.com/*</code> - Block Gmail
                </li>
                <li>
                  <code>*patient*</code> - Block URLs containing &quot;patient&quot;
                </li>
              </ul>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddUrlDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleAddUrl}>Add Pattern</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Navigation buttons */}
      <div className="flex justify-between mt-4">
        <Button variant="ghost" onClick={onBack}>
          Back
        </Button>
        <Button onClick={onNext}>Continue</Button>
      </div>
    </div>
  )
}
