/**
 * BlockedUrlsList Component
 * Manages list of blocked URL patterns
 *
 * Per task15-order3.md specification
 */

import { useState } from 'react'
import { Plus, X, Globe, ChevronDown, ChevronUp } from 'lucide-react'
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
import { usePrivacySettings } from '@/renderer/stores/settings-store'
import { toast } from 'sonner'

export function BlockedUrlsList() {
  const { blockedUrls, addBlockedUrl, removeBlockedUrl } = usePrivacySettings()
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [newPattern, setNewPattern] = useState('')
  const [error, setError] = useState('')
  const [isExpanded, setIsExpanded] = useState(false)

  const COLLAPSED_COUNT = 4

  const handleAddPattern = () => {
    const pattern = newPattern.trim()

    if (!pattern) {
      setError('Please enter a URL pattern')
      return
    }

    // Basic validation - should be a valid URL pattern
    if (!pattern.includes('.') && !pattern.includes('*')) {
      setError('Please enter a valid URL pattern (e.g., *.bank.com/*)')
      return
    }

    if (blockedUrls.includes(pattern)) {
      setError('This pattern is already blocked')
      return
    }

    addBlockedUrl(pattern)
    window.api.captureEngine.addBlockedUrl(pattern)
    toast.success('URL pattern added to blocklist')
    setNewPattern('')
    setError('')
    setIsDialogOpen(false)
  }

  const handleRemovePattern = (pattern: string) => {
    removeBlockedUrl(pattern)
    window.api.captureEngine.removeBlockedUrl(pattern)
    toast.success('URL pattern removed from blocklist')
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Blocked URLs</CardTitle>
        <CardDescription>
          Add URL patterns to prevent capturing specific websites. Use wildcards (*) for flexible matching.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {/* Blocked URLs list */}
        <div className="space-y-2">
          {blockedUrls.length > 0 ? (
            <>
              {(isExpanded ? blockedUrls : blockedUrls.slice(0, COLLAPSED_COUNT)).map((pattern) => (
                <div
                  key={pattern}
                  className="flex items-center justify-between rounded-lg border border-border p-3"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-md bg-muted">
                      <Globe className="h-4 w-4 text-muted-foreground" />
                    </div>
                    <code className="text-sm">{pattern}</code>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => handleRemovePattern(pattern)}
                    className="h-8 w-8 text-muted-foreground hover:text-destructive"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              {blockedUrls.length > COLLAPSED_COUNT && (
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
                      See {blockedUrls.length - COLLAPSED_COUNT} more
                    </>
                  )}
                </Button>
              )}
            </>
          ) : (
            <div className="py-8 text-center text-sm text-muted-foreground">
              No URL patterns blocked. Banking and healthcare sites are detected automatically.
            </div>
          )}
        </div>

        {/* Add pattern button */}
        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogTrigger asChild>
            <Button variant="outline" className="mt-4 w-full">
              <Plus className="mr-2 h-4 w-4" />
              Add URL Pattern
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Add Blocked URL Pattern</DialogTitle>
              <DialogDescription>
                Enter a URL pattern to block. Use * as a wildcard.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Input
                  placeholder="e.g., *.bank.com/* or accounts.google.com/*"
                  value={newPattern}
                  onChange={(e) => {
                    setNewPattern(e.target.value)
                    setError('')
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      handleAddPattern()
                    }
                  }}
                />
                {error && <p className="text-sm text-destructive">{error}</p>}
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
                    <code>*patient*</code> - Block URLs containing "patient"
                  </li>
                </ul>
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
                Cancel
              </Button>
              <Button onClick={handleAddPattern}>Add Pattern</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  )
}
