/**
 * Settings Store
 * Zustand store for managing user settings/preferences
 *
 * Per Product_spec.md Section 7.1 - UserSettings interface
 * and task15-order3.md requirements
 */

import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { useShallow } from 'zustand/react/shallow'
import { debug } from '@/renderer/lib/debug'

// Question mode types - controls AI question behavior via different prompts
export type QuestionMode = 'curious' | 'interactive' | 'off'

// Theme mode types
export type ThemeMode = 'system' | 'dark' | 'light'

// Data retention period options
export type RetentionPeriod = 30 | 90 | 180 | 360 | 365

// Blocked app entry
export interface BlockedApp {
  bundleId: string
  name: string
  icon?: string
}

// Settings state interface
export interface SettingsState {
  // General settings
  questionMode: QuestionMode
  theme: ThemeMode
  launchAtStartup: boolean
  showInMenubar: boolean
  startMinimized: boolean
  hasEverStartedRecording: boolean // Track if user has manually started recording at least once
  hasVisitedLibrary: boolean // Track if user has visited the library page at least once

  // Capture settings
  captureEnabled: boolean
  captureFrequency: number // seconds between periodic captures (1-10)
  captureOnClick: boolean
  captureOnKeypress: boolean
  captureOnAppSwitch: boolean
  selectedScreen: string | null // screen ID if multiple displays

  // Privacy settings
  blockedApps: BlockedApp[]
  blockedUrls: string[] // URL patterns
  retentionDays: RetentionPeriod
  errorReportingEnabled: boolean
  analyticsEnabled: boolean

  // Account settings (stored separately, synced to cloud)
  mcpApiKey: string | null
}

// Settings actions interface
interface SettingsActions {
  // General settings actions
  setQuestionMode: (mode: QuestionMode) => void
  setTheme: (theme: ThemeMode) => void
  setLaunchAtStartup: (enabled: boolean) => void
  setShowInMenubar: (enabled: boolean) => void
  setStartMinimized: (enabled: boolean) => void
  setHasEverStartedRecording: (started: boolean) => void
  setHasVisitedLibrary: (visited: boolean) => void

  // Capture settings actions
  setCaptureEnabled: (enabled: boolean) => void
  setCaptureFrequency: (seconds: number) => void
  setCaptureOnClick: (enabled: boolean) => void
  setCaptureOnKeypress: (enabled: boolean) => void
  setCaptureOnAppSwitch: (enabled: boolean) => void
  setSelectedScreen: (screenId: string | null) => void

  // Privacy settings actions
  addBlockedApp: (app: BlockedApp) => void
  removeBlockedApp: (bundleId: string) => void
  addBlockedUrl: (pattern: string) => void
  removeBlockedUrl: (pattern: string) => void
  setRetentionDays: (days: RetentionPeriod) => void
  setErrorReportingEnabled: (enabled: boolean) => void
  setAnalyticsEnabled: (enabled: boolean) => void

  // Account settings actions
  setMcpApiKey: (key: string | null) => void
  generateNewApiKey: () => Promise<string>

  // Bulk operations
  resetToDefaults: () => void
  exportSettings: () => SettingsState
}

type SettingsStore = SettingsState & SettingsActions

// Default blocked apps (must match MAIN_PROCESS_DEFAULT_APP_IDS below)
const DEFAULT_BLOCKED_APPS: BlockedApp[] = [
  // Password managers
  { bundleId: 'com.1password.1password', name: '1Password' },
  { bundleId: 'com.1password.browser-extension', name: '1Password Extension' },
  { bundleId: 'com.agilebits.onepassword7', name: '1Password 7' },
  { bundleId: 'com.lastpass.lastpass', name: 'LastPass' },
  { bundleId: 'com.lastpass.LastPass', name: 'LastPass' },
  { bundleId: 'com.bitwarden.desktop', name: 'Bitwarden' },
  { bundleId: 'com.dashlane.dashlane', name: 'Dashlane' },
  { bundleId: 'com.apple.keychainaccess', name: 'Keychain Access' },
  { bundleId: 'com.keepassx.keepassx', name: 'KeePassX' },
  { bundleId: 'org.keepassxc.keepassxc', name: 'KeePassXC' },
  { bundleId: 'com.enpass.enpass', name: 'Enpass' },
  // System security
  { bundleId: 'com.apple.systempreferences', name: 'System Settings' },
  { bundleId: 'com.apple.Passwords', name: 'Passwords' },
]

// Bundle IDs that are defaults in the main process privacy filter (not user-added)
const MAIN_PROCESS_DEFAULT_APP_IDS = new Set([
  'com.1password.1password',
  'com.1password.browser-extension',
  'com.agilebits.onepassword7',
  'com.lastpass.lastpass',
  'com.lastpass.LastPass',
  'com.bitwarden.desktop',
  'com.dashlane.dashlane',
  'com.apple.keychainaccess',
  'com.keepassx.keepassx',
  'org.keepassxc.keepassxc',
  'com.enpass.enpass',
  'com.apple.systempreferences',
  'com.apple.Passwords',
])

// Default blocked URL patterns (must match main process DEFAULT_BLOCKED_URL_PATTERNS)
export const DEFAULT_BLOCKED_URLS: string[] = [
  // Banking & Financial
  '*.bank.*',
  '*.banking.*',
  '*online*banking*',
  '*.chase.com',
  '*.wellsfargo.com',
  '*.bankofamerica.com',
  '*.citi.com',
  '*.capitalone.com',
  '*.usbank.com',
  '*.schwab.com',
  '*.fidelity.com',
  '*.vanguard.com',
  // Crypto
  '*.coinbase.com',
  '*.binance.com',
  '*.kraken.com',
  '*.crypto.com',
  '*.gemini.com',
  // Healthcare
  '*.myhealth.*',
  '*patient*portal*',
  '*.epic.com',
  '*.mychart.*',
  '*.healthvault.*',
  // Finance / Tax
  '*.mint.com',
  '*.personalcapital.com',
  '*.wealthfront.com',
  '*.betterment.com',
  '*.turbotax.*',
  '*.hrblock.*',
  '*.irs.gov',
  // Password managers (web vaults)
  '*vault.bitwarden.com',
  '*my.1password.com',
  '*lastpass.com',
  // Authentication pages
  '*accounts.google.com/signin*',
  '*login.microsoftonline.com*',
  '*appleid.apple.com*',
]

const MAIN_PROCESS_DEFAULT_URL_PATTERNS = new Set(DEFAULT_BLOCKED_URLS)

// Default settings
const DEFAULT_SETTINGS: SettingsState = {
  // General
  questionMode: 'curious',
  theme: 'system',
  launchAtStartup: true,
  showInMenubar: true,
  startMinimized: true,
  hasEverStartedRecording: false,
  hasVisitedLibrary: false,

  // Capture
  captureEnabled: true,
  captureFrequency: 5, // 5 seconds default
  captureOnClick: true,
  captureOnKeypress: true,
  captureOnAppSwitch: true,
  selectedScreen: null,

  // Privacy
  blockedApps: DEFAULT_BLOCKED_APPS,
  blockedUrls: DEFAULT_BLOCKED_URLS,
  retentionDays: 360,
  errorReportingEnabled: true,
  analyticsEnabled: true,

  // Account
  mcpApiKey: null,
}

function persistQuestionModeToMain(mode: QuestionMode): void {
  if (typeof window === 'undefined') {
    return
  }
  if (!window.api?.storage?.updateSettings) {
    return
  }

  void window.api.storage.updateSettings({ question_mode: mode }).catch((error) => {
    console.error('[SettingsStore] Failed to persist question mode:', error)
  })
}

let hasHydratedFromMain = false
let isHydratingFromMain = false
let hydrationRetryTimer: ReturnType<typeof setTimeout> | null = null
const HYDRATION_RETRY_MS = 3000

function scheduleHydrationRetry(): void {
  if (hasHydratedFromMain || hydrationRetryTimer !== null) {
    return
  }

  hydrationRetryTimer = setTimeout(() => {
    hydrationRetryTimer = null
    void hydrateSettingsFromMain()
  }, HYDRATION_RETRY_MS)
}

async function hydrateSettingsFromMain(): Promise<void> {
  if (hasHydratedFromMain || isHydratingFromMain) {
    return
  }

  if (typeof window === 'undefined') {
    return
  }
  if (!window.api?.storage?.getSettings) {
    scheduleHydrationRetry()
    return
  }

  isHydratingFromMain = true
  try {
    const localSettings = await window.api.storage.getSettings()

    // Hydrate question mode
    const mode = localSettings.question_mode
    if (
      (mode === 'curious' || mode === 'interactive' || mode === 'off') &&
      useSettingsStore.getState().questionMode !== mode
    ) {
      useSettingsStore.setState({ questionMode: mode })
    }

    // Hydrate error reporting preference
    const errorReporting = localSettings.error_reporting_enabled
    if (errorReporting !== undefined && useSettingsStore.getState().errorReportingEnabled !== errorReporting) {
      useSettingsStore.setState({ errorReportingEnabled: errorReporting })
    }

    // Hydrate analytics preference
    const analyticsEnabled = localSettings.analytics_enabled
    if (analyticsEnabled !== undefined && useSettingsStore.getState().analyticsEnabled !== analyticsEnabled) {
      useSettingsStore.setState({ analyticsEnabled })
    }

    // Hydrate retention days from SQLite cleanup_after_days
    const cleanupDays = localSettings.cleanup_after_days
    if (cleanupDays && [30, 90, 180, 360, 365].includes(cleanupDays)) {
      const currentRetention = useSettingsStore.getState().retentionDays
      if (currentRetention !== cleanupDays) {
        useSettingsStore.setState({ retentionDays: cleanupDays as RetentionPeriod })
      }
    }

    hasHydratedFromMain = true
  } catch (error) {
    console.error('[SettingsStore] Failed to hydrate settings from main:', error)
    scheduleHydrationRetry()
  } finally {
    isHydratingFromMain = false
  }
}

// Create the settings store with persistence
export const useSettingsStore = create<SettingsStore>()(
  persist(
    (set, get) => ({
      // Initial state
      ...DEFAULT_SETTINGS,

      // General settings actions
      setQuestionMode: (mode) => {
        set({ questionMode: mode })
        persistQuestionModeToMain(mode)
      },
      setTheme: (theme) => set({ theme: theme }),
      setLaunchAtStartup: (enabled) => set({ launchAtStartup: enabled }),
      setShowInMenubar: (enabled) => set({ showInMenubar: enabled }),
      setStartMinimized: (enabled) => set({ startMinimized: enabled }),
      setHasEverStartedRecording: (started) => set({ hasEverStartedRecording: started }),
      setHasVisitedLibrary: (visited) => set({ hasVisitedLibrary: visited }),

      // Capture settings actions
      setCaptureEnabled: (enabled) => set({ captureEnabled: enabled }),
      setCaptureFrequency: (seconds) =>
        set({ captureFrequency: Math.min(10, Math.max(1, seconds)) }),
      setCaptureOnClick: (enabled) => set({ captureOnClick: enabled }),
      setCaptureOnKeypress: (enabled) => set({ captureOnKeypress: enabled }),
      setCaptureOnAppSwitch: (enabled) => set({ captureOnAppSwitch: enabled }),
      setSelectedScreen: (screenId) => set({ selectedScreen: screenId }),

      // Privacy settings actions
      addBlockedApp: (app) =>
        set((state) => {
          // Avoid duplicates
          if (state.blockedApps.some((a) => a.bundleId === app.bundleId)) {
            return state
          }
          return { blockedApps: [...state.blockedApps, app] }
        }),
      removeBlockedApp: (bundleId) =>
        set((state) => ({
          blockedApps: state.blockedApps.filter((a) => a.bundleId !== bundleId),
        })),
      addBlockedUrl: (pattern) =>
        set((state) => {
          // Avoid duplicates
          if (state.blockedUrls.includes(pattern)) {
            return state
          }
          return { blockedUrls: [...state.blockedUrls, pattern] }
        }),
      removeBlockedUrl: (pattern) =>
        set((state) => ({
          blockedUrls: state.blockedUrls.filter((u) => u !== pattern),
        })),
      setRetentionDays: (days) => set({ retentionDays: days }),
      setErrorReportingEnabled: (enabled) => {
        set({ errorReportingEnabled: enabled })
        if (window.api?.storage?.updateSettings) {
          void window.api.storage.updateSettings({ error_reporting_enabled: enabled }).catch((error) => {
            console.error('[SettingsStore] Failed to persist error_reporting_enabled:', error)
          })
        }
      },
      setAnalyticsEnabled: (enabled) => {
        set({ analyticsEnabled: enabled })
        if (window.api?.storage?.updateSettings) {
          void window.api.storage.updateSettings({ analytics_enabled: enabled }).catch((error) => {
            console.error('[SettingsStore] Failed to persist analytics_enabled:', error)
          })
        }
      },

      // Account settings actions
      setMcpApiKey: (key) => set({ mcpApiKey: key }),
      generateNewApiKey: async () => {
        const result = await window.api.apiKeys.generate()
        if (!result.success || !result.key) {
          throw new Error(result.error || 'Failed to generate API key')
        }
        set({ mcpApiKey: result.key })
        return result.key
      },

      // Bulk operations
      resetToDefaults: () => set(DEFAULT_SETTINGS),
      exportSettings: () => {
        const state = get()
        // Return only the settings state, not the actions
        return {
          questionMode: state.questionMode,
          theme: state.theme,
          launchAtStartup: state.launchAtStartup,
          showInMenubar: state.showInMenubar,
          startMinimized: state.startMinimized,
          hasEverStartedRecording: state.hasEverStartedRecording,
          hasVisitedLibrary: state.hasVisitedLibrary,
          captureEnabled: state.captureEnabled,
          captureFrequency: state.captureFrequency,
          captureOnClick: state.captureOnClick,
          captureOnKeypress: state.captureOnKeypress,
          captureOnAppSwitch: state.captureOnAppSwitch,
          selectedScreen: state.selectedScreen,
          blockedApps: state.blockedApps,
          blockedUrls: state.blockedUrls,
          retentionDays: state.retentionDays,
          errorReportingEnabled: state.errorReportingEnabled,
          analyticsEnabled: state.analyticsEnabled,
          mcpApiKey: state.mcpApiKey,
        }
      },
    }),
    {
      name: 'nimbus-settings',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { mcpApiKey, ...rest } = state
        return rest
      },
    }
  )
)

async function hydrateBlocklistsFromMain(): Promise<void> {
  if (typeof window === 'undefined') {
    return
  }
  if (!window.api?.captureEngine?.getBlockedApps || !window.api?.captureEngine?.getBlockedUrls) {
    return
  }

  try {
    const [allAppsRaw, allUrlsRaw] = await Promise.all([
      window.api.captureEngine.getBlockedApps(),
      window.api.captureEngine.getBlockedUrls(),
    ])

    const allApps = allAppsRaw as unknown as string[]
    const allUrls = allUrlsRaw as unknown as string[]

    if (!Array.isArray(allApps) || !Array.isArray(allUrls)) {
      return
    }

    // Filter out default apps — remaining are user-added
    const userAppIds = allApps.filter((id) => !MAIN_PROCESS_DEFAULT_APP_IDS.has(id))
    // Filter out default URL patterns — remaining are user-added
    const userUrls = allUrls.filter((p) => !MAIN_PROCESS_DEFAULT_URL_PATTERNS.has(p))

    if (userAppIds.length > 0 || userUrls.length > 0) {
      const currentState = useSettingsStore.getState()

      // Merge user apps from main process into the store (keep renderer defaults + add user ones)
      const existingBundleIds = new Set(currentState.blockedApps.map((a) => a.bundleId))
      const newApps = userAppIds
        .filter((id: string) => !existingBundleIds.has(id))
        .map((id: string) => ({ bundleId: id, name: id }))

      // Merge user URLs from main process into the store
      const existingUrls = new Set(currentState.blockedUrls)
      const newUrls = userUrls.filter((p: string) => !existingUrls.has(p))

      if (newApps.length > 0 || newUrls.length > 0) {
        useSettingsStore.setState({
          blockedApps: [...currentState.blockedApps, ...newApps],
          blockedUrls: [...currentState.blockedUrls, ...newUrls],
        })
        debug.log(
          `[SettingsStore] Hydrated blocklists: ${newApps.length} apps, ${newUrls.length} URLs from main process`
        )
      }
    }
  } catch (error) {
    console.error('[SettingsStore] Failed to hydrate blocklists from main:', error)
  }
}

if (typeof window !== 'undefined') {
  void hydrateSettingsFromMain()
  void hydrateBlocklistsFromMain()
}

// Selector hooks for optimized re-renders (using useShallow to prevent infinite loops)
export const useGeneralSettings = () =>
  useSettingsStore(
    useShallow((state) => ({
      questionMode: state.questionMode,
      theme: state.theme,
      launchAtStartup: state.launchAtStartup,
      showInMenubar: state.showInMenubar,
      startMinimized: state.startMinimized,
      hasEverStartedRecording: state.hasEverStartedRecording,
      setQuestionMode: state.setQuestionMode,
      setTheme: state.setTheme,
      setLaunchAtStartup: state.setLaunchAtStartup,
      setShowInMenubar: state.setShowInMenubar,
      setStartMinimized: state.setStartMinimized,
      setHasEverStartedRecording: state.setHasEverStartedRecording,
    }))
  )

export const useCaptureSettings = () =>
  useSettingsStore(
    useShallow((state) => ({
      captureFrequency: state.captureFrequency,
      captureOnClick: state.captureOnClick,
      captureOnKeypress: state.captureOnKeypress,
      captureOnAppSwitch: state.captureOnAppSwitch,
      selectedScreen: state.selectedScreen,
      setCaptureFrequency: state.setCaptureFrequency,
      setCaptureOnClick: state.setCaptureOnClick,
      setCaptureOnKeypress: state.setCaptureOnKeypress,
      setCaptureOnAppSwitch: state.setCaptureOnAppSwitch,
      setSelectedScreen: state.setSelectedScreen,
    }))
  )

export const usePrivacySettings = () =>
  useSettingsStore(
    useShallow((state) => ({
      blockedApps: state.blockedApps,
      blockedUrls: state.blockedUrls,
      retentionDays: state.retentionDays,
      errorReportingEnabled: state.errorReportingEnabled,
      addBlockedApp: state.addBlockedApp,
      removeBlockedApp: state.removeBlockedApp,
      addBlockedUrl: state.addBlockedUrl,
      removeBlockedUrl: state.removeBlockedUrl,
      setRetentionDays: state.setRetentionDays,
      setErrorReportingEnabled: state.setErrorReportingEnabled,
      analyticsEnabled: state.analyticsEnabled,
      setAnalyticsEnabled: state.setAnalyticsEnabled,
    }))
  )

export const useRecordingStartedFlag = () =>
  useSettingsStore(
    useShallow((state) => ({
      hasEverStartedRecording: state.hasEverStartedRecording,
      setHasEverStartedRecording: state.setHasEverStartedRecording,
    }))
  )

export const useLibraryVisitedFlag = () =>
  useSettingsStore(
    useShallow((state) => ({
      hasVisitedLibrary: state.hasVisitedLibrary,
      setHasVisitedLibrary: state.setHasVisitedLibrary,
    }))
  )
