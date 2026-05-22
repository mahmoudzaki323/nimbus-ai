/**
 * Capture Engine Types
 *
 * Type definitions for the screen capture engine that handles
 * continuous screenshot capture, event detection, and context extraction.
 */

/**
 * Types of events that can trigger a capture
 */
export type TriggerType =
  | 'click'
  | 'keypress'
  | 'app_switch'
  | 'url_change'
  | 'periodic'
  | 'manual'

/**
 * Keyboard modifier keys state
 */
export interface ModifierKeys {
  shift: boolean
  control: boolean
  alt: boolean
  meta: boolean // Command on macOS, Windows key on Windows
}

/**
 * Mouse position coordinates
 */
export interface MousePosition {
  x: number
  y: number
}

/**
 * Active application information
 */
export interface ActiveApp {
  bundle_id: string | null
  name: string
  window_title: string
  pid?: number
}

/**
 * Screen dimensions and scale
 */
export interface ScreenDimensions {
  width: number
  height: number
  scale: number // DPI scale factor (e.g., 2 for Retina)
}

/**
 * Display information
 */
export interface DisplayInfo {
  id: number
  bounds: {
    x: number
    y: number
    width: number
    height: number
  }
  scaleFactor: number
  isPrimary: boolean
}

/**
 * Raw capture data before storage
 */
export interface RawCapture {
  timestamp: number
  screenshot: Buffer
  triggerType: TriggerType
  activeApp: ActiveApp
  activeUrl: string | null
  mousePosition: MousePosition | null
  modifierKeys: ModifierKeys
  screenDimensions: ScreenDimensions
  displayId?: number
}

/**
 * Capture metadata without the screenshot buffer
 */
export interface CaptureMetadata {
  timestamp: number
  triggerType: TriggerType
  activeApp: ActiveApp
  activeUrl: string | null
  mousePosition: MousePosition | null
  modifierKeys: ModifierKeys
  screenDimensions: ScreenDimensions
  displayId?: number
}

/**
 * Event from uiohook-napi for keyboard events
 */
export interface KeyboardEvent {
  keycode: number
  rawcode: number
  shiftKey: boolean
  ctrlKey: boolean
  altKey: boolean
  metaKey: boolean
}

/**
 * Event from uiohook-napi for mouse events
 */
export interface MouseEvent {
  button: number
  clicks: number
  x: number
  y: number
}

/**
 * Wheel event from uiohook-napi
 */
export interface WheelEvent {
  clicks: number
  x: number
  y: number
  type: 'horizontal' | 'vertical'
  amount: number
  rotation: number
}

/**
 * Capture engine configuration
 */
export interface CaptureConfig {
  // Capture intervals
  periodicIntervalMs: number // Default: 3000 (3 seconds)
  inactivityThresholdMs: number // Default: 120000 (2 minutes)

  // Display settings
  captureAllDisplays: boolean
  primaryDisplayOnly: boolean
  selectedDisplayId: number | null // Specific display ID from Electron screen.getAllDisplays()

  // Compression settings
  compressionQuality: number // 0-100
  maxWidth: number // Max screenshot width
  format: 'webp' | 'png' | 'jpeg'

  // Event triggers
  captureOnClick: boolean
  captureOnKeypress: boolean
  captureOnAppSwitch: boolean
  captureOnUrlChange: boolean
  captureOnPeriodic: boolean

  // Debouncing
  keypressDebounceMs: number // Default: 500
  clickDebounceMs: number // Default: 100

  // Deduplication
  enableDeduplication: boolean
  deduplicationThreshold: number // 0-1 similarity threshold

  // Privacy
  blockedApps: string[] // Bundle IDs
  blockedUrls: string[] // URL patterns
  skipPasswordManagers: boolean
  skipPrivateBrowsing: boolean
}

/**
 * Default capture configuration
 */
export const DEFAULT_CAPTURE_CONFIG: CaptureConfig = {
  periodicIntervalMs: 3000,
  inactivityThresholdMs: 120000,

  captureAllDisplays: false,
  primaryDisplayOnly: true,
  selectedDisplayId: null,

  compressionQuality: 80,
  maxWidth: 1920,
  format: 'webp',

  captureOnClick: true,
  captureOnKeypress: true,
  captureOnAppSwitch: true,
  captureOnUrlChange: true,
  captureOnPeriodic: true,

  keypressDebounceMs: 3000,
  clickDebounceMs: 100,

  enableDeduplication: true,
  deduplicationThreshold: 0.95,

  blockedApps: [],
  blockedUrls: [],
  skipPasswordManagers: true,
  skipPrivateBrowsing: true
}

/**
 * Default list of blocked apps (password managers, sensitive apps)
 */
export const DEFAULT_BLOCKED_APPS: string[] = [
  // Password managers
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

  // System security
  'com.apple.systempreferences', // When on Security pane
  'com.apple.Passwords'
]

/**
 * Default blocked URL patterns
 */
export const DEFAULT_BLOCKED_URL_PATTERNS: string[] = [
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

/**
 * Browser bundle IDs for URL extraction
 */
export const BROWSER_BUNDLE_IDS: { [key: string]: string } = {
  safari: 'com.apple.Safari',
  chrome: 'com.google.Chrome',
  firefox: 'org.mozilla.firefox',
  edge: 'com.microsoft.edgemac',
  brave: 'com.brave.Browser',
  arc: 'company.thebrowser.Browser',
  opera: 'com.operasoftware.Opera'
}

/**
 * Capture engine state
 */
export type CaptureEngineState = 'stopped' | 'recording' | 'paused'

/**
 * Capture statistics
 */
export interface CaptureStatistics {
  totalCaptures: number
  capturesThisSession: number
  capturesPerHour: number
  lastCaptureTime: number | null
  triggerBreakdown: {
    click: number
    keypress: number
    app_switch: number
    url_change: number
    periodic: number
    manual: number
  }
  duplicatesSkipped: number
  privacyBlockedCount: number
}

/**
 * Activity state for activity detection
 */
export interface ActivityState {
  lastActivityTime: number
  isActive: boolean
  lastInputType: 'keyboard' | 'mouse' | null
}

/**
 * Frame hash for deduplication
 */
export interface FrameHash {
  hash: string
  timestamp: number
}

/**
 * Capture engine callbacks
 */
export interface CaptureEngineCallbacks {
  onCapture?: (capture: RawCapture) => void
  onCaptureError?: (error: Error) => void
  onStateChange?: (state: CaptureEngineState) => void
  onStatisticsUpdate?: (stats: CaptureStatistics) => void
  onPrivacyBlock?: (app: ActiveApp) => void
}

/**
 * AppleScript result for URL extraction
 */
export interface AppleScriptResult {
  url?: string
  title?: string
  isPrivate?: boolean
  error?: string
}
