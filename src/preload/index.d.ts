import { ElectronAPI } from '@electron-toolkit/preload'

/**
 * Type definitions for Nimbus preload API
 */

// Power states
export type PowerState = 'active' | 'idle' | 'locked' | 'suspended'

// Recording states
export type RecordingStatus = 'recording' | 'paused' | 'stopped'

// Permissions status
export interface PermissionsStatus {
  screenRecording: 'granted' | 'denied' | 'not-determined'
  accessibility: 'granted' | 'denied' | 'not-determined'
}

// Sync status
export interface SyncStatus {
  isOnline: boolean
  state: 'idle' | 'syncing' | 'paused' | 'error'
  connectionType: 'wifi' | 'cellular' | 'ethernet' | 'unknown'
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
  // Legacy fields returned by older sync handlers.
  synced?: number
  pending?: number
  lastSync?: string | null
}

// Tray status
export interface TrayStatus {
  state: 'recording' | 'paused' | 'syncing' | 'error'
  captureCount: number
  lastSyncTime: Date | null
}

// Settings
export interface AppSettings {
  captureEnabled: boolean
  questionMode: 'curious' | 'interactive' | 'off'
  blockedApps: string[]
  blockedUrls: string[]
  sensitiveDetection: boolean
  retentionDays: number
}

// Window API
interface WindowAPI {
  minimize: () => Promise<void>
  maximize: () => Promise<boolean>
  close: () => Promise<void>
  isMaximized: () => Promise<boolean>
  isFullScreen: () => Promise<boolean>
  getTrafficLightPosition: () => Promise<{ x: number; y: number }>
  hide: () => Promise<void>
  show: () => Promise<void>
  onFullScreenChanged: (callback: (isFullScreen: boolean) => void) => () => void
}

// Floating window API
interface FloatingAPI {
  show: (options?: { hideMain?: boolean }) => Promise<void>
  hide: () => Promise<void>
  minimize: () => Promise<void>
  setMode: (mode: 'compact' | 'question') => Promise<void>
}

// Recording API
interface RecordingControlResponse {
  success: boolean
  state?: string
  error?: string
  // Legacy alias for aiSessionId (kept for compatibility)
  workflowId?: string | null
  workflowSessionId?: string | null
  aiSessionId?: string | null
}

interface RecordingAPI {
  start: (payload?: { workflowName?: string }) => Promise<RecordingControlResponse>
  stop: () => Promise<RecordingControlResponse>
  pause: () => Promise<RecordingControlResponse>
  resume: () => Promise<RecordingControlResponse>
  getStatus: () => Promise<RecordingStatus>
  onAutoStopped: (callback: (data: { reason: string }) => void) => () => void
}

// Session (Workflow lifecycle) API
interface SessionAPI {
  start: () => Promise<RecordingControlResponse>
  stop: () => Promise<RecordingControlResponse>
  getState: () => Promise<unknown>
  onStarted: (callback: (payload: { sessionId: string }) => void) => () => void
  onProcessing: (callback: (payload: { sessionId: string }) => void) => () => void
  onCompleted: (callback: (payload: {
    sessionId: string
    summary: {
      summary: string
      taskCount: number
      platformCount: number
    }
  }) => void) => () => void
  onError: (callback: (payload: { sessionId: string; error: string }) => void) => () => void
}

// AI Analysis API
interface AIAPI {
  getLatestAnalysis: () => Promise<unknown>
  getAnalysesForWorkflow: (workflowId: string) => Promise<unknown>
  getStatus: () => Promise<string>
  getAnalysisForCapture: (captureId: string) => Promise<{
    id: string
    understanding: string
    confidence: number
    understanding_changed: number
    latency_ms: number
    created_at: number
  } | null>
  onNewAnalysis: (callback: (analysis: {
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
  }) => void) => () => void
  onStatusChange: (callback: (status: string) => void) => () => void
}

// Capture Engine API
interface CaptureEngineAPI {
  start: () => Promise<{ success: boolean; state?: string }>
  stop: () => Promise<{ success: boolean; state?: string }>
  pause: () => Promise<{ success: boolean; state?: string }>
  resume: () => Promise<{ success: boolean; state?: string }>
  manualCapture: () => Promise<boolean>
  getState: () => Promise<RecordingStatus>
  getStatistics: () => Promise<Record<string, unknown>>
  getConfig: () => Promise<Record<string, unknown>>
  getStatus: () => Promise<Record<string, unknown>>
  updateConfig: (config: Record<string, unknown>) => Promise<Record<string, unknown>>
  resetStatistics: () => Promise<Record<string, unknown>>
  addBlockedApp: (bundleId: string) => Promise<Record<string, unknown>>
  removeBlockedApp: (bundleId: string) => Promise<Record<string, unknown>>
  addBlockedUrl: (pattern: string) => Promise<Record<string, unknown>>
  removeBlockedUrl: (pattern: string) => Promise<Record<string, unknown>>
  getBlockedApps: () => Promise<Record<string, unknown>>
  getBlockedUrls: () => Promise<Record<string, unknown>>
  onStateChange: (callback: (state: RecordingStatus) => void) => () => void
  onStatisticsUpdate: (callback: (stats: Record<string, unknown>) => void) => () => void
  onCaptureSaved: (callback: (metadata: Record<string, unknown>) => void) => () => void
  onCaptureError: (callback: (error: { message: string; stack?: string }) => void) => () => void
  onPrivacyBlock: (callback: (app: Record<string, unknown>) => void) => () => void
}

// Captures API
interface CapturesAPI {
  get: (options?: { limit?: number; offset?: number }) => Promise<unknown[]>
  delete: (id: string) => Promise<{ success: boolean }>
}

// Settings API
interface SettingsAPI {
  get: () => Promise<AppSettings>
  update: (settings: Partial<AppSettings>) => Promise<{ success: boolean }>
}

// Sync API
interface SyncAPI {
  getStatus: () => Promise<SyncStatus>
  getConfig: () => Promise<Record<string, unknown> | null>
  getTimeSinceSync: () => Promise<string | null>
  start: () => Promise<{ success: boolean; error?: string }>
  stop: () => Promise<{ success: boolean; error?: string }>
  pause: () => Promise<{ success: boolean; error?: string }>
  resume: () => Promise<{ success: boolean; error?: string }>
  forceSync: () => Promise<{ success: boolean; error?: string }>
  updateConfig: (config: Record<string, unknown>) => Promise<{ success: boolean; error?: string }>
  onStatusUpdate: (callback: (status: SyncStatus) => void) => () => void
  onProgressUpdate: (
    callback: (progress: {
      total: number
      uploaded: number
      confirmed: number
      captureIds: string[]
    }) => void
  ) => () => void
  onError: (callback: (error: { message: string; captureIds?: string[] }) => void) => () => void
  onBatchComplete: (callback: (result: { synced: number; failed: number }) => void) => () => void
  onNetworkChange: (
    callback: (status: { isOnline: boolean; connectionType: string }) => void
  ) => () => void
}

// Tray API
interface TrayAPI {
  getStatus: () => Promise<TrayStatus>
}

// Permissions API
interface PermissionsAPI {
  check: () => Promise<PermissionsStatus>
  requestScreenRecording: () => Promise<boolean>
  requestAccessibility: () => Promise<boolean>
  finalizeAndRelaunch: () => Promise<{ success: boolean; error?: string }>
  onStaleAfterUpdate: (callback: () => void) => () => void
}

// App API
interface AppAPI {
  getVersion: () => Promise<string>
  getName: () => Promise<string>
  getPath: (name: string) => Promise<string>
  getLogPath: () => Promise<string>
  getLogFiles: () => Promise<string[]>
  openLogDirectory: () => Promise<void>
}

// Screen display info
export interface ScreenInfo {
  id: string
  name: string
  primary: boolean
  width: number
  height: number
}

// Screens API
interface ScreensAPI {
  getAll: () => Promise<ScreenInfo[]>
  onChanged: (callback: () => void) => () => void
}

// Glass API (macOS Liquid Glass)
interface GlassAPI {
  isSupported: () => Promise<boolean>
  getPlatformInfo: () => Promise<{
    platform: string
    supported: boolean
    enabled: boolean
    reducedTransparency: boolean
  }>
}

// Auth Types
export interface AuthUser {
  id: string
  email: string
  emailVerified: boolean
  primaryAuthProvider?: string
  authProviders?: string[]
  createdAt?: string
  updatedAt?: string
}

export interface AuthTokens {
  accessToken: string
  idToken: string
  refreshToken: string
  expiresAt: number
}

export interface SignUpResult {
  user: AuthUser
  userConfirmed: boolean
  codeDeliveryDetails?: {
    destination: string
    medium: 'EMAIL' | 'SMS'
  }
}

export interface SignInResult {
  user: AuthUser
  tokens: AuthTokens
}

export interface ForgotPasswordResult {
  codeDeliveryDetails: {
    destination: string
    medium: 'EMAIL' | 'SMS'
  }
}

export interface AuthError {
  code: string
  message: string
}

// Auth API
interface AuthAPI {
  signUp: (input: { email: string; password: string }) => Promise<SignUpResult>
  confirmSignUp: (input: { email: string; code: string }) => Promise<void>
  resendConfirmation: (email: string) => Promise<void>
  signIn: (input: { email: string; password: string }) => Promise<SignInResult>
  signInWithGoogle: () => Promise<{ success: boolean }>
  signOut: () => Promise<void>
  getCurrentUser: () => Promise<AuthUser | null>
  refreshToken: () => Promise<AuthTokens>
  forgotPassword: (input: { email: string }) => Promise<ForgotPasswordResult>
  resetPassword: (input: { email: string; code: string; newPassword: string }) => Promise<void>
  requestPasswordChangeNonce: (input: { oldPassword: string }) => Promise<void>
  confirmPasswordChange: (input: { newPassword: string; nonce: string }) => Promise<void>
  completePasswordRecovery: (input: { newPassword: string }) => Promise<void>
  changeEmail: (input: { oldPassword: string; newEmail: string }) => Promise<void>
  getTokens: () => Promise<AuthTokens | null>
  getAccessToken: () => Promise<string | null>
  isStorageSecure: () => Promise<boolean>
  onAuthStateChange: (callback: (isAuthenticated: boolean) => void) => () => void
  onOAuthError: (callback: (error: { message: string }) => void) => () => void
  onAuthCallbackEvent: (
    callback: (event: { flow: 'oauth' | 'recovery' | 'email_change' | 'unknown' }) => void
  ) => () => void
  getPendingAuthCallbackEvent: () => Promise<
    { flow: 'oauth' | 'recovery' | 'email_change' | 'unknown' } | null
  >
}

// ============================================
// Local Storage Types
// ============================================

export type LocalSyncStatus = 'pending' | 'syncing' | 'synced' | 'failed'
export type QueuePriority = 'immediate' | 'standard' | 'background'

export interface LocalCapture {
  id: string
  timestamp: number
  screenshot_path: string | null
  active_app: string | null
  active_url: string | null
  trigger_type: string
  mouse_position: string | null
  created_at: number
  sync_status: LocalSyncStatus
  sync_attempts: number
  last_sync_attempt: number | null
  workflow_id?: string | null
  workflow_name?: string | null
}

export interface LocalSettings {
  storage_limit_gb: number
  auto_cleanup_enabled: boolean
  cleanup_after_days: number
  backup_interval_hours: number
  last_backup_at: number | null
  question_mode: 'curious' | 'interactive' | 'off'
  error_reporting_enabled: boolean
  analytics_enabled: boolean
}

export interface StorageMetrics {
  total_storage_bytes: number
  total_storage_gb: number
  captures_count: number
  pending_sync_count: number
  syncing_count: number
  failed_sync_count: number
  synced_count: number
  storage_limit_gb: number
  storage_used_percent: number
}

export interface SaveCapturePayload {
  timestamp: number
  screenshotBase64: string
  activeApp?: { bundle_id: string; name: string; window_title: string }
  activeUrl?: string
  triggerType: 'click' | 'keypress' | 'app_switch' | 'url_change' | 'periodic'
  mousePosition?: { x: number; y: number }
  priority?: QueuePriority
  workflowId?: string | null
}

export interface GetCapturesOptions {
  limit?: number
  offset?: number
  syncStatus?: LocalSyncStatus
  fromTimestamp?: number
  toTimestamp?: number
  order?: 'asc' | 'desc'
  workflowId?: string | null
}

export interface WorkflowSessionSummary {
  id: string
  name: string
  started_at: number
  ended_at: number | null
  created_at: number
  capture_count: number
  analysis_count: number
  status: 'recording' | 'processing' | 'completed' | 'error'
  ai_summary: string | null
}

// Backward-compatible alias while internals migrate.
export type TaskSessionSummary = WorkflowSessionSummary

export interface GetCapturesResult {
  captures: LocalCapture[]
  total: number
  hasMore: boolean
}

export interface SaveCaptureResult {
  success: boolean
  capture?: LocalCapture
  error?: string
}

export interface CleanupResult {
  capturesDeleted: number
  screenshotsDeleted: number
  bytesFreed: number
}

export interface EnforceLimitResult {
  capturesDeleted: number
  bytesFreed: number
}

// ============================================
// Question Types
// ============================================

export type QuestionStatus = 'pending' | 'answered' | 'expired' | 'dismissed'

export interface Question {
  id: string
  user_id: string
  workflow_id: string
  analysis_id?: string
  capture_id?: string
  question_text: string
  suggested_answers?: string[]
  status: QuestionStatus
  answer?: string
  answered_at?: number
  created_at: number
  expires_at: number
  capture?: {
    id: string
    screenshot_path?: string
    active_app?: {
      bundle_id: string | null
      name: string
      window_title: string
    }
    timestamp: number
  }
}

export interface QuestionStats {
  total: number
  pending: number
  answered: number
  expired: number
  dismissed: number
  answeredToday: number
  askedToday: number
}

export interface GetPendingQuestionsResult {
  questions: Question[]
  count: number
}

// Questions API
interface QuestionsAPI {
  getPending: (options?: { limit?: number; offset?: number }) =>
    Promise<GetPendingQuestionsResult>
  getQuestion: (questionId: string) => Promise<Question | null>
  answer: (questionId: string, answer: string) => Promise<{ success: boolean; error?: string }>
  dismiss: (questionId: string) => Promise<{ success: boolean; error?: string }>
  snooze: (questionId: string, hours?: number) => Promise<{ success: boolean; error?: string }>
  getStats: () => Promise<QuestionStats>
  getPendingCount: () => Promise<number>
  onNewQuestion: (callback: (question: Question) => void) => () => void
  onShowPanel: (callback: (question: Question) => void) => () => void
  onQuestionAnswered: (callback: (data: { questionId: string; answer: string }) => void) => () => void
  onQuestionsUpdated: (callback: () => void) => () => void
}

// ============================================
// Tasks Types
// ============================================

export interface Task {
  id: string
  user_id: string
  name: string
  description: string
  first_seen_at: number
  last_seen_at: number
  occurrence_count: number
  platforms: string[]
  confidence: number
  user_verified: boolean
}

// Task detail data returned by the get-detail endpoint
export interface TaskDetailData {
  task: {
    id: string
    name: string
    description: string
    confidence: number
    occurrence_count: number
    user_verified: boolean
    first_seen_at?: string
    last_seen_at?: string
    platforms: Array<{
      id: string
      name: string
      type: string
      identifiers: { bundleIds?: string[]; domains?: string[] }
      knowledge: string
    }>
  }
  agent_notes: Array<{
    id: string
    content: string
    source: string | null
    created_at: string
  }>
  executions: Array<{
    id: string
    workflow_id: string
    workflow_name: string | null
    workflow_started_at: string
    started_at: string
    context: {
      specificGoal?: string
      inputs?: string[]
      outcome?: string
    } | null
    steps: Array<{
      id: string
      position: number
      description: string
      captureId: string | null
      screenshotBase64?: string | null
    }>
  }>
}

// Workflows API
interface WorkflowsAPI {
  getAll: () => Promise<{ success: boolean; tasks?: Task[]; error?: string }>
  getDetail: (taskId: string) => Promise<{ success: boolean; data?: TaskDetailData; error?: string }>
  update: (taskId: string, updates: {
    name?: string
    description?: string
    user_verified?: boolean
  }) => Promise<{ success: boolean; error?: string }>
  delete: (workflowId: string) => Promise<{ success: boolean; error?: string }>
  deleteAgentNote: (taskId: string, noteId: string) => Promise<{ success: boolean; error?: string }>
  addAgentNote: (taskId: string, content: string) => Promise<{ success: boolean; note?: { id: string; content: string; source: string; created_at: string }; error?: string }>
}

// Backward-compatible alias while internals migrate.
type TasksAPI = WorkflowsAPI

// ============================================
// Platforms Types
// ============================================

export interface PlatformSummary {
  id: string
  user_id: string
  name: string
  type: 'app' | 'website' | 'both'
  identifiers: { bundleIds?: string[]; domains?: string[] }
  knowledge: string
  first_seen_at: number
  last_seen_at: number
  workflow_count: number
}

// Platforms API
interface PlatformsAPI {
  getAll: () => Promise<{ success: boolean; platforms?: PlatformSummary[]; error?: string }>
}

// Usage Tracking API
export interface UsageSummary {
  usedPercent: number
  quotaExceeded: boolean
  periodStart: string
  periodEnd: string
  daysRemaining: number
}

interface UsageAPI {
  getCurrent: () => Promise<{ success: boolean; data?: UsageSummary; error?: string }>
  onQuotaExceeded: (callback: (data: { periodEnd: string }) => void) => () => void
}

// Subscription API
interface SubscriptionAPI {
  createCheckout: () => Promise<{ success: boolean; error?: string }>
  createPortal: () => Promise<{ success: boolean; error?: string }>
  getStatus: () => Promise<{
    success: boolean
    data?: { plan: string; status: string; currentPeriodEnd?: string }
    error?: string
  }>
}

// API Keys API
interface ApiKeysAPI {
  generate: () => Promise<{ success: boolean; key?: string; error?: string }>
}

// ============================================
// Chat Types
// ============================================

export interface ChatReference {
  type: 'task' | 'platform' | 'workflow'
  id: string
  name: string
  description: string
}

export interface ChatWorkflowOption {
  id: string
  name: string
  started_at: number
  ended_at: number | null
  capture_count: number
  analysis_count: number
  status: 'recording' | 'processing' | 'completed' | 'error' | 'unknown'
}

export interface ChatWorkflowSummary {
  id: string
  name: string
  started_at: number
  ended_at: number | null
  capture_count: number
  analysis_count: number
  status: 'recording' | 'processing' | 'completed' | 'error' | 'unknown'
  summary: string | null
  source: 'local' | 'cloud' | 'merged'
}

export interface ChatWorkflowDetail {
  workflow: ChatWorkflowSummary
  tasks: Array<{ id: string; name: string; description: string; confidence: number }>
  platforms: Array<{ id: string; name: string; type: string; knowledge: string }>
  analyses: Array<{ id: string; understanding: string; confidence: number; created_at: number }>
  questions: Array<{ id: string; question_text: string; status: string }>
}

export interface ChatMessagePayload {
  id: string
  role: 'user' | 'assistant'
  content: string
  timestamp: number
  references?: ChatReference[]
}

export interface ChatResponse {
  success: boolean
  message?: ChatMessagePayload
  error?: string
  workflowOptions?: ChatWorkflowOption[]
  selectedWorkflowId?: string | null
  workflowSelectionSuggested?: boolean
  workflowDigest?: {
    total: number
    workflows: ChatWorkflowSummary[]
  }
  selectedWorkflowDetail?: ChatWorkflowDetail | null
}

// Chat API
interface ChatAPI {
  send: (
    message: string,
    history: ChatMessagePayload[],
    options?: { selectedWorkflowId?: string | null }
  ) => Promise<ChatResponse>
  clear: () => Promise<{ success: boolean }>
  // Streaming
  sendStream: (
    message: string,
    history: ChatMessagePayload[],
    options?: { selectedWorkflowId?: string | null }
  ) => Promise<{ streamId: string }>
  onStreamChunk: (callback: (data: { streamId: string; chunk: string }) => void) => () => void
  onStreamDone: (callback: (data: { streamId: string; response: ChatResponse }) => void) => () => void
  onStreamError: (callback: (data: { streamId: string; error: string }) => void) => () => void
  // Persistence via electron-store (bypasses localStorage 5MB limit)
  getStore: (key: string) => Promise<unknown>
  setStore: (key: string, value: unknown) => Promise<{ success: boolean; error?: string }>
}

// Workflow Detail Data (returned by getWorkflowDetail)
export interface WorkflowDetailTask {
  id: string
  name: string
  description: string
  confidence: number
  occurrenceCount: number
  userVerified: boolean
  context: { specificGoal?: string; inputs?: string[]; outcome?: string } | null
  steps: Array<{ id: string; position: number; description: string; captureId: string | null }>
  platforms: Array<{ id: string; name: string; type: string; identifiers: Record<string, unknown>; knowledge: string }>
}

export interface WorkflowDetailPlatform {
  id: string
  name: string
  type: string
  identifiers: Record<string, unknown>
  knowledge: string
  workflowCount: number
}

export interface WorkflowDetailAnalysis {
  id: string
  workflow_id: string
  capture_id: string
  position: number
  raw_response: string
  understanding: string
  confidence: number
  understanding_changed: number
  input_context: string
  latency_ms: number
  tokens_used: string
  sync_status: string
  created_at: number
}

export interface WorkflowDetailQuestion {
  id: string
  user_id: string
  workflow_id: string
  analysis_id: string | null
  question_text: string
  suggested_answers: string | null
  status: QuestionStatus
  answer: string | null
  answered_at: number | null
  expires_at: number | null
  created_at: number
}

export interface WorkflowDetailMeta {
  id: string
  name: string
  status: 'recording' | 'processing' | 'completed' | 'error'
  started_at: number
  ended_at: number | null
  capture_count: number
  analysis_count: number
  ai_summary: string | null
}

export interface WorkflowDetailData {
  workflow: WorkflowDetailMeta | null
  tasks: WorkflowDetailTask[]
  platforms: WorkflowDetailPlatform[]
  analyses: WorkflowDetailAnalysis[]
  questions: WorkflowDetailQuestion[]
}

// Storage API
interface StorageAPI {
  // Capture operations
  saveCapture: (payload: SaveCapturePayload) => Promise<SaveCaptureResult>
  getCaptures: (options?: GetCapturesOptions) => Promise<GetCapturesResult>
  getCapture: (captureId: string) => Promise<LocalCapture | null>
  deleteCapture: (captureId: string) => Promise<boolean>
  getScreenshot: (captureId: string) => Promise<string | null>

  // Workflow detail (Prompt B data)
  getWorkflowDetail: (workflowId: string) => Promise<WorkflowDetailData>

  // Workflow operations
  deleteWorkflow: (workflowId: string) => Promise<{ success: boolean; error?: string }>
  deleteAllWorkflows: () => Promise<{ success: boolean; deletedCount?: number; error?: string }>

  // Workflow sessions
  workflowSessions: {
    start: (payload: { name: string }) => Promise<{
      success: boolean
      session?: WorkflowSessionSummary
      error?: string
    }>
    end: (sessionId?: string) => Promise<{
      success: boolean
      session?: WorkflowSessionSummary | null
      error?: string
    }>
    delete: (sessionId: string) => Promise<{
      success: boolean
      error?: string
    }>
    getActive: () => Promise<WorkflowSessionSummary | null>
    list: () => Promise<WorkflowSessionSummary[]>
    rename: (sessionId: string, name: string) => Promise<{
      success: boolean
      error?: string
    }>
    onChanged: (callback: () => void) => () => void
  }

  // Legacy task session alias
  taskSessions: {
    start: (payload: { name: string }) => Promise<{
      success: boolean
      session?: WorkflowSessionSummary
      error?: string
    }>
    end: (sessionId?: string) => Promise<{
      success: boolean
      session?: WorkflowSessionSummary | null
      error?: string
    }>
    delete: (sessionId: string) => Promise<{
      success: boolean
      error?: string
    }>
    getActive: () => Promise<WorkflowSessionSummary | null>
    list: () => Promise<WorkflowSessionSummary[]>
    rename: (sessionId: string, name: string) => Promise<{
      success: boolean
      error?: string
    }>
    onChanged: (callback: () => void) => () => void
  }

  // Sync queue operations
  getSyncQueue: (batchSize?: number) => Promise<{
    items: Array<{ id: number; capture_id: string; priority: QueuePriority; created_at: number }>
    captures: LocalCapture[]
  }>
  markSynced: (captureIds: string | string[]) => Promise<void>
  markFailed: (captureIds: string | string[]) => Promise<void>
  requeueFailed: (maxAttempts?: number) => Promise<number>

  // Storage metrics
  getStats: () => Promise<StorageMetrics>

  // Settings
  getSettings: () => Promise<LocalSettings>
  updateSettings: (settings: Partial<LocalSettings>) => Promise<LocalSettings>

  // Maintenance
  backup: () => Promise<boolean>
  cleanup: () => Promise<CleanupResult>
  enforceLimit: () => Promise<EnforceLimitResult>

  // Retention
  setRetentionDays: (days: number) => Promise<void>
  renewRetention: (payload: { captureIds?: string[]; olderThanMs?: number }) => Promise<{ renewed: number }>
  onExpiringCaptures: (callback: (data: {
    count: number
    oldestDate: number
    newestDate: number
    captureIds: string[]
  }) => void) => () => void
}

// Auto-Updater API
export interface UpdateProgress {
  percent: number
  bytesPerSecond: number
  transferred: number
  total: number
}

export interface UpdateAvailableInfo {
  version: string
  releaseNotes?: unknown
  releaseDate?: string
}

interface UpdaterAPI {
  check: () => Promise<unknown>
  download: () => Promise<unknown>
  install: () => void
  onChecking: (callback: () => void) => () => void
  onAvailable: (callback: (info: UpdateAvailableInfo) => void) => () => void
  onNotAvailable: (callback: () => void) => () => void
  onProgress: (callback: (progress: UpdateProgress) => void) => () => void
  onDownloaded: (callback: (info: { version: string }) => void) => () => void
  onError: (callback: (error: { message: string }) => void) => () => void
}

// Shell API
interface ShellAPI {
  openExternal: (url: string) => Promise<boolean>
}

// Main Nimbus API interface
interface NimbusAPI {
  // Namespaced APIs
  window: WindowAPI
  floating: FloatingAPI
  recording: RecordingAPI
  session: SessionAPI
  ai: AIAPI
  captureEngine: CaptureEngineAPI
  captures: CapturesAPI
  settings: SettingsAPI
  sync: SyncAPI
  tray: TrayAPI
  permissions: PermissionsAPI
  app: AppAPI
  auth: AuthAPI
  storage: StorageAPI
  questions: QuestionsAPI
  workflows: WorkflowsAPI
  tasks: TasksAPI
  platforms: PlatformsAPI
  apiKeys: ApiKeysAPI
  usage: UsageAPI
  subscription: SubscriptionAPI
  glass: GlassAPI
  screens: ScreensAPI
  chat: ChatAPI
  updater: UpdaterAPI
  shell: ShellAPI

  // Legacy recording controls (for backward compatibility)
  startRecording: () => Promise<RecordingControlResponse>
  stopRecording: () => Promise<RecordingControlResponse>
  pauseRecording: () => Promise<RecordingControlResponse>
  resumeRecording: () => Promise<RecordingControlResponse>
  getRecordingStatus: () => Promise<RecordingStatus>

  // Legacy capture methods (for backward compatibility)
  getCaptures: (options?: { limit?: number; offset?: number }) => Promise<unknown[]>
  deleteCapture: (id: string) => Promise<{ success: boolean }>

  // Legacy settings methods (for backward compatibility)
  getSettings: () => Promise<AppSettings>
  updateSettings: (settings: Partial<AppSettings>) => Promise<{ success: boolean }>

  // Legacy sync method (for backward compatibility)
  getSyncStatus: () => Promise<SyncStatus>

  // Event listeners
  onRecordingStatusChange: (callback: (status: RecordingStatus) => void) => () => void
  onSyncProgress: (callback: (progress: { synced: number; pending: number }) => void) => () => void
  onCaptureCountUpdate: (callback: (count: number) => void) => () => void
  onPowerStateChange: (callback: (state: { state: PowerState }) => void) => () => void
  onIdleStateChange: (callback: (state: { isIdle: boolean; idleTime: number }) => void) => () => void
  onBatteryChange: (callback: (state: { isOnBattery: boolean }) => void) => () => void
  onTrayStatusUpdate: (callback: (state: { state: string }) => void) => () => void
  onToggleSidebar: (callback: () => void) => () => void
  onNavigate: (callback: (path: string) => void) => () => void
}

declare global {
  interface Window {
    electron: ElectronAPI
    api: NimbusAPI
  }
}
