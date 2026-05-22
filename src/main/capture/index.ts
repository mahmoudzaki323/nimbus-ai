/**
 * Capture Engine Module
 *
 * Exports all capture engine functionality for use in the main process.
 */

// Types
export * from './types'

// Screen capture
export {
  captureScreen,
  captureAllDisplays,
  getAllDisplays,
  getPrimaryDisplay,
  getScreenDimensions,
  calculateFrameHash,
  isFrameDuplicate,
  clearHashCache,
  getScreenCaptureStats
} from './screen-capture'

// Event detection
export {
  startEventDetection,
  stopEventDetection,
  isEventDetectionRunning,
  setClickCallback,
  setKeypressCallback,
  setActivityCallback,
  getModifierKeys,
  getMousePosition,
  getActivityState,
  isUserActive,
  resetActivityTimer,
  getEventDetectorStats
} from './event-detector'

// Active window detection
export {
  getActiveWindow,
  getActiveWindowSync,
  isBrowser,
  getBrowserType,
  startWindowPolling,
  stopWindowPolling,
  isWindowPollingActive,
  setAppSwitchCallback,
  getPreviousActiveApp,
  refreshActiveWindow,
  isAppActive,
  waitForApp,
  getActiveWindowStats
} from './active-window'

// URL tracking
export {
  getUrlForBrowser,
  startUrlPolling,
  stopUrlPolling,
  isUrlPollingActive,
  setUrlChangeCallback,
  getCurrentUrl,
  clearUrlCache,
  isPrivateBrowsingUrl,
  extractDomain,
  urlMatchesPattern,
  urlMatchesAnyPattern,
  getUrlTrackerStats
} from './url-tracker'

// Privacy filter
export {
  checkPrivacy,
  isAppAllowed,
  updatePrivacyConfig,
  addBlockedApp,
  removeBlockedApp,
  addBlockedUrl,
  removeBlockedUrl,
  getPrivacyConfig,
  getAllBlockedApps,
  getAllBlockedUrls,
  getPrivacyStats,
  resetPrivacyStats,
  initFromCaptureConfig
} from './privacy-filter'

// Capture engine
export {
  initCaptureEngine,
  startCaptureEngine,
  stopCaptureEngine,
  pauseCaptureEngine,
  resumeCaptureEngine,
  triggerManualCapture,
  getCaptureEngineState,
  getCaptureStatistics,
  getCaptureConfig,
  updateCaptureConfig,
  setCaptureCallbacks,
  isCaptureEngineRunning,
  isCaptureEngineRecording,
  getCaptureEngineStatus,
  resetCaptureStatistics,
  setActiveTaskSessionId,
  getActiveTaskSessionId
} from './engine'

// IPC handlers
export {
  registerCaptureIpcHandlers,
  unregisterCaptureIpcHandlers,
  areCaptureIpcHandlersRegistered,
  setMainWindowForCapture,
  CAPTURE_IPC_CHANNELS
} from './ipc'
