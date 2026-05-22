import { z } from 'zod'
import type { ValidationError } from '../types/api.js'
import { ValidationApiError, BadRequestError } from './errors.js'

/**
 * Parse and validate request body against a Zod schema
 */
export function validateBody<T>(body: string | null, schema: z.ZodSchema<T>): T {
  if (!body) {
    throw new BadRequestError('Request body is required')
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    throw new BadRequestError('Invalid JSON in request body')
  }

  const result = schema.safeParse(parsed)

  if (!result.success) {
    const errors = formatZodErrors(result.error)
    throw new ValidationApiError('Validation failed', errors)
  }

  return result.data
}

/**
 * Parse and validate query string parameters
 */
export function validateQuery<T>(
  queryParams: Record<string, string | undefined> | null,
  schema: z.ZodSchema<T>
): T {
  const result = schema.safeParse(queryParams || {})

  if (!result.success) {
    const errors = formatZodErrors(result.error)
    throw new ValidationApiError('Invalid query parameters', errors)
  }

  return result.data
}

/**
 * Parse and validate path parameters
 */
export function validatePath<T>(
  pathParams: Record<string, string | undefined> | null,
  schema: z.ZodSchema<T>
): T {
  const result = schema.safeParse(pathParams || {})

  if (!result.success) {
    const errors = formatZodErrors(result.error)
    throw new ValidationApiError('Invalid path parameters', errors)
  }

  return result.data
}

/**
 * Convert Zod validation errors to our API format
 */
function formatZodErrors(error: z.ZodError): ValidationError[] {
  return error.errors.map((err) => ({
    field: err.path.join('.'),
    message: err.message,
    code: err.code,
  }))
}

// ============================================================================
// Common Validation Schemas
// ============================================================================

/**
 * UUID validation
 */
export const uuidSchema = z.string().uuid('Invalid UUID format')

/**
 * Email validation
 */
export const emailSchema = z.string().email('Invalid email format')

/**
 * Pagination query parameters
 */
export const paginationSchema = z.object({
  page: z
    .string()
    .optional()
    .transform((val) => (val ? parseInt(val, 10) : 1))
    .refine((val) => val >= 1, 'Page must be at least 1'),
  limit: z
    .string()
    .optional()
    .transform((val) => (val ? parseInt(val, 10) : 20))
    .refine((val) => val >= 1 && val <= 100, 'Limit must be between 1 and 100'),
})

/**
 * User settings update schema
 */
export const userSettingsUpdateSchema = z
  .object({
    capture_enabled: z.boolean().optional(),
    question_mode: z.enum(['silent', 'curious', 'interactive', 'off']).optional(),
    blocked_apps: z.array(z.string()).optional(),
    blocked_urls: z.array(z.string()).optional(),
    sensitive_detection: z.boolean().optional(),
    retention_days: z
      .number()
      .int()
      .min(30, 'Minimum retention is 30 days')
      .max(365, 'Maximum retention is 365 days')
      .optional(),
  })
  .strict()

/**
 * Create user request schema
 */
export const createUserSchema = z
  .object({
    email: emailSchema,
    cognitoSub: z.string().min(1, 'Cognito sub is required'),
  })
  .strict()

/**
 * Create API key request schema
 */
export const createApiKeySchema = z
  .object({
    name: z
      .string()
      .min(1, 'Name is required')
      .max(255, 'Name must be 255 characters or less'),
    expiresAt: z
      .string()
      .datetime('Invalid date format. Use ISO 8601.')
      .optional()
      .refine(
        (val) => !val || new Date(val) > new Date(),
        'Expiration date must be in the future'
      )
      .refine(
        (val) => !val || new Date(val) <= new Date(Date.now() + 730 * 24 * 60 * 60 * 1000),
        'Expiration date cannot be more than 730 days in the future'
      ),
  })
  .strict()

/**
 * API key ID path parameter
 */
export const apiKeyIdSchema = z.object({
  id: uuidSchema,
})

// ============================================================================
// Capture Validation Schemas
// ============================================================================

/**
 * Trigger type enum
 */
export const triggerTypeSchema = z.enum([
  'click',
  'keypress',
  'app_switch',
  'url_change',
  'periodic',
  'manual',
])

/**
 * Content type for screenshots
 */
export const contentTypeSchema = z.enum(['image/webp', 'image/png', 'image/jpeg'])

/**
 * Active app schema
 */
export const activeAppSchema = z.object({
  bundle_id: z.string().max(255).nullable(),
  name: z.string().min(1).max(255),
  window_title: z.string().max(500),
})

/**
 * Mouse position schema
 */
export const mousePositionSchema = z.object({
  x: z.number().int().min(0),
  y: z.number().int().min(0),
})

/**
 * Screen dimensions schema
 */
export const screenDimensionsSchema = z.object({
  width: z.number().int().min(1).max(10000),
  height: z.number().int().min(1).max(10000),
  scale: z.number().min(0.1).max(10),
})

/**
 * Single capture for prepare-upload request
 */
export const prepareUploadCaptureSchema = z.object({
  id: uuidSchema,
  hash: z
    .string()
    .regex(/^[a-fA-F0-9]{64}$/, 'Hash must be a 64-character hex string (SHA-256)'),
  content_type: contentTypeSchema,
  timestamp: z
    .number()
    .int()
    .min(1000000000000, 'Timestamp must be in milliseconds')
    .max(9999999999999, 'Timestamp too large')
    .optional(),
})

/**
 * Prepare upload request schema
 */
export const prepareUploadRequestSchema = z
  .object({
    captures: z
      .array(prepareUploadCaptureSchema)
      .min(1, 'At least one capture is required')
      .max(100, 'Maximum 100 captures per batch'),
  })
  .strict()

/**
 * Capture metadata for batch submission
 */
export const captureMetadataSchema = z.object({
  id: uuidSchema,
  timestamp: z
    .number()
    .int()
    .min(1000000000000, 'Timestamp must be in milliseconds')
    .max(9999999999999, 'Timestamp too large'),
  screenshot_url: z.string().url('Invalid screenshot URL'),
  screenshot_hash: z
    .string()
    .regex(/^[a-fA-F0-9]{64}$/, 'Hash must be a 64-character hex string'),
  active_app: activeAppSchema.nullable().optional(),
  active_url: z.string().url().max(2000).nullable().optional(),
  trigger_type: triggerTypeSchema.optional(),
  mouse_position: mousePositionSchema.nullable().optional(),
  keyboard_modifiers: z.array(z.string().max(20)).max(10).nullable().optional(),
  screen_dimensions: screenDimensionsSchema.nullable().optional(),
  workflowId: uuidSchema.nullable().optional(),
  position: z.number().int().min(0).nullable().optional(),
})

/**
 * Batch captures request schema
 */
export const capturesBatchRequestSchema = z
  .object({
    captures: z
      .array(captureMetadataSchema)
      .min(1, 'At least one capture is required')
      .max(100, 'Maximum 100 captures per batch'),
  })
  .strict()

// ============================================================================
// Workflow Validation Schemas
// ============================================================================

/**
 * Create workflow request schema
 */
export const createWorkflowSchema = z.object({
  id: uuidSchema,
  startedAt: z.string().datetime('Invalid date format. Use ISO 8601.'),
  name: z.string().max(255).optional(),
})

/**
 * Update workflow request schema
 */
export const updateWorkflowSchema = z.object({
  status: z.enum(['recording', 'processing', 'completed', 'error']),
  endedAt: z.string().datetime('Invalid date format. Use ISO 8601.').optional(),
  captureCount: z.number().int().min(0).optional(),
  analysisCount: z.number().int().min(0).optional(),
  totalTokensUsed: z.number().int().min(0).optional(),
  summary: z.string().max(10000).optional(),
  errorMessage: z.string().max(5000).optional(),
  name: z.string().max(255).optional(),
})

/**
 * Workflow ID path parameter
 */
export const workflowIdSchema = z.object({
  id: uuidSchema,
})

// ============================================================================
// Analysis Validation Schemas
// ============================================================================

/**
 * Single analysis payload schema
 */
export const analysisPayloadSchema = z.object({
  id: uuidSchema,
  workflowId: uuidSchema,
  captureId: uuidSchema,
  position: z.number().int().min(0),
  rawResponse: z.string(),
  understanding: z.string(),
  confidence: z.number().min(0).max(1),
  understandingChanged: z.boolean(),
  inputContext: z.record(z.unknown()),
  latencyMs: z.number().int().min(0),
  tokensUsed: z.record(z.unknown()),
  createdAt: z.string().datetime('Invalid date format. Use ISO 8601.'),
})

/**
 * Batch analyses request schema
 */
export const analysesBatchRequestSchema = z.object({
  analyses: z
    .array(analysisPayloadSchema)
    .min(1, 'At least one analysis is required')
    .max(100, 'Maximum 100 analyses per batch'),
})

// ============================================================================
// Session Results Validation Schemas
// ============================================================================

/**
 * Task payload schema
 */
export const taskPayloadSchema = z.object({
  id: uuidSchema,
  name: z.string().min(1).max(255),
  description: z.string().default(''),
  confidence: z.number().min(0).max(1),
  occurrenceCount: z.number().int().min(0),
  firstSeenAt: z.string().datetime(),
  lastSeenAt: z.string().datetime(),
})

/**
 * Task execution payload schema
 */
export const taskExecutionPayloadSchema = z.object({
  id: uuidSchema,
  taskId: uuidSchema,
  workflowId: uuidSchema,
  startPosition: z.number().int().min(0),
  endPosition: z.number().int().min(0),
  startedAt: z.string().datetime(),
  endedAt: z.string().datetime(),
  context: z.record(z.unknown()),
})

/**
 * Step payload schema
 */
export const stepPayloadSchema = z.object({
  id: uuidSchema,
  taskExecutionId: uuidSchema,
  captureId: uuidSchema,
  position: z.number().int().min(0),
  description: z.string(),
})

/**
 * Platform payload schema
 */
export const platformPayloadSchema = z.object({
  id: uuidSchema,
  name: z.string().min(1).max(255),
  type: z.enum(['app', 'website', 'both']),
  identifiers: z.record(z.unknown()),
  knowledge: z.string().default(''),
  firstSeenAt: z.string().datetime(),
  lastSeenAt: z.string().datetime(),
  workflowCount: z.number().int().min(0),
})

/**
 * Session results request schema (Prompt B output)
 */
export const sessionResultsRequestSchema = z.object({
  tasks: z.array(taskPayloadSchema).max(50),
  taskExecutions: z.array(taskExecutionPayloadSchema).max(100),
  steps: z.array(stepPayloadSchema).max(500),
  platforms: z.array(platformPayloadSchema).max(50),
  taskPlatforms: z
    .array(z.object({ taskId: uuidSchema, platformId: uuidSchema }))
    .max(200),
  executionPlatforms: z
    .array(z.object({ taskExecutionId: uuidSchema, platformId: uuidSchema }))
    .max(200),
})

// ============================================================================
// Task Update Validation Schema
// ============================================================================

/**
 * Update task request schema
 */
export const updateTaskSchema = z
  .object({
    name: z.string().max(500, 'Name must be 500 characters or less').trim().optional(),
    description: z
      .string()
      .max(5000, 'Description must be 5000 characters or less')
      .trim()
      .optional(),
    user_verified: z.boolean().optional(),
  })
  .strict()

// ============================================================================
// Question Validation Schemas
// ============================================================================

/**
 * Create question request schema (desktop sync)
 */
export const createQuestionSchema = z.object({
  id: uuidSchema,
  workflowId: uuidSchema.optional(),
  analysisId: uuidSchema.optional(),
  questionText: z.string().min(1).max(2000),
  suggestedAnswers: z.array(z.string().max(500)).max(5).optional(),
  status: z.enum(['pending', 'answered', 'expired', 'dismissed']),
  answer: z.string().max(5000).optional(),
  answeredAt: z.string().datetime().optional(),
  expiresAt: z.string().datetime().optional(),
})

/**
 * Update question request schema
 */
export const updateQuestionSchema = z.object({
  status: z.enum(['pending', 'answered', 'expired', 'dismissed']),
  answer: z.string().max(5000).optional(),
  answeredAt: z.string().datetime().optional(),
})

/**
 * Question ID path parameter
 */
export const questionIdSchema = z.object({
  id: uuidSchema,
})
