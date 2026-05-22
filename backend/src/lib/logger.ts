/**
 * Structured Logger (Backend / Lambda)
 *
 * Outputs JSON logs to stdout for CloudWatch ingestion.
 * No external dependencies — uses console.log(JSON.stringify({...})).
 *
 * Usage:
 *   import { createLogger, withLogging } from './logger.js'
 *   const log = createLogger('users')
 *   log.info({ userId }, 'user created')
 *
 *   // Or wrap a handler for automatic request/response logging:
 *   export const handler = withLogging(withAuth(myHandler))
 */

import type {
  APIGatewayProxyEvent,
  APIGatewayProxyResult,
  Context,
} from 'aws-lambda'

// ============================================================================
// Types
// ============================================================================

type LogLevel = 'debug' | 'info' | 'warn' | 'error'

interface LogEntry {
  level: LogLevel
  module: string
  msg: string
  timestamp: string
  [key: string]: unknown
}

interface Logger {
  debug: (ctx: Record<string, unknown> | string, msg?: string) => void
  info: (ctx: Record<string, unknown> | string, msg?: string) => void
  warn: (ctx: Record<string, unknown> | string, msg?: string) => void
  error: (ctx: Record<string, unknown> | string, msg?: string) => void
}

// ============================================================================
// Logger Factory
// ============================================================================

const LOG_LEVEL_ORDER: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
}

const CURRENT_LEVEL: LogLevel =
  (process.env.LOG_LEVEL as LogLevel) || (process.env.NODE_ENV === 'prod' ? 'info' : 'debug')

function shouldLog(level: LogLevel): boolean {
  return LOG_LEVEL_ORDER[level] >= LOG_LEVEL_ORDER[CURRENT_LEVEL]
}

function emit(entry: LogEntry): void {
  // CloudWatch parses each line as a separate log event.
  // JSON format enables CloudWatch Insights queries.
  const output = JSON.stringify(entry)
  switch (entry.level) {
    case 'error':
      console.error(output)
      break
    case 'warn':
      console.warn(output)
      break
    default:
      console.log(output)
  }
}

/**
 * Create a structured logger scoped to a module.
 *
 * @param module - Module name (e.g. 'users', 'captures', 'mcp')
 */
export function createLogger(module: string): Logger {
  function log(level: LogLevel, ctx: Record<string, unknown> | string, msg?: string): void {
    if (!shouldLog(level)) return

    let message: string
    let context: Record<string, unknown>

    if (typeof ctx === 'string') {
      message = ctx
      context = {}
    } else {
      message = msg ?? ''
      context = ctx
    }

    const entry: LogEntry = {
      level,
      module,
      msg: message,
      timestamp: new Date().toISOString(),
      ...context,
    }

    emit(entry)
  }

  return {
    debug: (ctx, msg?) => log('debug', ctx, msg),
    info: (ctx, msg?) => log('info', ctx, msg),
    warn: (ctx, msg?) => log('warn', ctx, msg),
    error: (ctx, msg?) => log('error', ctx, msg),
  }
}

// ============================================================================
// withLogging Handler Wrapper
// ============================================================================

type LambdaHandler = (
  event: APIGatewayProxyEvent,
  context: Context
) => Promise<APIGatewayProxyResult>

/**
 * Wrap a Lambda handler with automatic request/response logging.
 *
 * Logs:
 * - Incoming request (method, path, requestId)
 * - Response (statusCode, duration)
 * - Errors (caught and re-thrown)
 *
 * @param handler - The Lambda handler function
 * @param handlerName - Optional name for identifying the handler in logs
 */
export function withLogging(handler: LambdaHandler, handlerName?: string): LambdaHandler {
  const log = createLogger(handlerName ?? 'handler')

  return async (event: APIGatewayProxyEvent, context: Context): Promise<APIGatewayProxyResult> => {
    // Handle scheduled warmup pings — keeps Lambda container alive to avoid cold starts.
    // Scheduled events from CloudWatch EventBridge have no httpMethod (only HTTP requests do).
    if (!event.httpMethod) {
      return { statusCode: 200, headers: {}, body: '{"warm":true}' }
    }

    const startMs = Date.now()
    const method = event.httpMethod
    const path = event.path
    const requestId = context.awsRequestId

    log.info({ method, path, requestId }, 'request received')

    try {
      const result = await handler(event, context)
      const durationMs = Date.now() - startMs

      log.info(
        { method, path, requestId, statusCode: result.statusCode, durationMs },
        'request completed'
      )

      return result
    } catch (err) {
      const durationMs = Date.now() - startMs
      const message = err instanceof Error ? err.message : 'Unknown error'

      log.error(
        { method, path, requestId, durationMs, err: message },
        'request failed'
      )

      throw err
    }
  }
}
