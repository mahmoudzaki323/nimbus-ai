import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'

/**
 * Preload script for Nimbus
 *
 * Exposes IPC channels to renderer via contextBridge for:
 * - Window controls (minimize, maximize, close)
 * - Recording/capture controls
 * - Sync status
 * - Permissions management
 * - Power monitoring
 * - App info
 * - Event listeners for real-time updates
 */

// Custom APIs for renderer
const api = {
  // ============================================
  // Window Controls
  // ============================================
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    maximize: () => ipcRenderer.invoke('window:maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
    isFullScreen: () => ipcRenderer.invoke('window:is-fullscreen'),
    getTrafficLightPosition: () => ipcRenderer.invoke('window:get-traffic-light-position'),
    hide: () => ipcRenderer.invoke('window:hide'),
    show: () => ipcRenderer.invoke('window:show'),
    onFullScreenChanged: (callback: (isFullScreen: boolean) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, isFullScreen: boolean) =>
        callback(isFullScreen)
      ipcRenderer.on('window:fullscreen-changed', listener)
      return () => ipcRenderer.removeListener('window:fullscreen-changed', listener)
    }
  },
  floating: {
    show: (options?: { hideMain?: boolean }) =>
      ipcRenderer.invoke('window:show-floating', options),
    hide: () => ipcRenderer.invoke('window:hide-floating'),
    minimize: () => ipcRenderer.invoke('window:minimize-floating'),
    setMode: (mode: 'compact' | 'question') =>
      ipcRenderer.invoke('window:set-floating-mode', mode)
  },

  // ============================================
  // Recording/Capture Controls
  // (Now integrated with session manager — start/stop also manages session lifecycle)
  // ============================================
  recording: {
    start: (payload?: { workflowName?: string }) => ipcRenderer.invoke('recording:start', payload),
    stop: () => ipcRenderer.invoke('recording:stop'),
    pause: () => ipcRenderer.invoke('capture:pause'),
    resume: () => ipcRenderer.invoke('capture:resume'),
    getStatus: () => ipcRenderer.invoke('capture:get-state'),
    onAutoStopped: (callback: (data: { reason: string }) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, data: { reason: string }) =>
        callback(data)
      ipcRenderer.on('recording:auto-stopped', listener)
      return () => ipcRenderer.removeListener('recording:auto-stopped', listener)
    }
  },

  // Legacy recording controls (for backward compatibility)
  startRecording: () => ipcRenderer.invoke('recording:start'),
  stopRecording: () => ipcRenderer.invoke('recording:stop'),
  pauseRecording: () => ipcRenderer.invoke('capture:pause'),
  resumeRecording: () => ipcRenderer.invoke('capture:resume'),
  getRecordingStatus: () => ipcRenderer.invoke('capture:get-state'),

  // ============================================
  // Session (Workflow lifecycle)
  // ============================================
  session: {
    start: () => ipcRenderer.invoke('session:start'),
    stop: () => ipcRenderer.invoke('session:stop'),
    getState: () => ipcRenderer.invoke('session:getState'),
    onStarted: (callback: (payload: { sessionId: string }) => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        payload: Parameters<typeof callback>[0]
      ) => callback(payload)
      ipcRenderer.on('session:started', listener)
      return () => ipcRenderer.removeListener('session:started', listener)
    },
    onProcessing: (callback: (payload: { sessionId: string }) => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        payload: Parameters<typeof callback>[0]
      ) => callback(payload)
      ipcRenderer.on('session:processing', listener)
      return () => ipcRenderer.removeListener('session:processing', listener)
    },
    onCompleted: (
      callback: (payload: {
        sessionId: string
        summary: {
          summary: string
          taskCount: number
          platformCount: number
        }
      }) => void
    ) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        payload: Parameters<typeof callback>[0]
      ) => callback(payload)
      ipcRenderer.on('session:completed', listener)
      return () => ipcRenderer.removeListener('session:completed', listener)
    },
    onError: (callback: (payload: { sessionId: string; error: string }) => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        payload: Parameters<typeof callback>[0]
      ) => callback(payload)
      ipcRenderer.on('session:error', listener)
      return () => ipcRenderer.removeListener('session:error', listener)
    }
  },

  // ============================================
  // AI Analysis
  // ============================================
  ai: {
    getLatestAnalysis: () => ipcRenderer.invoke('ai:getLatestAnalysis'),
    getAnalysesForWorkflow: (workflowId: string) =>
      ipcRenderer.invoke('ai:getAnalysesForWorkflow', workflowId),
    getStatus: () => ipcRenderer.invoke('ai:getStatus'),
    getAnalysisForCapture: (captureId: string) =>
      ipcRenderer.invoke('ai:getAnalysisForCapture', captureId),
    onNewAnalysis: (
      callback: (analysis: {
        id: string
        captureId: string
        position: number
        understanding: string
        confidence: number
        understandingChanged: boolean
        question?: { text: string; suggestedAnswers: string[] } | null
        latencyMs: number
        tokensUsed: { input: number; output: number; total: number }
        createdAt: number
      }) => void
    ) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        analysis: Parameters<typeof callback>[0]
      ) => callback(analysis)
      ipcRenderer.on('ai:newAnalysis', listener)
      return () => ipcRenderer.removeListener('ai:newAnalysis', listener)
    },
    onStatusChange: (callback: (status: string) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, status: string) => callback(status)
      ipcRenderer.on('ai:statusChange', listener)
      return () => ipcRenderer.removeListener('ai:statusChange', listener)
    }
  },

  // ============================================
  // Capture Engine
  // ============================================
  captureEngine: {
    // Engine control
    start: () => ipcRenderer.invoke('capture:start'),
    stop: () => ipcRenderer.invoke('capture:stop'),
    pause: () => ipcRenderer.invoke('capture:pause'),
    resume: () => ipcRenderer.invoke('capture:resume'),
    manualCapture: () => ipcRenderer.invoke('capture:manual'),

    // Status queries
    getState: () => ipcRenderer.invoke('capture:get-state'),
    getStatistics: () => ipcRenderer.invoke('capture:get-statistics'),
    getConfig: () => ipcRenderer.invoke('capture:get-config'),
    getStatus: () => ipcRenderer.invoke('capture:get-status'),

    // Configuration
    updateConfig: (config: Record<string, unknown>) =>
      ipcRenderer.invoke('capture:update-config', config),
    resetStatistics: () => ipcRenderer.invoke('capture:reset-statistics'),

    // Privacy
    addBlockedApp: (bundleId: string) =>
      ipcRenderer.invoke('capture:add-blocked-app', bundleId),
    removeBlockedApp: (bundleId: string) =>
      ipcRenderer.invoke('capture:remove-blocked-app', bundleId),
    addBlockedUrl: (pattern: string) =>
      ipcRenderer.invoke('capture:add-blocked-url', pattern),
    removeBlockedUrl: (pattern: string) =>
      ipcRenderer.invoke('capture:remove-blocked-url', pattern),
    getBlockedApps: () => ipcRenderer.invoke('capture:get-blocked-apps'),
    getBlockedUrls: () => ipcRenderer.invoke('capture:get-blocked-urls'),

    // Event listeners
    onStateChange: (callback: (state: string) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, state: string) => callback(state)
      ipcRenderer.on('capture:state-changed', listener)
      return () => ipcRenderer.removeListener('capture:state-changed', listener)
    },
    onStatisticsUpdate: (callback: (stats: Record<string, unknown>) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, stats: Record<string, unknown>) =>
        callback(stats)
      ipcRenderer.on('capture:statistics-updated', listener)
      return () => ipcRenderer.removeListener('capture:statistics-updated', listener)
    },
    onCaptureSaved: (callback: (metadata: Record<string, unknown>) => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        metadata: Record<string, unknown>
      ) => callback(metadata)
      ipcRenderer.on('capture:saved', listener)
      return () => ipcRenderer.removeListener('capture:saved', listener)
    },
    onCaptureError: (callback: (error: { message: string; stack?: string }) => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        error: { message: string; stack?: string }
      ) => callback(error)
      ipcRenderer.on('capture:error', listener)
      return () => ipcRenderer.removeListener('capture:error', listener)
    },
    onPrivacyBlock: (callback: (app: Record<string, unknown>) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, app: Record<string, unknown>) =>
        callback(app)
      ipcRenderer.on('capture:privacy-blocked', listener)
      return () => ipcRenderer.removeListener('capture:privacy-blocked', listener)
    }
  },

  // ============================================
  // Capture Data
  // ============================================
  captures: {
    get: (options?: { limit?: number; offset?: number }) =>
      ipcRenderer.invoke('captures:get', options),
    delete: (id: string) => ipcRenderer.invoke('captures:delete', id)
  },

  // Legacy capture methods (for backward compatibility)
  getCaptures: (options?: { limit?: number; offset?: number }) =>
    ipcRenderer.invoke('captures:get', options),
  deleteCapture: (id: string) => ipcRenderer.invoke('captures:delete', id),

  // ============================================
  // Settings
  // ============================================
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    update: (settings: Record<string, unknown>) =>
      ipcRenderer.invoke('settings:update', settings)
  },

  // Legacy settings methods (for backward compatibility)
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (settings: Record<string, unknown>) =>
    ipcRenderer.invoke('settings:update', settings),

  // ============================================
  // Sync Engine
  // ============================================
  sync: {
    // Status queries
    getStatus: () => ipcRenderer.invoke('sync:get-status'),
    getConfig: () => ipcRenderer.invoke('sync:get-config'),
    getTimeSinceSync: () => ipcRenderer.invoke('sync:get-time-since-sync'),

    // Control
    start: () => ipcRenderer.invoke('sync:start'),
    stop: () => ipcRenderer.invoke('sync:stop'),
    pause: () => ipcRenderer.invoke('sync:pause'),
    resume: () => ipcRenderer.invoke('sync:resume'),
    forceSync: () => ipcRenderer.invoke('sync:force-sync'),

    // Configuration
    updateConfig: (config: Record<string, unknown>) =>
      ipcRenderer.invoke('sync:update-config', config),

    // Event listeners
    onStatusUpdate: (
      callback: (status: {
        isOnline: boolean
        state: string
        connectionType: string
        pendingCount: number
        syncingCount: number
        failedCount: number
        syncedCount: number
        lastSyncTime: number | null
        currentBatch: {
          total: number
          uploaded: number
          confirmed: number
          captureIds: string[]
        } | null
        error: string | null
        lastErrorAt: number | null
        consecutiveFailureCount: number
      }) => void
    ) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        status: Parameters<typeof callback>[0]
      ) => callback(status)
      ipcRenderer.on('sync:status-update', listener)
      return () => ipcRenderer.removeListener('sync:status-update', listener)
    },

    onProgressUpdate: (
      callback: (progress: {
        total: number
        uploaded: number
        confirmed: number
        captureIds: string[]
      }) => void
    ) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        progress: Parameters<typeof callback>[0]
      ) => callback(progress)
      ipcRenderer.on('sync:progress-update', listener)
      return () => ipcRenderer.removeListener('sync:progress-update', listener)
    },

    onError: (callback: (error: { message: string; captureIds?: string[] }) => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        error: Parameters<typeof callback>[0]
      ) => callback(error)
      ipcRenderer.on('sync:error', listener)
      return () => ipcRenderer.removeListener('sync:error', listener)
    },

    onBatchComplete: (callback: (result: { synced: number; failed: number }) => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        result: Parameters<typeof callback>[0]
      ) => callback(result)
      ipcRenderer.on('sync:batch-complete', listener)
      return () => ipcRenderer.removeListener('sync:batch-complete', listener)
    },

    onNetworkChange: (
      callback: (status: { isOnline: boolean; connectionType: string }) => void
    ) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        status: Parameters<typeof callback>[0]
      ) => callback(status)
      ipcRenderer.on('sync:network-change', listener)
      return () => ipcRenderer.removeListener('sync:network-change', listener)
    }
  },

  // Legacy sync status (for backward compatibility)
  getSyncStatus: () => ipcRenderer.invoke('sync:get-status'),

  // ============================================
  // Tray Status
  // ============================================
  tray: {
    getStatus: () => ipcRenderer.invoke('tray:get-status')
  },

  // ============================================
  // Permissions
  // ============================================
  permissions: {
    check: () => ipcRenderer.invoke('permissions:check'),
    requestScreenRecording: () => ipcRenderer.invoke('permissions:request-screen-recording'),
    requestAccessibility: () => ipcRenderer.invoke('permissions:request-accessibility'),
    finalizeAndRelaunch: () =>
      ipcRenderer.invoke('permissions:finalize-and-relaunch') as Promise<{ success: boolean; error?: string }>,
    onStaleAfterUpdate: (callback: () => void) => {
      const listener = () => callback()
      ipcRenderer.on('permissions:stale-after-update', listener)
      return () => ipcRenderer.removeListener('permissions:stale-after-update', listener)
    }
  },

  // ============================================
  // App Info
  // ============================================
  app: {
    getVersion: () => ipcRenderer.invoke('app:get-version'),
    getName: () => ipcRenderer.invoke('app:get-name'),
    getPath: (name: string) => ipcRenderer.invoke('app:get-path', name),
    getLogPath: () => ipcRenderer.invoke('app:get-log-path') as Promise<string>,
    getLogFiles: () => ipcRenderer.invoke('app:get-log-files') as Promise<string[]>,
    openLogDirectory: () => ipcRenderer.invoke('app:open-log-directory') as Promise<void>,
  },

  // ============================================
  // Glass Effect (macOS only)
  // ============================================
  glass: {
    isSupported: () => ipcRenderer.invoke('glass:is-supported'),
    getPlatformInfo: () => ipcRenderer.invoke('glass:get-platform-info')
  },

  // ============================================
  // Screens/Displays
  // ============================================
  screens: {
    getAll: () => ipcRenderer.invoke('screens:get-all'),
    onChanged: (callback: () => void) => {
      const listener = () => callback()
      ipcRenderer.on('screens:changed', listener)
      return () => ipcRenderer.removeListener('screens:changed', listener)
    }
  },

  // ============================================
  // Authentication
  // ============================================
  auth: {
    // Sign up a new user
    signUp: (input: { email: string; password: string }) =>
      ipcRenderer.invoke('auth:sign-up', input),

    // Confirm sign up with verification code
    confirmSignUp: (input: { email: string; code: string }) =>
      ipcRenderer.invoke('auth:confirm-sign-up', input),

    // Resend confirmation code
    resendConfirmation: (email: string) =>
      ipcRenderer.invoke('auth:resend-confirmation', email),

    // Sign in
    signIn: (input: { email: string; password: string }) =>
      ipcRenderer.invoke('auth:sign-in', input),

    // Sign out
    signOut: () => ipcRenderer.invoke('auth:sign-out'),

    // Get current authenticated user
    getCurrentUser: () => ipcRenderer.invoke('auth:get-current-user'),

    // Refresh authentication token
    refreshToken: () => ipcRenderer.invoke('auth:refresh-token'),

    // Initiate forgot password flow
    forgotPassword: (input: { email: string }) =>
      ipcRenderer.invoke('auth:forgot-password', input),

    // Reset password with verification code
    resetPassword: (input: { email: string; code: string; newPassword: string }) =>
      ipcRenderer.invoke('auth:reset-password', input),

    // Request secure password change nonce
    requestPasswordChangeNonce: (input: { oldPassword: string }) =>
      ipcRenderer.invoke('auth:request-password-change-nonce', input),

    // Confirm secure password change
    confirmPasswordChange: (input: { newPassword: string; nonce: string }) =>
      ipcRenderer.invoke('auth:confirm-password-change', input),

    // Complete password recovery from deep-link session
    completePasswordRecovery: (input: { newPassword: string }) =>
      ipcRenderer.invoke('auth:complete-password-recovery', input),

    // Change account email (secure email-change flow)
    changeEmail: (input: { oldPassword: string; newEmail: string }) =>
      ipcRenderer.invoke('auth:change-email', input),

    // Sign in with Google OAuth
    signInWithGoogle: () => ipcRenderer.invoke('auth:sign-in-with-google'),

    // Listen for OAuth errors
    onOAuthError: (callback: (error: { message: string }) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, error: { message: string }) =>
        callback(error)
      ipcRenderer.on('auth:oauth-error', listener)
      return () => ipcRenderer.removeListener('auth:oauth-error', listener)
    },

    // Listen for auth callback events (recovery/email-change/oauth)
    onAuthCallbackEvent: (
      callback: (event: { flow: 'oauth' | 'recovery' | 'email_change' | 'unknown' }) => void
    ) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        event: { flow: 'oauth' | 'recovery' | 'email_change' | 'unknown' }
      ) => callback(event)
      ipcRenderer.on('auth:callback-event', listener)
      return () => ipcRenderer.removeListener('auth:callback-event', listener)
    },

    // Fetch and clear a callback event that was handled before renderer listeners were attached.
    getPendingAuthCallbackEvent: () =>
      ipcRenderer.invoke('auth:get-pending-callback-event'),

    // Get stored tokens
    getTokens: () => ipcRenderer.invoke('auth:get-tokens'),

    // Get access token only
    getAccessToken: () => ipcRenderer.invoke('auth:get-access-token'),

    // Check if token storage is using OS-level encryption
    isStorageSecure: () => ipcRenderer.invoke('auth:is-storage-secure'),

    // Listen for auth state changes
    onAuthStateChange: (callback: (isAuthenticated: boolean) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, isAuthenticated: boolean) =>
        callback(isAuthenticated)
      ipcRenderer.on('auth:state-changed', listener)
      return () => ipcRenderer.removeListener('auth:state-changed', listener)
    }
  },

  // ============================================
  // Event Listeners
  // ============================================

  // Recording status changes
  onRecordingStatusChange: (callback: (status: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: string) => callback(status)
    ipcRenderer.on('capture:state-changed', listener)
    return () => ipcRenderer.removeListener('capture:state-changed', listener)
  },

  // Sync progress
  onSyncProgress: (
    callback: (progress: { synced: number; pending: number }) => void
  ) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      progress: { synced: number; pending: number }
    ) => callback(progress)
    ipcRenderer.on('sync:progress', listener)
    return () => ipcRenderer.removeListener('sync:progress', listener)
  },

  // Capture count updates
  onCaptureCountUpdate: (callback: (count: number) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, count: number) => callback(count)
    ipcRenderer.on('capture:count-updated', listener)
    return () => ipcRenderer.removeListener('capture:count-updated', listener)
  },

  // Power state changes
  onPowerStateChange: (
    callback: (state: { state: 'active' | 'idle' | 'locked' | 'suspended' }) => void
  ) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      state: { state: 'active' | 'idle' | 'locked' | 'suspended' }
    ) => callback(state)
    ipcRenderer.on('power:state-changed', listener)
    return () => ipcRenderer.removeListener('power:state-changed', listener)
  },

  // Idle state changes
  onIdleStateChange: (callback: (state: { isIdle: boolean; idleTime: number }) => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      state: { isIdle: boolean; idleTime: number }
    ) => callback(state)
    ipcRenderer.on('power:idle-changed', listener)
    return () => ipcRenderer.removeListener('power:idle-changed', listener)
  },

  // Battery changes
  onBatteryChange: (callback: (state: { isOnBattery: boolean }) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: { isOnBattery: boolean }) =>
      callback(state)
    ipcRenderer.on('power:battery-changed', listener)
    return () => ipcRenderer.removeListener('power:battery-changed', listener)
  },

  // Tray status updates
  onTrayStatusUpdate: (callback: (state: { state: string }) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: { state: string }) =>
      callback(state)
    ipcRenderer.on('tray:status-update', listener)
    return () => ipcRenderer.removeListener('tray:status-update', listener)
  },

  // Sidebar toggle (from app menu)
  onToggleSidebar: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on('sidebar:toggle', listener)
    return () => ipcRenderer.removeListener('sidebar:toggle', listener)
  },

  // Navigation (from tray menu)
  onNavigate: (callback: (path: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, path: string) => callback(path)
    ipcRenderer.on('navigate', listener)
    return () => ipcRenderer.removeListener('navigate', listener)
  },

  // ============================================
  // Local Storage (SQLite + Filesystem)
  // ============================================
  storage: {
    // Capture operations
    saveCapture: (payload: {
      timestamp: number
      screenshotBase64: string
      activeApp?: { bundle_id: string; name: string; window_title: string }
      activeUrl?: string
      triggerType: 'click' | 'keypress' | 'app_switch' | 'url_change' | 'periodic'
      mousePosition?: { x: number; y: number }
      priority?: 'immediate' | 'standard' | 'background'
      workflowId?: string | null
    }) => ipcRenderer.invoke('storage:save-capture', payload),

    getCaptures: (options?: {
      limit?: number
      offset?: number
      syncStatus?: 'pending' | 'syncing' | 'synced' | 'failed'
      fromTimestamp?: number
      toTimestamp?: number
      order?: 'asc' | 'desc'
      workflowId?: string | null
    }) => ipcRenderer.invoke('storage:get-captures', options),

    getCapture: (captureId: string) => ipcRenderer.invoke('storage:get-capture', captureId),

    deleteCapture: (captureId: string) => ipcRenderer.invoke('storage:delete-capture', captureId),

    getScreenshot: (captureId: string) => ipcRenderer.invoke('storage:get-screenshot', captureId),

    // Workflow detail (Prompt B data)
    getWorkflowDetail: (workflowId: string) => ipcRenderer.invoke('storage:get-workflow-detail', workflowId),

    // Workflow operations
    deleteWorkflow: (workflowId: string) => ipcRenderer.invoke('storage:delete-workflow', workflowId),
    deleteAllWorkflows: () => ipcRenderer.invoke('storage:delete-all-workflows'),

    // Workflow sessions
    workflowSessions: {
      start: (payload: { name: string }) =>
        ipcRenderer.invoke('storage:workflow-session-start', payload),
      end: (sessionId?: string) => ipcRenderer.invoke('storage:workflow-session-end', sessionId),
      delete: (sessionId: string) => ipcRenderer.invoke('storage:workflow-session-delete', sessionId),
      getActive: () => ipcRenderer.invoke('storage:workflow-session-active'),
      list: () => ipcRenderer.invoke('storage:workflow-session-list'),
      rename: (sessionId: string, name: string) =>
        ipcRenderer.invoke('storage:workflow-session-rename', { sessionId, name }),
      onChanged: (callback: () => void) => {
        const listener = () => callback()
        ipcRenderer.on('storage:workflow-sessions-changed', listener)
        ipcRenderer.on('storage:task-sessions-changed', listener)
        return () => {
          ipcRenderer.removeListener('storage:workflow-sessions-changed', listener)
          ipcRenderer.removeListener('storage:task-sessions-changed', listener)
        }
      }
    },

    // Legacy task session alias
    taskSessions: {
      start: (payload: { name: string }) =>
        ipcRenderer.invoke('storage:workflow-session-start', payload),
      end: (sessionId?: string) => ipcRenderer.invoke('storage:workflow-session-end', sessionId),
      delete: (sessionId: string) => ipcRenderer.invoke('storage:workflow-session-delete', sessionId),
      getActive: () => ipcRenderer.invoke('storage:workflow-session-active'),
      list: () => ipcRenderer.invoke('storage:workflow-session-list'),
      rename: (sessionId: string, name: string) =>
        ipcRenderer.invoke('storage:workflow-session-rename', { sessionId, name }),
      onChanged: (callback: () => void) => {
        const listener = () => callback()
        ipcRenderer.on('storage:workflow-sessions-changed', listener)
        ipcRenderer.on('storage:task-sessions-changed', listener)
        return () => {
          ipcRenderer.removeListener('storage:workflow-sessions-changed', listener)
          ipcRenderer.removeListener('storage:task-sessions-changed', listener)
        }
      }
    },

    // Sync queue operations
    getSyncQueue: (batchSize?: number) => ipcRenderer.invoke('storage:get-sync-queue', batchSize),

    markSynced: (captureIds: string | string[]) =>
      ipcRenderer.invoke('storage:mark-synced', captureIds),

    markFailed: (captureIds: string | string[]) =>
      ipcRenderer.invoke('storage:mark-failed', captureIds),

    requeueFailed: (maxAttempts?: number) =>
      ipcRenderer.invoke('storage:requeue-failed', maxAttempts),

    // Storage metrics
    getStats: () => ipcRenderer.invoke('storage:get-stats'),

    // Settings
    getSettings: () => ipcRenderer.invoke('storage:get-settings'),

    updateSettings: (settings: {
      storage_limit_gb?: number
      auto_cleanup_enabled?: boolean
      cleanup_after_days?: number
      backup_interval_hours?: number
      question_mode?: 'curious' | 'interactive' | 'off'
      error_reporting_enabled?: boolean
    }) => ipcRenderer.invoke('storage:update-settings', settings),

    // Maintenance
    backup: () => ipcRenderer.invoke('storage:backup'),

    cleanup: () => ipcRenderer.invoke('storage:cleanup'),

    enforceLimit: () => ipcRenderer.invoke('storage:enforce-limit'),

    // Retention
    setRetentionDays: (days: number) =>
      ipcRenderer.invoke('storage:set-retention-days', days),

    renewRetention: (payload: { captureIds?: string[]; olderThanMs?: number }) =>
      ipcRenderer.invoke('retention:renew', payload),

    onExpiringCaptures: (
      callback: (data: {
        count: number
        oldestDate: number
        newestDate: number
        captureIds: string[]
      }) => void
    ) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        data: Parameters<typeof callback>[0]
      ) => callback(data)
      ipcRenderer.on('retention:expiring-soon', listener)
      return () => ipcRenderer.removeListener('retention:expiring-soon', listener)
    }
  },

  // ============================================
  // Questions System
  // ============================================
  questions: {
    // Get a single question by ID
    getQuestion: (questionId: string) =>
      ipcRenderer.invoke('questions:get-question', questionId),

    // Answer a question
    answer: (questionId: string, answer: string) =>
      ipcRenderer.invoke('questions:answer', { questionId, answer }),

    // Dismiss a question
    dismiss: (questionId: string) =>
      ipcRenderer.invoke('questions:dismiss', questionId),

    // Snooze a question
    snooze: (questionId: string, hours?: number) =>
      ipcRenderer.invoke('questions:snooze', { questionId, hours }),

    // Get pending questions
    getPending: () => ipcRenderer.invoke('questions:get-pending'),

    // Get question statistics
    getStats: () => ipcRenderer.invoke('questions:get-stats'),

    // Event listeners
    onNewQuestion: (
      callback: (question: {
        id: string
        question_text: string
        suggested_answers?: string[]
        workflow_id: string
        analysis_id?: string
        capture_id?: string
        created_at: number
        expires_at: number
      }) => void
    ) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        question: Parameters<typeof callback>[0]
      ) => callback(question)
      ipcRenderer.on('questions:new', listener)
      return () => ipcRenderer.removeListener('questions:new', listener)
    },

    onShowPanel: (
      callback: (question: {
        id: string
        question_text: string
        suggested_answers?: string[]
        workflow_id: string
        analysis_id?: string
        capture_id?: string
        created_at: number
        expires_at: number
      }) => void
    ) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        question: Parameters<typeof callback>[0]
      ) => callback(question)
      ipcRenderer.on('questions:show-panel', listener)
      return () => ipcRenderer.removeListener('questions:show-panel', listener)
    },

    onQuestionAnswered: (
      callback: (data: { questionId: string; answer: string }) => void
    ) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        data: Parameters<typeof callback>[0]
      ) => callback(data)
      ipcRenderer.on('questions:answered', listener)
      return () => ipcRenderer.removeListener('questions:answered', listener)
    },

    onQuestionsUpdated: (callback: () => void) => {
      const listener = () => callback()
      ipcRenderer.on('questions:updated', listener)
      return () => ipcRenderer.removeListener('questions:updated', listener)
    }
  },

  // ============================================
  // Workflows System
  // ============================================
  workflows: {
    // Get all workflows for the user
    getAll: () => ipcRenderer.invoke('tasks:get-all'),

    // Get full detail for a single task
    getDetail: (taskId: string) => ipcRenderer.invoke('tasks:get-detail', taskId),

    // Update workflow (rename, change description, verify)
    update: (workflowId: string, updates: {
      name?: string
      description?: string
      user_verified?: boolean
    }) => ipcRenderer.invoke('tasks:update', { taskId: workflowId, updates }),

    // Delete a workflow
    delete: (workflowId: string) => ipcRenderer.invoke('tasks:delete', workflowId),

    // Agent notes
    deleteAgentNote: (taskId: string, noteId: string) =>
      ipcRenderer.invoke('tasks:delete-agent-note', { taskId, noteId }),
    addAgentNote: (taskId: string, content: string) =>
      ipcRenderer.invoke('tasks:add-agent-note', { taskId, content }),
  },

  // ============================================
  // Platforms
  // ============================================
  platforms: {
    // Get all platforms for the user
    getAll: () => ipcRenderer.invoke('platforms:get-all'),
  },

  // ============================================
  // Chat (Conversational AI)
  // ============================================
  chat: {
    send: (
      message: string,
      history: Array<{
        id: string
        role: string
        content: string
        timestamp: number
        references?: unknown[]
      }>,
      options?: { selectedWorkflowId?: string | null }
    ) =>
      ipcRenderer.invoke('chat:send', {
        message,
        history,
        selectedWorkflowId: options?.selectedWorkflowId ?? null
      }),
    clear: () => ipcRenderer.invoke('chat:clear'),
    // Streaming chat
    sendStream: (
      message: string,
      history: Array<{
        id: string
        role: string
        content: string
        timestamp: number
        references?: unknown[]
      }>,
      options?: { selectedWorkflowId?: string | null }
    ) =>
      ipcRenderer.invoke('chat:send-stream', {
        message,
        history,
        selectedWorkflowId: options?.selectedWorkflowId ?? null
      }) as Promise<{ streamId: string }>,
    onStreamChunk: (callback: (data: { streamId: string; chunk: string }) => void) => {
      const listener = (_event: any, data: { streamId: string; chunk: string }) => callback(data)
      ipcRenderer.on('chat:stream-chunk', listener)
      return () => { ipcRenderer.removeListener('chat:stream-chunk', listener) }
    },
    onStreamDone: (callback: (data: { streamId: string; response: any }) => void) => {
      const listener = (_event: any, data: { streamId: string; response: any }) => callback(data)
      ipcRenderer.on('chat:stream-done', listener)
      return () => { ipcRenderer.removeListener('chat:stream-done', listener) }
    },
    onStreamError: (callback: (data: { streamId: string; error: string }) => void) => {
      const listener = (_event: any, data: { streamId: string; error: string }) => callback(data)
      ipcRenderer.on('chat:stream-error', listener)
      return () => { ipcRenderer.removeListener('chat:stream-error', listener) }
    },
    // Persistence via electron-store (bypasses localStorage 5MB limit)
    getStore: (key: string) => ipcRenderer.invoke('chat:getStore', key),
    setStore: (key: string, value: unknown) => ipcRenderer.invoke('chat:setStore', key, value)
  },

  // ============================================
  // Usage Tracking
  // ============================================
  usage: {
    getCurrent: () => ipcRenderer.invoke('usage:get-current') as Promise<{
      success: boolean
      data?: {
        usedPercent: number
        quotaExceeded: boolean
        periodStart: string
        periodEnd: string
        daysRemaining: number
      }
      error?: string
    }>,
    onQuotaExceeded: (callback: (data: { periodEnd: string }) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, data: { periodEnd: string }) =>
        callback(data)
      ipcRenderer.on('usage:quota-exceeded', listener)
      return () => ipcRenderer.removeListener('usage:quota-exceeded', listener)
    }
  },

  // ============================================
  // Subscriptions
  // ============================================
  subscription: {
    createCheckout: () => ipcRenderer.invoke('subscription:create-checkout') as Promise<{
      success: boolean
      error?: string
    }>,
    createPortal: () => ipcRenderer.invoke('subscription:create-portal') as Promise<{
      success: boolean
      error?: string
    }>,
    getStatus: () => ipcRenderer.invoke('subscription:get-status') as Promise<{
      success: boolean
      data?: {
        plan: string
        status: string
        currentPeriodEnd?: string
      }
      error?: string
    }>,
  },

  // ============================================
  // API Keys
  // ============================================
  apiKeys: {
    generate: () => ipcRenderer.invoke('api-keys:generate') as Promise<{ success: boolean; key?: string; error?: string }>
  },

  // ============================================
  // Shell (open external URLs/emails)
  // ============================================
  shell: {
    openExternal: (url: string) => ipcRenderer.invoke('shell:open-external', url),
  },

  // ============================================
  // Auto-Updater
  // ============================================
  updater: {
    check: () => ipcRenderer.invoke('updater:check'),
    download: () => ipcRenderer.invoke('updater:download'),
    install: () => ipcRenderer.invoke('updater:install'),
    onChecking: (callback: () => void) => {
      const listener = () => callback()
      ipcRenderer.on('updater:checking', listener)
      return () => ipcRenderer.removeListener('updater:checking', listener)
    },
    onAvailable: (
      callback: (info: { version: string; releaseNotes?: unknown; releaseDate?: string }) => void
    ) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        info: Parameters<typeof callback>[0]
      ) => callback(info)
      ipcRenderer.on('updater:available', listener)
      return () => ipcRenderer.removeListener('updater:available', listener)
    },
    onNotAvailable: (callback: () => void) => {
      const listener = () => callback()
      ipcRenderer.on('updater:not-available', listener)
      return () => ipcRenderer.removeListener('updater:not-available', listener)
    },
    onProgress: (
      callback: (progress: {
        percent: number
        bytesPerSecond: number
        transferred: number
        total: number
      }) => void
    ) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        progress: Parameters<typeof callback>[0]
      ) => callback(progress)
      ipcRenderer.on('updater:download-progress', listener)
      return () => ipcRenderer.removeListener('updater:download-progress', listener)
    },
    onDownloaded: (callback: (info: { version: string }) => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        info: Parameters<typeof callback>[0]
      ) => callback(info)
      ipcRenderer.on('updater:downloaded', listener)
      return () => ipcRenderer.removeListener('updater:downloaded', listener)
    },
    onError: (callback: (error: { message: string }) => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        error: Parameters<typeof callback>[0]
      ) => callback(error)
      ipcRenderer.on('updater:error', listener)
      return () => ipcRenderer.removeListener('updater:error', listener)
    }
  },

  // Legacy tasks alias
  tasks: {
    getAll: () => ipcRenderer.invoke('tasks:get-all'),
    getDetail: (taskId: string) => ipcRenderer.invoke('tasks:get-detail', taskId),
    getSequences: (taskId: string) => ipcRenderer.invoke('tasks:get-sequences', taskId),
    update: (taskId: string, updates: {
      name?: string
      description?: string
      user_verified?: boolean
    }) => ipcRenderer.invoke('tasks:update', { taskId, updates }),
    delete: (taskId: string) => ipcRenderer.invoke('tasks:delete', taskId),
    deleteAgentNote: (taskId: string, noteId: string) =>
      ipcRenderer.invoke('tasks:delete-agent-note', { taskId, noteId }),
    addAgentNote: (taskId: string, content: string) =>
      ipcRenderer.invoke('tasks:add-agent-note', { taskId, content }),
  }
}

// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    if (process.env.NODE_ENV === 'development') console.error(error)
  }
} else {
  window.electron = electronAPI
  // @ts-expect-error types mismatch between implementation and declaration
  window.api = api
}
