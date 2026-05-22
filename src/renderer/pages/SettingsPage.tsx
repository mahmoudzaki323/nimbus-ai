/**
 * Settings Page
 * Main settings view with tabbed navigation
 *
 * Tab order:
 * - General: Question frequency, startup behavior, keyboard shortcuts
 * - Capture: Frequency slider, capture triggers, screen selection
 * - Privacy: Blocked apps, blocked URLs, sensitive detection, retention
 * - Account: Email, subscription, password, sign out, delete
 *
 * Note: Integrations (MCP) is now a top-level sidebar page, not a settings tab.
 */

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/renderer/components/ui/tabs'
import {
  GeneralSettings,
  CaptureSettings,
  PrivacySettings,
  AccountSettings,
} from '@/renderer/components/settings'

export function SettingsPage() {
  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-6">
        <h1 className="text-xl font-semibold tracking-tight text-foreground/90">Settings</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Manage your preferences, privacy, and account settings
        </p>
      </div>

      <Tabs defaultValue="general" className="space-y-6">
        <TabsList className="mb-6 grid w-full grid-cols-4">
          <TabsTrigger value="general">General</TabsTrigger>
          <TabsTrigger value="capture">Capture</TabsTrigger>
          <TabsTrigger value="privacy">Privacy</TabsTrigger>
          <TabsTrigger value="account">Account</TabsTrigger>
        </TabsList>

        <TabsContent value="general" className="space-y-6">
          <GeneralSettings />
        </TabsContent>

        <TabsContent value="capture" className="space-y-6">
          <CaptureSettings />
        </TabsContent>

        <TabsContent value="privacy" className="space-y-6">
          <PrivacySettings />
        </TabsContent>

        <TabsContent value="account" className="space-y-6">
          <AccountSettings />
        </TabsContent>
      </Tabs>
    </div>
  )
}
