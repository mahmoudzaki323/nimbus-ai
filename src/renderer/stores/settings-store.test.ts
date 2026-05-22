import { describe, it, expect, beforeEach } from 'vitest'
import { useSettingsStore } from './settings-store'

describe('Settings Store', () => {
  beforeEach(() => {
    // Reset to defaults before each test
    useSettingsStore.getState().resetToDefaults()
  })

  describe('default state', () => {
    it('has correct default general settings', () => {
      const state = useSettingsStore.getState()
      expect(state.questionMode).toBe('curious')
      expect(state.theme).toBe('system')
      expect(state.launchAtStartup).toBe(true)
      expect(state.showInMenubar).toBe(true)
      expect(state.startMinimized).toBe(true)
      expect(state.hasEverStartedRecording).toBe(false)
    })

    it('has correct default capture settings', () => {
      const state = useSettingsStore.getState()
      expect(state.captureEnabled).toBe(true)
      expect(state.captureFrequency).toBe(5)
      expect(state.captureOnClick).toBe(true)
      expect(state.captureOnKeypress).toBe(true)
      expect(state.captureOnAppSwitch).toBe(true)
      expect(state.selectedScreen).toBeNull()
    })

    it('has correct default privacy settings', () => {
      const state = useSettingsStore.getState()
      expect(state.blockedApps).toHaveLength(13) // All default blocked apps (password managers + system security)
      expect(state.blockedUrls).toHaveLength(35) // All default blocked URL patterns
      expect(state.retentionDays).toBe(360)
      expect(state.errorReportingEnabled).toBe(true)
      expect(state.analyticsEnabled).toBe(true)
    })
  })

  describe('general settings actions', () => {
    it('sets question mode', () => {
      useSettingsStore.getState().setQuestionMode('interactive')
      expect(useSettingsStore.getState().questionMode).toBe('interactive')
    })

    it('sets theme', () => {
      useSettingsStore.getState().setTheme('dark')
      expect(useSettingsStore.getState().theme).toBe('dark')
    })

    it('sets launch at startup', () => {
      useSettingsStore.getState().setLaunchAtStartup(false)
      expect(useSettingsStore.getState().launchAtStartup).toBe(false)
    })

    it('sets has ever started recording', () => {
      useSettingsStore.getState().setHasEverStartedRecording(true)
      expect(useSettingsStore.getState().hasEverStartedRecording).toBe(true)
    })
  })

  describe('capture settings actions', () => {
    it('sets capture frequency', () => {
      useSettingsStore.getState().setCaptureFrequency(3)
      expect(useSettingsStore.getState().captureFrequency).toBe(3)
    })

    it('clamps capture frequency to minimum of 1', () => {
      useSettingsStore.getState().setCaptureFrequency(0)
      expect(useSettingsStore.getState().captureFrequency).toBe(1)
    })

    it('clamps capture frequency to maximum of 10', () => {
      useSettingsStore.getState().setCaptureFrequency(15)
      expect(useSettingsStore.getState().captureFrequency).toBe(10)
    })

    it('sets capture on click', () => {
      useSettingsStore.getState().setCaptureOnClick(false)
      expect(useSettingsStore.getState().captureOnClick).toBe(false)
    })

    it('sets capture on keypress', () => {
      useSettingsStore.getState().setCaptureOnKeypress(false)
      expect(useSettingsStore.getState().captureOnKeypress).toBe(false)
    })

    it('sets capture on app switch', () => {
      useSettingsStore.getState().setCaptureOnAppSwitch(false)
      expect(useSettingsStore.getState().captureOnAppSwitch).toBe(false)
    })

    it('sets selected screen', () => {
      useSettingsStore.getState().setSelectedScreen('display-2')
      expect(useSettingsStore.getState().selectedScreen).toBe('display-2')
    })
  })

  describe('privacy settings actions', () => {
    it('adds a blocked app', () => {
      const initialCount = useSettingsStore.getState().blockedApps.length
      useSettingsStore.getState().addBlockedApp({
        bundleId: 'com.test.app',
        name: 'Test App',
      })
      expect(useSettingsStore.getState().blockedApps).toHaveLength(initialCount + 1)
      expect(useSettingsStore.getState().blockedApps.find((a) => a.bundleId === 'com.test.app')).toBeDefined()
    })

    it('prevents duplicate blocked apps', () => {
      const existing = useSettingsStore.getState().blockedApps[0]
      const initialCount = useSettingsStore.getState().blockedApps.length
      useSettingsStore.getState().addBlockedApp(existing)
      expect(useSettingsStore.getState().blockedApps).toHaveLength(initialCount)
    })

    it('removes a blocked app', () => {
      const initialCount = useSettingsStore.getState().blockedApps.length
      const firstApp = useSettingsStore.getState().blockedApps[0]
      useSettingsStore.getState().removeBlockedApp(firstApp.bundleId)
      expect(useSettingsStore.getState().blockedApps).toHaveLength(initialCount - 1)
    })

    it('adds a blocked URL', () => {
      useSettingsStore.getState().addBlockedUrl('*.example.com')
      expect(useSettingsStore.getState().blockedUrls).toContain('*.example.com')
    })

    it('prevents duplicate blocked URLs', () => {
      useSettingsStore.getState().addBlockedUrl('*.example.com')
      useSettingsStore.getState().addBlockedUrl('*.example.com')
      expect(useSettingsStore.getState().blockedUrls.filter((u) => u === '*.example.com')).toHaveLength(1)
    })

    it('removes a blocked URL', () => {
      useSettingsStore.getState().addBlockedUrl('*.example.com')
      useSettingsStore.getState().removeBlockedUrl('*.example.com')
      expect(useSettingsStore.getState().blockedUrls).not.toContain('*.example.com')
    })

    it('sets retention days', () => {
      useSettingsStore.getState().setRetentionDays(365)
      expect(useSettingsStore.getState().retentionDays).toBe(365)
    })

  })

  describe('bulk operations', () => {
    it('resets to defaults', () => {
      // Change several settings
      useSettingsStore.getState().setCaptureFrequency(1)
      useSettingsStore.getState().setQuestionMode('interactive')

      // Reset
      useSettingsStore.getState().resetToDefaults()

      const state = useSettingsStore.getState()
      expect(state.captureFrequency).toBe(5)
      expect(state.questionMode).toBe('curious')
    })

    it('exports settings without actions', () => {
      const exported = useSettingsStore.getState().exportSettings()
      expect(exported.captureFrequency).toBe(5)
      expect(exported.questionMode).toBe('curious')
      // Verify no actions are exported
      expect(typeof (exported as Record<string, unknown>).setCaptureFrequency).toBe('undefined')
    })
  })
})
