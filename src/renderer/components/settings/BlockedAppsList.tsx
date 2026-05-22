/**
 * BlockedAppsList Component
 * Manages list of blocked apps with search, add, and remove functionality
 *
 * Per task15-order3.md specification
 */

import { useState } from 'react'
import { Plus, X, Search, AppWindow, ChevronDown, ChevronUp } from 'lucide-react'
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
import { usePrivacySettings, type BlockedApp } from '@/renderer/stores/settings-store'
import { toast } from 'sonner'

// Common apps that users might want to block (for the app picker)
const COMMON_APPS: BlockedApp[] = [
  { bundleId: 'com.apple.Safari', name: 'Safari (Private Browsing)' },
  { bundleId: 'com.google.Chrome', name: 'Google Chrome (Incognito)' },
  { bundleId: 'org.mozilla.firefox', name: 'Firefox (Private Browsing)' },
  { bundleId: 'com.microsoft.edgemac', name: 'Microsoft Edge (InPrivate)' },
  { bundleId: 'com.apple.Notes', name: 'Notes' },
  { bundleId: 'com.apple.mail', name: 'Mail' },
  { bundleId: 'com.tinyspeck.slackmacgap', name: 'Slack' },
  { bundleId: 'com.microsoft.teams', name: 'Microsoft Teams' },
  { bundleId: 'us.zoom.xos', name: 'Zoom' },
  { bundleId: 'com.apple.Terminal', name: 'Terminal' },
  { bundleId: 'com.googlecode.iterm2', name: 'iTerm2' },
]

export function BlockedAppsList() {
  const { blockedApps, addBlockedApp, removeBlockedApp } = usePrivacySettings()
  const [searchQuery, setSearchQuery] = useState('')
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [pickerSearch, setPickerSearch] = useState('')
  const [showManualEntry, setShowManualEntry] = useState(false)
  const [manualName, setManualName] = useState('')
  const [manualBundleId, setManualBundleId] = useState('')
  const [isExpanded, setIsExpanded] = useState(false)

  const COLLAPSED_COUNT = 4

  // Filter blocked apps by search
  const filteredApps = blockedApps.filter((app) =>
    app.name.toLowerCase().includes(searchQuery.toLowerCase())
  )

  // Filter available apps for the picker (exclude already blocked)
  const availableApps = COMMON_APPS.filter(
    (app) =>
      !blockedApps.some((blocked) => blocked.bundleId === app.bundleId) &&
      app.name.toLowerCase().includes(pickerSearch.toLowerCase())
  )

  const handleAddApp = (app: BlockedApp) => {
    addBlockedApp(app)
    window.api.captureEngine.addBlockedApp(app.bundleId)
    toast.success(`${app.name} added to blocked apps`)
  }

  const handleManualAdd = () => {
    const name = manualName.trim()
    const bundleId = manualBundleId.trim()
    if (!name || !bundleId) return
    if (blockedApps.some((a) => a.bundleId === bundleId)) {
      toast.error('This app is already blocked')
      return
    }
    handleAddApp({ name, bundleId })
    setManualName('')
    setManualBundleId('')
    setShowManualEntry(false)
    setIsDialogOpen(false)
  }

  const handleRemoveApp = (app: BlockedApp) => {
    removeBlockedApp(app.bundleId)
    window.api.captureEngine.removeBlockedApp(app.bundleId)
    toast.success(`${app.name} removed from blocked apps`)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Blocked Apps</CardTitle>
        <CardDescription>
          These apps will never be captured. Password managers and banking apps are blocked by default.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {/* Search input */}
        <div className="relative mb-4">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search blocked apps..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9"
          />
        </div>

        {/* Blocked apps list */}
        <div className="space-y-2">
          {filteredApps.length > 0 ? (
            <>
              {(isExpanded || searchQuery ? filteredApps : filteredApps.slice(0, COLLAPSED_COUNT)).map((app) => (
                <div
                  key={app.bundleId}
                  className="flex items-center justify-between rounded-lg border border-border p-3"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-md bg-muted">
                      <AppWindow className="h-4 w-4 text-muted-foreground" />
                    </div>
                    <span className="text-sm font-medium">{app.name}</span>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => handleRemoveApp(app)}
                    className="h-8 w-8 text-muted-foreground hover:text-destructive"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              {!searchQuery && filteredApps.length > COLLAPSED_COUNT && (
                <Button
                  variant="ghost"
                  className="w-full text-muted-foreground"
                  onClick={() => setIsExpanded(!isExpanded)}
                >
                  {isExpanded ? (
                    <>
                      <ChevronUp className="mr-2 h-4 w-4" />
                      Show less
                    </>
                  ) : (
                    <>
                      <ChevronDown className="mr-2 h-4 w-4" />
                      See {filteredApps.length - COLLAPSED_COUNT} more
                    </>
                  )}
                </Button>
              )}
            </>
          ) : searchQuery ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              No blocked apps matching "{searchQuery}"
            </div>
          ) : (
            <div className="py-8 text-center text-sm text-muted-foreground">
              No custom blocked apps added
            </div>
          )}
        </div>

        {/* Add app button */}
        <Dialog
          open={isDialogOpen}
          onOpenChange={(open) => {
            setIsDialogOpen(open)
            if (!open) {
              setShowManualEntry(false)
              setManualName('')
              setManualBundleId('')
              setPickerSearch('')
            }
          }}
        >
          <DialogTrigger asChild>
            <Button variant="outline" className="mt-4 w-full">
              <Plus className="mr-2 h-4 w-4" />
              Add App
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Add Blocked App</DialogTitle>
              <DialogDescription>
                Select an app to prevent Nimbus from capturing it.
              </DialogDescription>
            </DialogHeader>

            {showManualEntry ? (
              <div className="space-y-4 py-4">
                <div className="space-y-2">
                  <label htmlFor="manual-app-name" className="text-sm font-medium">
                    App Name
                  </label>
                  <Input
                    id="manual-app-name"
                    placeholder="e.g., Banking App"
                    value={manualName}
                    onChange={(e) => setManualName(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <label htmlFor="manual-bundle-id" className="text-sm font-medium">
                    Bundle ID
                  </label>
                  <Input
                    id="manual-bundle-id"
                    placeholder="e.g., com.example.app"
                    value={manualBundleId}
                    onChange={(e) => setManualBundleId(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleManualAdd()
                    }}
                  />
                  <p className="text-xs text-muted-foreground">
                    Find this in Activity Monitor: select the app, click the info button, and
                    look for &quot;Identifier&quot;.
                  </p>
                </div>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setShowManualEntry(false)}>
                    Back
                  </Button>
                  <Button
                    onClick={handleManualAdd}
                    disabled={!manualName.trim() || !manualBundleId.trim()}
                  >
                    Add App
                  </Button>
                </DialogFooter>
              </div>
            ) : (
              <div className="space-y-4 py-4">
                {/* Search in picker */}
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    placeholder="Search apps..."
                    value={pickerSearch}
                    onChange={(e) => setPickerSearch(e.target.value)}
                    className="pl-9"
                  />
                </div>

                {/* Available apps list */}
                <div className="max-h-60 space-y-2 overflow-y-auto">
                  {availableApps.length > 0 ? (
                    availableApps.map((app) => (
                      <button
                        key={app.bundleId}
                        onClick={() => {
                          handleAddApp(app)
                          setIsDialogOpen(false)
                          setPickerSearch('')
                        }}
                        className="flex w-full items-center gap-3 rounded-lg border border-border p-3 text-left transition-colors hover:bg-accent"
                      >
                        <div className="flex h-8 w-8 items-center justify-center rounded-md bg-muted">
                          <AppWindow className="h-4 w-4 text-muted-foreground" />
                        </div>
                        <span className="text-sm font-medium">{app.name}</span>
                      </button>
                    ))
                  ) : (
                    <div className="py-8 text-center text-sm text-muted-foreground">
                      {pickerSearch
                        ? `No apps matching "${pickerSearch}"`
                        : 'All common apps are already blocked'}
                    </div>
                  )}
                </div>

                <DialogFooter className="flex-row justify-between sm:justify-between">
                  <Button variant="ghost" onClick={() => setShowManualEntry(true)}>
                    Enter Bundle ID manually
                  </Button>
                  <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
                    Cancel
                  </Button>
                </DialogFooter>
              </div>
            )}
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  )
}
