/**
 * IntegrationsSettings Component
 * Integrations tab content for settings page
 *
 * MCP is the primary value delivery mechanism of Nimbus — this tab
 * gives it top-level visibility in settings so users can quickly
 * generate/manage their API key and connect AI agents.
 */

import { ExternalLink, Plug } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/renderer/components/ui/card'
import { ApiKeyDisplay } from './ApiKeyDisplay'

export function IntegrationsSettings() {
  return (
    <div className="space-y-6">
      {/* MCP Overview */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Plug className="h-5 w-5" />
            Model Context Protocol (MCP)
          </CardTitle>
          <CardDescription>
            Connect AI agents to your Nimbus workflow memory. Agents use your API key to search
            tasks, view step-by-step playbooks, and understand how you work.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                window.api.shell.openExternal('https://nimbusai.cloud/docs/mcp-setup')
              }
            >
              <ExternalLink className="mr-2 h-3.5 w-3.5" />
              Setup Guide
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                window.api.shell.openExternal('https://nimbusai.cloud/docs/mcp-tools')
              }
            >
              <ExternalLink className="mr-2 h-3.5 w-3.5" />
              Available Tools
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* MCP API Key */}
      <ApiKeyDisplay />
    </div>
  )
}
