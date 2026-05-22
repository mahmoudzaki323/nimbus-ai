/**
 * ApiKeyDisplay Component
 * Displays MCP API key with copy and regenerate functionality
 *
 * Per task15-order3.md specification
 */

import { useState } from 'react'
import { Copy, ExternalLink, Eye, EyeOff, Loader2, RefreshCw } from 'lucide-react'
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
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/renderer/components/ui/alert-dialog'
import { useSettingsStore } from '@/renderer/stores/settings-store'
import { toast } from 'sonner'

export function ApiKeyDisplay() {
  const mcpApiKey = useSettingsStore((state) => state.mcpApiKey)
  const generateNewApiKey = useSettingsStore((state) => state.generateNewApiKey)
  const [isVisible, setIsVisible] = useState(false)
  const [isGenerating, setIsGenerating] = useState(false)

  const handleCopy = async () => {
    if (!mcpApiKey) return

    try {
      await navigator.clipboard.writeText(mcpApiKey)
      toast.success('API key copied to clipboard')
    } catch {
      toast.error('Failed to copy API key')
    }
  }

  const handleGenerate = async () => {
    setIsGenerating(true)
    try {
      await generateNewApiKey()
      toast.success('New API key generated')
    } catch {
      toast.error('Failed to generate API key')
    } finally {
      setIsGenerating(false)
    }
  }

  // Mask the API key for display
  const maskedKey = mcpApiKey
    ? `${mcpApiKey.substring(0, 12)}${'*'.repeat(20)}${mcpApiKey.substring(mcpApiKey.length - 4)}`
    : null

  return (
    <Card>
      <CardHeader>
        <CardTitle>MCP API Key</CardTitle>
        <CardDescription>
          Use this key to connect AI agents to your Nimbus workflow memory.{' '}
          <button
            type="button"
            className="inline-flex items-center gap-1 text-primary hover:underline"
            onClick={() => window.api.shell.openExternal('https://nimbusai.cloud/docs/mcp-setup')}
          >
            Setup guide
            <ExternalLink className="h-3 w-3" />
          </button>
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {mcpApiKey ? (
          <>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Input
                  value={isVisible ? mcpApiKey : maskedKey || ''}
                  readOnly
                  className="pr-10 font-mono text-sm"
                />
                <Button
                  variant="ghost"
                  size="icon"
                  className="absolute right-1 top-1/2 h-7 w-7 -translate-y-1/2"
                  onClick={() => setIsVisible(!isVisible)}
                >
                  {isVisible ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </Button>
              </div>
              <Button variant="outline" size="icon" onClick={handleCopy}>
                <Copy className="h-4 w-4" />
              </Button>
            </div>

            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" className="w-full" disabled={isGenerating}>
                  {isGenerating ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <RefreshCw className="mr-2 h-4 w-4" />
                  )}
                  {isGenerating ? 'Generating...' : 'Generate New Key'}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Generate New API Key?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This will invalidate your current API key. Any AI agents using the old key
                    will need to be updated with the new key.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={handleGenerate} disabled={isGenerating}>
                    {isGenerating ? 'Generating...' : 'Generate New Key'}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              No API key generated yet. Generate one to start using the MCP API.
            </p>
            <Button onClick={handleGenerate} disabled={isGenerating} className="w-full">
              {isGenerating ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="mr-2 h-4 w-4" />
              )}
              {isGenerating ? 'Generating...' : 'Generate API Key'}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
