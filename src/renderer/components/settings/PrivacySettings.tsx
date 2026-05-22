/**
 * PrivacySettings Component
 * Privacy tab content for settings page
 *
 * - Blocked apps list with search/filter, add app picker, remove button
 * - Blocked URLs list with pattern input
 * - Data retention period selector (30/90/180/365 days)
 */

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/renderer/components/ui/card'
import { Switch } from '@/renderer/components/ui/switch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/renderer/components/ui/select'
import { SettingRow } from './SettingRow'
import { BlockedAppsList } from './BlockedAppsList'
import { BlockedUrlsList } from './BlockedUrlsList'
import { usePrivacySettings, type RetentionPeriod } from '@/renderer/stores/settings-store'
import { toast } from 'sonner'

const RETENTION_OPTIONS: { value: RetentionPeriod; label: string }[] = [
  { value: 30, label: '30 days' },
  { value: 90, label: '90 days' },
  { value: 180, label: '180 days' },
  { value: 360, label: '360 days' },
  { value: 365, label: '365 days (1 year)' },
]

export function PrivacySettings() {
  const {
    retentionDays,
    errorReportingEnabled,
    analyticsEnabled,
    setRetentionDays,
    setErrorReportingEnabled,
    setAnalyticsEnabled,
  } = usePrivacySettings()

  const handleRetentionChange = (value: string) => {
    const days = parseInt(value, 10) as RetentionPeriod
    setRetentionDays(days)
    window.api.storage.setRetentionDays(days)
    toast.success(`Data retention set to ${days} days`)
  }

  return (
    <div className="space-y-6">
      {/* Blocked Apps */}
      <BlockedAppsList />

      {/* Blocked URLs */}
      <BlockedUrlsList />

      {/* Data Retention */}
      <Card>
        <CardHeader>
          <CardTitle>Data Retention</CardTitle>
          <CardDescription>
            How long should Nimbus keep your captured data? Older data will be
            automatically deleted.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Select
            value={retentionDays.toString()}
            onValueChange={handleRetentionChange}
          >
            <SelectTrigger className="w-full sm:w-[200px]">
              <SelectValue placeholder="Select retention period" />
            </SelectTrigger>
            <SelectContent>
              {RETENTION_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value.toString()}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      {/* Diagnostics */}
      <Card>
        <CardHeader>
          <CardTitle>Diagnostics</CardTitle>
          <CardDescription>
            Help improve Nimbus by sharing anonymous data.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-0 divide-y divide-border">
          <SettingRow
            label="Send anonymous crash reports"
            description="Automatically report crashes and errors to help improve Nimbus"
            htmlFor="error-reporting"
          >
            <Switch
              id="error-reporting"
              checked={errorReportingEnabled}
              onCheckedChange={(enabled) => {
                setErrorReportingEnabled(enabled)
                toast.success(
                  enabled
                    ? 'Crash reporting enabled'
                    : 'Crash reporting disabled'
                )
              }}
            />
          </SettingRow>
          <SettingRow
            label="Help improve Nimbus by sharing anonymous usage data"
            description="We collect anonymous data about feature usage and performance. No screenshot content, AI analyses, or personal data is ever included. You can change this at any time."
            htmlFor="analytics-enabled"
          >
            <Switch
              id="analytics-enabled"
              checked={analyticsEnabled}
              onCheckedChange={(enabled) => {
                setAnalyticsEnabled(enabled)
                toast.success(
                  enabled
                    ? 'Product analytics enabled'
                    : 'Product analytics disabled'
                )
              }}
            />
          </SettingRow>
        </CardContent>
      </Card>
    </div>
  )
}
