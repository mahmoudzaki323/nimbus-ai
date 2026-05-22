import '@testing-library/jest-dom'

// Mock framer-motion to avoid animation issues in tests
vi.mock('framer-motion', () => ({
  motion: new Proxy(
    {},
    {
      get: (_target, prop) => {
        // Return a forwardRef component for any HTML element (motion.div, motion.span, etc.)
        return vi.fn().mockImplementation(
          ({ children, variants, initial, animate, exit, transition, whileHover, whileTap, layout, ...props }: Record<string, unknown>) => {
            // Filter out framer-motion-specific props, pass the rest to the DOM element
            void variants
            void initial
            void animate
            void exit
            void transition
            void whileHover
            void whileTap
            void layout
            const React = require('react')
            return React.createElement(prop as string, props, children)
          }
        )
      },
    }
  ),
  AnimatePresence: ({ children }: { children: React.ReactNode }) => children,
  useAnimation: () => ({ start: vi.fn(), stop: vi.fn() }),
  useMotionValue: (initial: number) => ({ get: () => initial, set: vi.fn() }),
  useTransform: () => ({ get: () => 0 }),
}))

// Mock sonner toast
vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  },
  Toaster: () => null,
}))

// Mock NimbusLogo (includes all exports from the brand module)
vi.mock('@/renderer/components/brand/NimbusLogo', () => ({
  NimbusLogo: ({ size, className }: { size?: number; className?: string }) => {
    const React = require('react')
    return React.createElement('div', { 'data-testid': 'nimbus-logo', className, style: { width: size, height: size } })
  },
  NimbusLogoMark: ({ size, className }: { size?: number; className?: string }) => {
    const React = require('react')
    return React.createElement('div', { 'data-testid': 'nimbus-logo-mark', className, style: { width: size, height: size } })
  },
}))

// Build a comprehensive mock of window.api
function createMockApi() {
  return {
    window: {
      minimize: vi.fn().mockResolvedValue(undefined),
      maximize: vi.fn().mockResolvedValue(false),
      close: vi.fn().mockResolvedValue(undefined),
      isMaximized: vi.fn().mockResolvedValue(false),
      isFullScreen: vi.fn().mockResolvedValue(false),
      hide: vi.fn().mockResolvedValue(undefined),
      show: vi.fn().mockResolvedValue(undefined),
      getTrafficLightPosition: vi.fn().mockResolvedValue({ x: 0, y: 0 }),
      onFullScreenChanged: vi.fn().mockReturnValue(() => {}),
    },
    floating: {
      show: vi.fn().mockResolvedValue(undefined),
      hide: vi.fn().mockResolvedValue(undefined),
      setMode: vi.fn().mockResolvedValue(undefined),
    },
    recording: {
      start: vi.fn().mockResolvedValue({ success: true }),
      stop: vi.fn().mockResolvedValue({ success: true }),
      pause: vi.fn().mockResolvedValue({ success: true }),
      resume: vi.fn().mockResolvedValue({ success: true }),
      getStatus: vi.fn().mockResolvedValue('stopped'),
    },
    session: {
      start: vi.fn().mockResolvedValue({ success: true }),
      stop: vi.fn().mockResolvedValue({ success: true }),
      getState: vi.fn().mockResolvedValue(null),
      onStarted: vi.fn().mockReturnValue(() => {}),
      onProcessing: vi.fn().mockReturnValue(() => {}),
      onCompleted: vi.fn().mockReturnValue(() => {}),
      onError: vi.fn().mockReturnValue(() => {}),
    },
    ai: {
      getLatestAnalysis: vi.fn().mockResolvedValue(null),
      getAnalysesForWorkflow: vi.fn().mockResolvedValue([]),
      getStatus: vi.fn().mockResolvedValue('idle'),
      getAnalysisForCapture: vi.fn().mockResolvedValue(null),
      onNewAnalysis: vi.fn().mockReturnValue(() => {}),
      onStatusChange: vi.fn().mockReturnValue(() => {}),
    },
    captureEngine: {
      start: vi.fn().mockResolvedValue({ success: true }),
      stop: vi.fn().mockResolvedValue({ success: true }),
      pause: vi.fn().mockResolvedValue({ success: true }),
      resume: vi.fn().mockResolvedValue({ success: true }),
      manualCapture: vi.fn().mockResolvedValue(true),
      getState: vi.fn().mockResolvedValue('stopped'),
      getStatistics: vi.fn().mockResolvedValue({}),
      getConfig: vi.fn().mockResolvedValue({}),
      getStatus: vi.fn().mockResolvedValue({}),
      updateConfig: vi.fn().mockResolvedValue({}),
      resetStatistics: vi.fn().mockResolvedValue({}),
      addBlockedApp: vi.fn().mockResolvedValue({}),
      removeBlockedApp: vi.fn().mockResolvedValue({}),
      addBlockedUrl: vi.fn().mockResolvedValue({}),
      removeBlockedUrl: vi.fn().mockResolvedValue({}),
      getBlockedApps: vi.fn().mockResolvedValue([]),
      getBlockedUrls: vi.fn().mockResolvedValue([]),
      onStateChange: vi.fn().mockReturnValue(() => {}),
      onStatisticsUpdate: vi.fn().mockReturnValue(() => {}),
      onCaptureSaved: vi.fn().mockReturnValue(() => {}),
      onCaptureError: vi.fn().mockReturnValue(() => {}),
      onPrivacyBlock: vi.fn().mockReturnValue(() => {}),
    },
    settings: {
      get: vi.fn().mockResolvedValue({}),
      update: vi.fn().mockResolvedValue({ success: true }),
    },
    screens: {
      getAll: vi.fn().mockResolvedValue([]),
      onChanged: vi.fn().mockReturnValue(() => {}),
    },
    permissions: {
      check: vi.fn().mockResolvedValue({
        screenRecording: 'granted',
        accessibility: 'granted',
      }),
      requestScreenRecording: vi.fn().mockResolvedValue(true),
      requestAccessibility: vi.fn().mockResolvedValue(true),
      finalizeAndRelaunch: vi.fn().mockResolvedValue({ success: true }),
    },
    auth: {
      signUp: vi.fn().mockResolvedValue({ success: true }),
      confirmSignUp: vi.fn().mockResolvedValue(undefined),
      resendConfirmation: vi.fn().mockResolvedValue(undefined),
      signIn: vi.fn().mockResolvedValue({ success: true }),
      signOut: vi.fn().mockResolvedValue(undefined),
      getCurrentUser: vi.fn().mockResolvedValue(null),
      refreshToken: vi.fn().mockResolvedValue({}),
      forgotPassword: vi.fn().mockResolvedValue({ success: true }),
      resetPassword: vi.fn().mockResolvedValue(undefined),
      requestPasswordChangeNonce: vi.fn().mockResolvedValue(undefined),
      confirmPasswordChange: vi.fn().mockResolvedValue(undefined),
      completePasswordRecovery: vi.fn().mockResolvedValue(undefined),
      changeEmail: vi.fn().mockResolvedValue(undefined),
      getTokens: vi.fn().mockResolvedValue(null),
      getAccessToken: vi.fn().mockResolvedValue(null),
      isStorageSecure: vi.fn().mockResolvedValue(true),
      onAuthStateChange: vi.fn().mockReturnValue(() => {}),
      onOAuthError: vi.fn().mockReturnValue(() => {}),
      onAuthCallbackEvent: vi.fn().mockReturnValue(() => {}),
      getPendingAuthCallbackEvent: vi.fn().mockResolvedValue(null),
    },
    storage: {
      saveCapture: vi.fn().mockResolvedValue({ success: true }),
      getCaptures: vi.fn().mockResolvedValue({ captures: [], total: 0 }),
      getCapture: vi.fn().mockResolvedValue(null),
      deleteCapture: vi.fn().mockResolvedValue(true),
      getScreenshot: vi.fn().mockResolvedValue(null),
      getWorkflowDetail: vi.fn().mockResolvedValue(null),
      deleteWorkflow: vi.fn().mockResolvedValue({ success: true }),
      deleteAllWorkflows: vi.fn().mockResolvedValue({ success: true }),
      workflowSessions: {
        start: vi.fn().mockResolvedValue({ success: true }),
        end: vi.fn().mockResolvedValue({ success: true }),
        delete: vi.fn().mockResolvedValue({ success: true }),
        getActive: vi.fn().mockResolvedValue(null),
        list: vi.fn().mockResolvedValue([]),
        onChanged: vi.fn().mockReturnValue(() => {}),
      },
      taskSessions: {
        start: vi.fn().mockResolvedValue({ success: true }),
        end: vi.fn().mockResolvedValue({ success: true }),
        delete: vi.fn().mockResolvedValue({ success: true }),
        getActive: vi.fn().mockResolvedValue(null),
        list: vi.fn().mockResolvedValue([]),
        onChanged: vi.fn().mockReturnValue(() => {}),
      },
      getSyncQueue: vi.fn().mockResolvedValue({ items: [], captures: [] }),
      markSynced: vi.fn().mockResolvedValue(undefined),
      markFailed: vi.fn().mockResolvedValue(undefined),
      requeueFailed: vi.fn().mockResolvedValue(0),
      getStats: vi.fn().mockResolvedValue({}),
      getSettings: vi.fn().mockResolvedValue({}),
      updateSettings: vi.fn().mockResolvedValue({}),
      backup: vi.fn().mockResolvedValue(true),
      cleanup: vi.fn().mockResolvedValue({}),
      enforceLimit: vi.fn().mockResolvedValue({}),
      setRetentionDays: vi.fn().mockResolvedValue(undefined),
      renewRetention: vi.fn().mockResolvedValue({ renewed: 0 }),
      onExpiringCaptures: vi.fn().mockReturnValue(() => {}),
    },
    workflows: {
      getAll: vi.fn().mockResolvedValue({ success: true, tasks: [] }),
      update: vi.fn().mockResolvedValue({ success: true }),
      delete: vi.fn().mockResolvedValue({ success: true }),
    },
    tasks: {
      getAll: vi.fn().mockResolvedValue({ success: true, tasks: [] }),
      getSequences: vi.fn().mockResolvedValue([]),
      update: vi.fn().mockResolvedValue({ success: true }),
      delete: vi.fn().mockResolvedValue({ success: true }),
    },
    questions: {
      getQuestion: vi.fn().mockResolvedValue(null),
      answer: vi.fn().mockResolvedValue({ success: true }),
      dismiss: vi.fn().mockResolvedValue({ success: true }),
      snooze: vi.fn().mockResolvedValue({ success: true }),
      getPending: vi.fn().mockResolvedValue({ questions: [] }),
      getStats: vi.fn().mockResolvedValue({}),
      onNewQuestion: vi.fn().mockReturnValue(() => {}),
      onShowPanel: vi.fn().mockReturnValue(() => {}),
      onQuestionAnswered: vi.fn().mockReturnValue(() => {}),
      onQuestionsUpdated: vi.fn().mockReturnValue(() => {}),
    },
    chat: {
      send: vi.fn().mockResolvedValue({ message: 'response' }),
      clear: vi.fn().mockResolvedValue({ success: true }),
      sendStream: vi.fn().mockResolvedValue({ streamId: 'mock-stream-id' }),
      onStreamChunk: vi.fn().mockReturnValue(() => {}),
      onStreamDone: vi.fn().mockReturnValue(() => {}),
      onStreamError: vi.fn().mockReturnValue(() => {}),
      getStore: vi.fn().mockResolvedValue(null),
      setStore: vi.fn().mockResolvedValue({ success: true }),
    },
    glass: {
      isSupported: vi.fn().mockResolvedValue(false),
      getPlatformInfo: vi.fn().mockResolvedValue(null),
    },
    app: {
      getVersion: vi.fn().mockResolvedValue('0.1.0'),
      getName: vi.fn().mockResolvedValue('Nimbus'),
      getPath: vi.fn().mockResolvedValue('/tmp'),
      getLogPath: vi.fn().mockResolvedValue('/tmp/logs'),
      getLogFiles: vi.fn().mockResolvedValue([]),
      openLogDirectory: vi.fn().mockResolvedValue(undefined),
    },
    apiKeys: {
      generate: vi.fn().mockResolvedValue({ success: true, key: 'test-key' }),
    },
    shell: {
      openExternal: vi.fn().mockResolvedValue(true),
    },
    usage: {
      getCurrent: vi.fn().mockResolvedValue({ success: true, data: null }),
      onQuotaExceeded: vi.fn().mockReturnValue(() => {}),
    },
    sync: {
      getStatus: vi.fn().mockResolvedValue({ state: 'idle' }),
      getConfig: vi.fn().mockResolvedValue(null),
      getTimeSinceSync: vi.fn().mockResolvedValue(null),
      start: vi.fn().mockResolvedValue({ success: true }),
      stop: vi.fn().mockResolvedValue({ success: true }),
      pause: vi.fn().mockResolvedValue({ success: true }),
      resume: vi.fn().mockResolvedValue({ success: true }),
      forceSync: vi.fn().mockResolvedValue({ success: true }),
      updateConfig: vi.fn().mockResolvedValue({ success: true }),
      onStatusUpdate: vi.fn().mockReturnValue(() => {}),
      onProgressUpdate: vi.fn().mockReturnValue(() => {}),
      onError: vi.fn().mockReturnValue(() => {}),
      onBatchComplete: vi.fn().mockReturnValue(() => {}),
      onNetworkChange: vi.fn().mockReturnValue(() => {}),
    },
    // Legacy methods
    startRecording: vi.fn().mockResolvedValue({ success: true }),
    stopRecording: vi.fn().mockResolvedValue({ success: true }),
    pauseRecording: vi.fn().mockResolvedValue({ success: true }),
    resumeRecording: vi.fn().mockResolvedValue({ success: true }),
    getRecordingStatus: vi.fn().mockResolvedValue('stopped'),
    getCaptures: vi.fn().mockResolvedValue([]),
    deleteCapture: vi.fn().mockResolvedValue({ success: true }),
    getSettings: vi.fn().mockResolvedValue({}),
    updateSettings: vi.fn().mockResolvedValue({ success: true }),
    getSyncStatus: vi.fn().mockResolvedValue({ state: 'idle' }),
    onRecordingStatusChange: vi.fn().mockReturnValue(() => {}),
    onSyncProgress: vi.fn().mockReturnValue(() => {}),
    onCaptureCountUpdate: vi.fn().mockReturnValue(() => {}),
    onPowerStateChange: vi.fn().mockReturnValue(() => {}),
    onIdleStateChange: vi.fn().mockReturnValue(() => {}),
    onBatteryChange: vi.fn().mockReturnValue(() => {}),
    onTrayStatusUpdate: vi.fn().mockReturnValue(() => {}),
    onToggleSidebar: vi.fn().mockReturnValue(() => {}),
    onNavigate: vi.fn().mockReturnValue(() => {}),
  }
}

// Set up global mock
const mockApi = createMockApi()
Object.defineProperty(window, 'api', { value: mockApi, writable: true, configurable: true })

// Also expose as window.electron for preload bridge compatibility
Object.defineProperty(window, 'electron', {
  value: { process: { versions: { electron: '40.0.0' } } },
  writable: true,
  configurable: true,
})

// Ensure localStorage works properly for zustand persist middleware
// jsdom sometimes has issues with localStorage in certain vitest versions
const localStorageStore: Record<string, string> = {}
const localStorageMock = {
  getItem: vi.fn((key: string) => localStorageStore[key] ?? null),
  setItem: vi.fn((key: string, value: string) => {
    localStorageStore[key] = value
  }),
  removeItem: vi.fn((key: string) => {
    delete localStorageStore[key]
  }),
  clear: vi.fn(() => {
    Object.keys(localStorageStore).forEach((key) => delete localStorageStore[key])
  }),
  get length() {
    return Object.keys(localStorageStore).length
  },
  key: vi.fn((index: number) => Object.keys(localStorageStore)[index] ?? null),
}
Object.defineProperty(window, 'localStorage', {
  value: localStorageMock,
  writable: true,
  configurable: true,
})

// Mock matchMedia for reduced motion detection
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
})

// Mock IntersectionObserver
class MockIntersectionObserver {
  observe = vi.fn()
  unobserve = vi.fn()
  disconnect = vi.fn()
}
Object.defineProperty(window, 'IntersectionObserver', {
  value: MockIntersectionObserver,
  writable: true,
})

// Mock ResizeObserver
class MockResizeObserver {
  observe = vi.fn()
  unobserve = vi.fn()
  disconnect = vi.fn()
}
Object.defineProperty(window, 'ResizeObserver', {
  value: MockResizeObserver,
  writable: true,
})

// Helper to get mock api for assertions in tests
export function getMockApi() {
  return window.api as unknown as ReturnType<typeof createMockApi>
}

// Helper to reset all mocks between tests
export function resetMockApi() {
  const freshApi = createMockApi()
  Object.assign(window.api, freshApi)
}
