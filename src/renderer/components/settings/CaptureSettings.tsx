/**
 * CaptureSettings Component
 * Capture tab content for settings page
 *
 * - Capture frequency slider (1-10 seconds)
 * - Capture on click toggle
 * - Capture on keypress toggle
 * - Capture on app switch toggle
 * - Screen selection from real Electron display data
 */

import { useState, useEffect, useCallback } from 'react'
import { Monitor } from 'lucide-react'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/renderer/components/ui/card'
import { Switch } from '@/renderer/components/ui/switch'
import { Slider } from '@/renderer/components/ui/slider'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/renderer/components/ui/select'
import { SettingRow } from './SettingRow'
import { useCaptureSettings } from '@/renderer/stores/settings-store'
import { toast } from 'sonner'
import type { ScreenInfo } from '@/preload/index.d'

export function CaptureSettings() {
  const {
    captureFrequency,
    captureOnClick,
    captureOnKeypress,
    captureOnAppSwitch,
    selectedScreen,
    setCaptureFrequency,
    setCaptureOnClick,
    setCaptureOnKeypress,
    setCaptureOnAppSwitch,
    setSelectedScreen,
  } = useCaptureSettings()

  const [screens, setScreens] = useState<ScreenInfo[]>([])

  const fetchScreens = useCallback(async () => {
    try {
      const displays = await window.api.screens.getAll()
      setScreens(displays)

      // If stored selectedScreen doesn't match any real display, reset to primary
      if (selectedScreen && !displays.some((d) => d.id === selectedScreen)) {
        const primary = displays.find((d) => d.primary)
        setSelectedScreen(primary?.id ?? null)
      }
    } catch (error) {
      console.error('[CaptureSettings] Failed to fetch screens:', error)
    }
  }, [selectedScreen, setSelectedScreen])

  useEffect(() => {
    fetchScreens()
  }, [fetchScreens])

  // Listen for display add/remove events
  useEffect(() => {
    const cleanup = window.api.screens.onChanged(() => {
      fetchScreens()
    })
    return cleanup
  }, [fetchScreens])

  const handleFrequencyChange = (value: number[]) => {
    setCaptureFrequency(value[0])
  }

  const handleFrequencyCommit = () => {
    toast.success(`Capture frequency set to ${captureFrequency} seconds`)
  }

  const handleToggleChange = (
    setting: 'captureOnClick' | 'captureOnKeypress' | 'captureOnAppSwitch',
    value: boolean
  ) => {
    switch (setting) {
      case 'captureOnClick':
        setCaptureOnClick(value)
        toast.success(value ? 'Capture on click enabled' : 'Capture on click disabled')
        break
      case 'captureOnKeypress':
        setCaptureOnKeypress(value)
        toast.success(value ? 'Capture on keypress enabled' : 'Capture on keypress disabled')
        break
      case 'captureOnAppSwitch':
        setCaptureOnAppSwitch(value)
        toast.success(value ? 'Capture on app switch enabled' : 'Capture on app switch disabled')
        break
    }
  }

  const handleScreenChange = (screenId: string) => {
    setSelectedScreen(screenId === 'all' ? null : screenId)

    // Push the display ID to the capture engine
    const displayId = screenId === 'all' ? null : Number(screenId)
    window.api.captureEngine.updateConfig({
      selectedDisplayId: isNaN(displayId as number) ? null : displayId,
    })

    if (screenId === 'all') {
      toast.success('Capturing primary display')
    } else {
      const display = screens.find((s) => s.id === screenId)
      toast.success(`Capturing ${display?.name || 'selected display'}`)
    }
  }

  return (
    <div className="space-y-6">
      {/* Capture Frequency */}
      <Card>
        <CardHeader>
          <CardTitle>Capture Frequency</CardTitle>
          <CardDescription>
            How often to take baseline screenshots during activity. Event-based captures
            (clicks, keypresses) happen in addition to this.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Every</span>
              <span className="text-sm font-medium">{captureFrequency} second{captureFrequency !== 1 ? 's' : ''}</span>
            </div>
            <Slider
              value={[captureFrequency]}
              onValueChange={handleFrequencyChange}
              onValueCommit={handleFrequencyCommit}
              min={1}
              max={10}
              step={1}
              className="w-full"
            />
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>1 sec (more detail)</span>
              <span>10 sec (less storage)</span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Capture Triggers */}
      <Card>
        <CardHeader>
          <CardTitle>Capture Triggers</CardTitle>
          <CardDescription>
            Choose which events trigger a capture. These happen in addition to
            periodic captures.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-0 divide-y divide-border">
          <SettingRow
            label="Capture on click"
            description="Take a capture when you click on UI elements"
            htmlFor="capture-on-click"
          >
            <Switch
              id="capture-on-click"
              checked={captureOnClick}
              onCheckedChange={(checked) => handleToggleChange('captureOnClick', checked)}
            />
          </SettingRow>

          <SettingRow
            label="Capture on keypress"
            description="Take a capture when you type significant text"
            htmlFor="capture-on-keypress"
          >
            <Switch
              id="capture-on-keypress"
              checked={captureOnKeypress}
              onCheckedChange={(checked) => handleToggleChange('captureOnKeypress', checked)}
            />
          </SettingRow>

          <SettingRow
            label="Capture on app switch"
            description="Take a capture when you switch between applications"
            htmlFor="capture-on-app-switch"
          >
            <Switch
              id="capture-on-app-switch"
              checked={captureOnAppSwitch}
              onCheckedChange={(checked) => handleToggleChange('captureOnAppSwitch', checked)}
            />
          </SettingRow>
        </CardContent>
      </Card>

      {/* Screen Selection — only show when multiple displays detected */}
      {screens.length > 1 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Monitor className="h-5 w-5" />
              Screen Selection
            </CardTitle>
            <CardDescription>
              Choose which display to capture. Defaults to your primary display.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Select
              value={selectedScreen || 'all'}
              onValueChange={handleScreenChange}
            >
              <SelectTrigger className="w-full sm:w-[280px]">
                <SelectValue placeholder="Select screen" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Primary Display</SelectItem>
                {screens.map((display) => (
                  <SelectItem key={display.id} value={display.id}>
                    {display.name} ({display.width}x{display.height}){display.primary ? ' (Primary)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
