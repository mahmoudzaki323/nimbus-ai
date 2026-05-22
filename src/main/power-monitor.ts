import { powerMonitor, BrowserWindow } from 'electron'

/**
 * Power Monitor for Nimbus
 *
 * Monitors system power state to intelligently control capture behavior:
 * - Pause capture when system is suspended/locked
 * - Resume capture when system resumes/unlocks
 * - Track idle state for activity detection
 * - Detect battery/AC power for sync scheduling
 */

export type SystemPowerState = 'active' | 'idle' | 'locked' | 'suspended'

export interface PowerMonitorCallbacks {
  onPowerStateChange: (state: SystemPowerState) => void
  onIdleStateChange: (isIdle: boolean, idleTime: number) => void
  onBatteryChange: (isOnBattery: boolean) => void
}

// Configuration
const IDLE_THRESHOLD_SECONDS = 300 // 5 minutes
const IDLE_CHECK_INTERVAL_MS = 30000 // Check every 30 seconds

let isInitialized = false
let idleCheckInterval: NodeJS.Timeout | null = null
let callbacks: PowerMonitorCallbacks | null = null
let currentPowerState: SystemPowerState = 'active'
let isOnBattery = false

/**
 * Get the main window for sending events
 */
function getMainWindow(): BrowserWindow | null {
  const windows = BrowserWindow.getAllWindows()
  return windows.length > 0 ? windows[0] : null
}

/**
 * Send power state change to renderer
 */
function notifyRenderer(channel: string, data: unknown): void {
  const mainWindow = getMainWindow()
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, data)
  }
}

/**
 * Initialize power monitor with callbacks
 */
export function initPowerMonitor(cbs: PowerMonitorCallbacks): void {
  if (isInitialized) {
    console.warn('Power monitor already initialized')
    return
  }

  callbacks = cbs
  isInitialized = true

  // Set up power event listeners
  setupPowerEventListeners()

  // Start idle checking
  startIdleChecking()

  console.log('Power monitor initialized')
}

/**
 * Set up all power-related event listeners
 */
function setupPowerEventListeners(): void {
  // System suspend (sleep)
  powerMonitor.on('suspend', () => {
    currentPowerState = 'suspended'
    callbacks?.onPowerStateChange('suspended')
    notifyRenderer('power:state-changed', { state: 'suspended' })
    console.log('System suspended')
  })

  // System resume (wake)
  powerMonitor.on('resume', () => {
    currentPowerState = 'active'
    callbacks?.onPowerStateChange('active')
    notifyRenderer('power:state-changed', { state: 'active' })
    console.log('System resumed')
  })

  // Screen lock (macOS/Windows)
  powerMonitor.on('lock-screen', () => {
    currentPowerState = 'locked'
    callbacks?.onPowerStateChange('locked')
    notifyRenderer('power:state-changed', { state: 'locked' })
    console.log('Screen locked')
  })

  // Screen unlock
  powerMonitor.on('unlock-screen', () => {
    currentPowerState = 'active'
    callbacks?.onPowerStateChange('active')
    notifyRenderer('power:state-changed', { state: 'active' })
    console.log('Screen unlocked')
  })

  // Shutdown initiated
  powerMonitor.on('shutdown', () => {
    console.log('System shutdown initiated')
    // Clean up and save state before shutdown
    stopIdleChecking()
  })

  // AC power events (macOS)
  powerMonitor.on('on-ac', () => {
    isOnBattery = false
    callbacks?.onBatteryChange(false)
    notifyRenderer('power:battery-changed', { isOnBattery: false })
    console.log('Switched to AC power')
  })

  powerMonitor.on('on-battery', () => {
    isOnBattery = true
    callbacks?.onBatteryChange(true)
    notifyRenderer('power:battery-changed', { isOnBattery: true })
    console.log('Switched to battery power')
  })
}

/**
 * Start checking for idle state
 */
function startIdleChecking(): void {
  if (idleCheckInterval) {
    clearInterval(idleCheckInterval)
  }

  let wasIdle = false

  idleCheckInterval = setInterval(() => {
    const idleTime = powerMonitor.getSystemIdleTime()
    const isIdle = idleTime >= IDLE_THRESHOLD_SECONDS

    // Only notify on state change
    if (isIdle !== wasIdle) {
      wasIdle = isIdle

      if (isIdle && currentPowerState === 'active') {
        currentPowerState = 'idle'
        callbacks?.onPowerStateChange('idle')
      } else if (!isIdle && currentPowerState === 'idle') {
        currentPowerState = 'active'
        callbacks?.onPowerStateChange('active')
      }

      callbacks?.onIdleStateChange(isIdle, idleTime)
      notifyRenderer('power:idle-changed', { isIdle, idleTime })
    }
  }, IDLE_CHECK_INTERVAL_MS)
}

/**
 * Stop idle checking
 */
function stopIdleChecking(): void {
  if (idleCheckInterval) {
    clearInterval(idleCheckInterval)
    idleCheckInterval = null
  }
}

/**
 * Clean up power monitor
 */
export function destroyPowerMonitor(): void {
  stopIdleChecking()
  isInitialized = false
  callbacks = null
  console.log('Power monitor destroyed')
}
