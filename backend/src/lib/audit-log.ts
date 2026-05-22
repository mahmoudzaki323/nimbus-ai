import type { APIGatewayProxyEvent } from 'aws-lambda'

export interface AuditLogEntry {
  timestamp: string
  level: 'info' | 'warn' | 'error'
  event: 'api_request' | 'auth_failure' | 'rate_limit' | 'data_access'
  userId?: string
  apiKeyPrefix?: string
  httpMethod: string
  path: string
  statusCode: number
  sourceIp: string
  userAgent?: string
  latencyMs: number
  requestId: string
  resourceType?: string
  resourceId?: string
  action?: string
  errorCode?: string
  errorMessage?: string
}

/**
 * Extract common request context from an API Gateway event.
 */
export function extractRequestContext(event: APIGatewayProxyEvent): {
  httpMethod: string
  path: string
  sourceIp: string
  userAgent?: string
  requestId: string
} {
  return {
    httpMethod: event.httpMethod,
    path: event.path,
    sourceIp: event.requestContext?.identity?.sourceIp || 'unknown',
    userAgent: event.headers?.['User-Agent'] || event.headers?.['user-agent'] || undefined,
    requestId: event.requestContext?.requestId || 'unknown',
  }
}

/**
 * Output a structured audit log entry as JSON to stdout (CloudWatch).
 * Prefixed with `_type: 'AUDIT'` for easy filtering.
 */
export function logAuditEvent(entry: AuditLogEntry): void {
  const record = {
    _type: 'AUDIT',
    ...entry,
  }
  console.log(JSON.stringify(record))
}
