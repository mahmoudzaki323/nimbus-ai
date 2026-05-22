import type { APIGatewayProxyEvent, APIGatewayProxyResult, Context } from 'aws-lambda'

// ============================================================================
// Request Types
// ============================================================================

/**
 * Authenticated user context extracted from Cognito JWT
 */
export interface AuthContext {
  userId: string
  email: string
  sub: string // Cognito sub (user pool user id)
  apiKeyName?: string
}

/**
 * Extended API Gateway event with typed auth context
 */
export interface AuthenticatedEvent extends APIGatewayProxyEvent {
  auth: AuthContext
}

/**
 * Lambda handler type for authenticated endpoints
 */
export type AuthenticatedHandler = (
  event: AuthenticatedEvent,
  context: Context
) => Promise<APIGatewayProxyResult>

// ============================================================================
// Response Types
// ============================================================================

/**
 * Standard API response wrapper
 */
export interface ApiResponse<T = unknown> {
  data?: T
  error?: ApiError
  meta?: ResponseMeta
}

/**
 * Error response format (matches Product_spec.md)
 */
export interface ApiError {
  code: ErrorCode
  message: string
  details?: ValidationError[]
}

/**
 * Validation error detail
 */
export interface ValidationError {
  field: string
  message: string
  code?: string
}

/**
 * Response metadata for pagination, etc.
 */
export interface ResponseMeta {
  page?: number
  limit?: number
  total?: number
  hasMore?: boolean
  requestId?: string
  took?: number
}

// ============================================================================
// Error Codes
// ============================================================================

export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'AUTHENTICATION_ERROR'
  | 'AUTHORIZATION_ERROR'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR'
  | 'SERVICE_UNAVAILABLE'
  | 'BAD_REQUEST'

// ============================================================================
// User Types
// ============================================================================

/**
 * User settings schema
 */
export interface UserSettings {
  capture_enabled: boolean
  question_mode: 'silent' | 'curious' | 'interactive' | 'off'
  blocked_apps: string[]
  blocked_urls: string[]
  sensitive_detection: boolean
  retention_days: number
}

/**
 * Subscription info schema
 */
export interface SubscriptionInfo {
  plan: 'free' | 'pro'
  status: 'active' | 'canceled' | 'past_due'
  currentPeriodEnd?: string
}

/**
 * User response type (safe for API responses)
 */
export interface UserResponse {
  id: string
  email: string
  createdAt: string
  settings: UserSettings
  subscription: SubscriptionInfo
}

/**
 * Request body for creating a user
 */
export interface CreateUserRequest {
  email: string
  cognitoSub: string
}

/**
 * Request body for updating user settings
 */
export interface UpdateUserSettingsRequest {
  capture_enabled?: boolean
  question_mode?: 'silent' | 'curious' | 'interactive' | 'off'
  blocked_apps?: string[]
  blocked_urls?: string[]
  sensitive_detection?: boolean
  retention_days?: number
}

// ============================================================================
// API Key Types
// ============================================================================

/**
 * API key response type (safe for API responses)
 */
export interface ApiKeyResponse {
  id: string
  name: string
  keyPrefix: string
  status: 'active' | 'revoked'
  createdAt: string
  lastUsedAt: string | null
  expiresAt: string | null
}

/**
 * API key creation response (includes full key, only returned once)
 */
export interface ApiKeyCreatedResponse extends ApiKeyResponse {
  key: string // Full API key, only shown on creation
}

/**
 * Request body for creating an API key
 */
export interface CreateApiKeyRequest {
  name: string
  expiresAt?: string // ISO 8601 date string
}

// ============================================================================
// Common Types
// ============================================================================

export interface PaginationParams {
  page?: number
  limit?: number
}

export interface SortParams {
  sortBy?: string
  sortOrder?: 'asc' | 'desc'
}

// Default values
export const DEFAULT_USER_SETTINGS: UserSettings = {
  capture_enabled: true,
  question_mode: 'curious',
  blocked_apps: [],
  blocked_urls: [],
  sensitive_detection: true,
  retention_days: 90,
}

export const DEFAULT_SUBSCRIPTION: SubscriptionInfo = {
  plan: 'free',
  status: 'active',
}

// ============================================================================
// Capture Types
// ============================================================================

/**
 * Active app context for a capture
 */
export interface ActiveApp {
  bundle_id: string | null
  name: string
  window_title: string
}

/**
 * Mouse position for a capture
 */
export interface MousePosition {
  x: number
  y: number
}

/**
 * Screen dimensions for a capture
 */
export interface ScreenDimensions {
  width: number
  height: number
  scale: number
}

/**
 * Trigger types for captures
 */
export type TriggerType = 'click' | 'keypress' | 'app_switch' | 'url_change' | 'periodic' | 'manual'

/**
 * Request to prepare upload - get presigned URLs
 */
export interface PrepareUploadRequest {
  captures: PrepareUploadCapture[]
}

export interface PrepareUploadCapture {
  id: string
  hash: string
  content_type: 'image/webp' | 'image/png' | 'image/jpeg'
  timestamp?: number
}

/**
 * Response from prepare upload
 */
export interface PrepareUploadResponse {
  uploads: UploadInfo[]
  existing: ExistingUploadInfo[]
  duplicates: string[] // IDs that were already ingested by capture ID
}

export interface UploadInfo {
  id: string
  upload_url: string // Presigned S3 URL for PUT
  screenshot_url: string // CloudFront URL for GET after upload
}

export interface ExistingUploadInfo {
  id: string
  screenshot_url: string
}

/**
 * Request to submit capture batch after S3 upload
 */
export interface CapturesBatchRequest {
  captures: CaptureMetadata[]
}

export interface CaptureMetadata {
  id: string
  timestamp: number // Unix ms
  screenshot_url: string
  screenshot_hash: string
  active_app?: ActiveApp | null
  active_url?: string | null
  trigger_type?: TriggerType
  mouse_position?: MousePosition | null
  keyboard_modifiers?: string[] | null
  screen_dimensions?: ScreenDimensions | null
  workflowId?: string | null
  position?: number | null
}

/**
 * Response from batch capture submission
 */
export interface CapturesBatchResponse {
  synced: number
  failed: FailedCapture[]
  cursor: number | null // Last synced timestamp for incremental sync
}

export type CaptureFailureCode =
  | 'VALIDATION_ERROR'
  | 'WORKFLOW_NOT_FOUND'
  | 'UNAUTHORIZED_WORKFLOW'
  | 'UNAUTHORIZED_CAPTURE'
  | 'UPLOAD_URL_EXPIRED'
  | 'S3_UPLOAD_MISSING'
  | 'INTERNAL_ERROR'

export interface FailedCapture {
  id: string
  reason: string
  code: CaptureFailureCode
  retryable: boolean
  retryStrategy?: 'REGENERATE_URL' | 'RETRY_LATER'
}

/**
 * SQS message format for OCR processing queue
 */
export interface CaptureProcessingMessage {
  capture_id: string
  user_id: string
  screenshot_url: string
  timestamp: number
  trigger_type: TriggerType | null
  priority: 'high' | 'standard' | 'low'
}

// ============================================================================
// Processing Worker Types
// ============================================================================

/**
 * Screen state classification types
 * Used to classify the current screen for context extraction
 */
export type ScreenState =
  | 'form'
  | 'list'
  | 'detail'
  | 'loading'
  | 'error'
  | 'confirmation'
  | 'navigation'
  | 'modal'
  | 'login'
  | 'unknown'

/**
 * App category classification
 */
export type AppCategory =
  | 'browser'
  | 'editor'
  | 'terminal'
  | 'communication'
  | 'productivity'
  | 'media'
  | 'system'
  | 'finance'
  | 'development'
  | 'other'

/**
 * Detected UI element from screenshot
 */
export interface UIElement {
  type: 'button' | 'input' | 'textbox' | 'link' | 'menu' | 'dropdown' | 'checkbox' | 'radio' | 'image' | 'text' | 'other'
  text?: string
  bounds?: {
    x: number
    y: number
    width: number
    height: number
  }
  confidence: number
}

/**
 * Result from OCR processing
 */
export interface OCRResult {
  text: string
  blocks: OCRBlock[]
  language?: string
  confidence: number
}

/**
 * Individual OCR text block
 */
export interface OCRBlock {
  text: string
  type: 'LINE' | 'WORD' | 'PAGE'
  confidence: number
  bounds?: {
    top: number
    left: number
    width: number
    height: number
  }
}

/**
 * Context extraction result
 */
export interface ContextExtractionResult {
  screenState: ScreenState
  appCategory: AppCategory
  pageSection?: string
  uiElements: UIElement[]
  keywords: string[]
  urlParts?: URLParts
}

/**
 * Parsed URL parts for classification
 */
export interface URLParts {
  domain: string
  path: string
  section?: string
  queryParams?: Record<string, string>
}

/**
 * Task detection result
 */
export interface TaskDetectionResult {
  isNewTask: boolean
  taskId?: string
  confidence: number
  reason: 'time_gap' | 'app_switch' | 'context_change' | 'continuation'
}

/**
 * Capture processing result
 */
export interface CaptureProcessingResult {
  captureId: string
  ocrText: string
  screenState: ScreenState
  appCategory: AppCategory
  uiElements: UIElement[]
  taskId?: string
  processedAt: Date
  processingTimeMs: number
}

// ============================================================================
// Understanding Layer Types
// ============================================================================

/**
 * Action types detected by the understanding layer
 */
export type ActionType =
  | 'click'
  | 'type'
  | 'navigate'
  | 'scroll'
  | 'select'
  | 'wait'
  | 'drag'
  | 'keyboard_shortcut'
  | 'unknown'

/**
 * Step action details
 */
export interface StepAction {
  type: ActionType
  target: string | null
  value: string | null
}

/**
 * Processed step with understanding data
 */
export interface ProcessedStep {
  captureId: string
  position: number
  action: StepAction
  intent: string
  reasoning: string
  expectedBefore: string
  expectedAfter: string
  alternativeTargets: string[]
  skipConditions: string[]
}

/**
 * Detected task from sequence analysis
 */
export interface DetectedTask {
  name: string
  startStep: number
  endStep: number
  intent: string
  confidence: number
}

/**
 * New reusable pattern detected
 */
export interface NewPattern {
  name: string
  steps: number[]
  description: string
  appsInvolved: string[]
}

/**
 * Reusable pattern from task detection
 */
export interface ReusablePattern {
  name: string
  stepRanges: number[][]
  description: string
}

/**
 * Understanding pipeline result
 */
export interface UnderstandingResult {
  steps: ProcessedStep[]
  tasks: DetectedTask[]
  newPatterns: NewPattern[]
  reusablePatterns: ReusablePattern[]
  totalInputTokens: number
  totalOutputTokens: number
  totalLatencyMs: number
  usedAI: boolean
}
