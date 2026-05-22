/**
 * GeneralSettings Component
 * General tab content for settings page
 *
 * Per question-mode-refactor spec:
 * - Question mode selector (curious/interactive/off)
 * - Launch at startup toggle
 * - Show in menubar toggle
 * - Keyboard shortcuts reference
 */

import * as SelectPrimitive from '@radix-ui/react-select'
import { Check, Keyboard, Monitor, Moon, Sun } from 'lucide-react'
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
  SelectTrigger,
  SelectValue,
} from '@/renderer/components/ui/select'
import { SettingRow } from './SettingRow'
import { useGeneralSettings, type ThemeMode } from '@/renderer/stores/settings-store'
import type { QuestionMode } from '@/types/database'
import { toast } from 'sonner'

const QUESTION_MODE_OPTIONS: { value: QuestionMode; label: string; description: string }[] = [
  { value: 'off', label: 'Off', description: 'Questions disabled - AI infers everything' },
  { value: 'curious', label: 'Curious', description: 'Asks when genuinely confused after observing' },
  { value: 'interactive', label: 'Interactive', description: 'More willing to ask for clarification' },
]

const THEME_OPTIONS: { value: ThemeMode; label: string; icon: typeof Monitor }[] = [
  { value: 'system', label: 'System', icon: Monitor },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'light', label: 'Light', icon: Sun },
]

const KEYBOARD_SHORTCUTS = [
  { key: '⌘K', description: 'Open command palette' },
  { key: '⌘,', description: 'Open settings' },
  { key: '⌘D', description: 'Open dashboard (from tray)' },
  { key: '⌘⇧R', description: 'Toggle recording (from tray)' },
  { key: '⌘1', description: 'Go to Dashboard' },
  { key: '⌘2', description: 'Go to Workflows' },
  { key: '⌘3', description: 'Go to Search' },
  { key: 'Escape', description: 'Close modal/panel' },
]

export function GeneralSettings() {
  const {
    questionMode,
    theme,
    launchAtStartup,
    showInMenubar,
    startMinimized,
    setQuestionMode,
    setTheme,
    setLaunchAtStartup,
    setShowInMenubar,
    setStartMinimized,
  } = useGeneralSettings()

  const handleQuestionModeChange = (value: QuestionMode) => {
    setQuestionMode(value)
    const option = QUESTION_MODE_OPTIONS.find((o) => o.value === value)
    toast.success(`Question mode set to ${option?.label}`)
  }

  const handleToggleChange = (
    setting: 'launchAtStartup' | 'showInMenubar' | 'startMinimized',
    value: boolean
  ) => {
    switch (setting) {
      case 'launchAtStartup':
        setLaunchAtStartup(value)
        toast.success(value ? 'Will launch at startup' : 'Will not launch at startup')
        break
      case 'showInMenubar':
        setShowInMenubar(value)
        toast.success(value ? 'Showing in menu bar' : 'Hidden from menu bar')
        break
      case 'startMinimized':
        setStartMinimized(value)
        toast.success(value ? 'Will start minimized' : 'Will start with window open')
        break
    }
  }

  const handleThemeChange = (value: ThemeMode) => {
    setTheme(value)
    const themeLabel = THEME_OPTIONS.find((o) => o.value === value)?.label
    toast.success(`Theme set to ${themeLabel}`)
  }

  return (
    <div className="space-y-6">
      {/* Question Mode */}
      <Card>
        <CardHeader>
          <CardTitle>Question Mode</CardTitle>
          <CardDescription>
            Control how the AI asks questions to understand your workflows.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Select value={questionMode} onValueChange={handleQuestionModeChange}>
            <SelectTrigger className="w-full sm:w-[280px]">
              <SelectValue placeholder="Select mode" />
            </SelectTrigger>
            <SelectContent>
              {QUESTION_MODE_OPTIONS.map((option) => (
                <SelectPrimitive.Item
                  key={option.value}
                  value={option.value}
                  className="relative flex w-full cursor-default select-none items-center rounded-sm py-1.5 pl-2 pr-8 text-sm outline-none focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50"
                >
                  <span className="absolute right-2 flex h-3.5 w-3.5 items-center justify-center">
                    <SelectPrimitive.ItemIndicator>
                      <Check className="h-4 w-4" />
                    </SelectPrimitive.ItemIndicator>
                  </span>
                  <div className="flex flex-col">
                    <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
                    <span className="text-xs text-muted-foreground">{option.description}</span>
                  </div>
                </SelectPrimitive.Item>
              ))}
            </SelectContent>
          </Select>

          <p className="mt-3 text-sm text-muted-foreground">
            {QUESTION_MODE_OPTIONS.find((o) => o.value === questionMode)?.description}
          </p>
        </CardContent>
      </Card>

      {/* Appearance */}
      <Card>
        <CardHeader>
          <CardTitle>Appearance</CardTitle>
          <CardDescription>
            Customize the look and feel of the application.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            <label className="text-sm font-medium">Theme</label>
            <div className="flex gap-2">
              {THEME_OPTIONS.map((option) => {
                const Icon = option.icon
                return (
                  <button
                    key={option.value}
                    onClick={() => handleThemeChange(option.value)}
                    className={`flex items-center gap-2 px-4 py-2 rounded-lg border transition-colors ${theme === option.value
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'border-border hover:bg-muted'
                      }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span className="text-sm font-medium">{option.label}</span>
                  </button>
                )
              })}
            </div>
            <p className="text-sm text-muted-foreground">
              {theme === 'system'
                ? 'Follows your system appearance settings'
                : theme === 'dark'
                  ? 'Always use dark mode'
                  : 'Always use light mode'}
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Startup Behavior */}
      <Card>
        <CardHeader>
          <CardTitle>Startup Behavior</CardTitle>
          <CardDescription>
            Control how Nimbus starts and appears on your system.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-0 divide-y divide-border">
          <SettingRow
            label="Launch at startup"
            description="Automatically start Nimbus when you log in to your computer"
            htmlFor="launch-at-startup"
          >
            <Switch
              id="launch-at-startup"
              checked={launchAtStartup}
              onCheckedChange={(checked) => handleToggleChange('launchAtStartup', checked)}
            />
          </SettingRow>

          <SettingRow
            label="Start minimized"
            description="Start Nimbus in the background without opening the main window"
            htmlFor="start-minimized"
          >
            <Switch
              id="start-minimized"
              checked={startMinimized}
              onCheckedChange={(checked) => handleToggleChange('startMinimized', checked)}
            />
          </SettingRow>

          <SettingRow
            label="Show in menu bar"
            description="Display Nimbus icon in the menu bar for quick access"
            htmlFor="show-in-menubar"
          >
            <Switch
              id="show-in-menubar"
              checked={showInMenubar}
              onCheckedChange={(checked) => handleToggleChange('showInMenubar', checked)}
            />
          </SettingRow>
        </CardContent>
      </Card>

      {/* Keyboard Shortcuts */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Keyboard className="h-5 w-5" />
            Keyboard Shortcuts
          </CardTitle>
          <CardDescription>
            Quick access to common actions. These shortcuts work globally.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-2 sm:grid-cols-2">
            {KEYBOARD_SHORTCUTS.map((shortcut, index) => (
              <div key={index} className="flex items-center justify-between rounded-lg border border-border p-3">
                <span className="text-sm text-muted-foreground">{shortcut.description}</span>
                <kbd className="rounded bg-muted px-2 py-1 font-mono text-xs">
                  {shortcut.key}
                </kbd>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
