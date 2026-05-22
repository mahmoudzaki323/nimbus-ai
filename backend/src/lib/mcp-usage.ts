/**
 * MCP API Usage Tracking
 *
 * Tracks usage of MCP API tools for analytics and billing.
 */

import { withDb } from './db.js'

export interface MCPUsageParams {
  userId: string
  tool: string
  responseTimeMs: number
  success: boolean
  errorCode?: string
  metadata?: Record<string, unknown>
}

/**
 * Track MCP API tool usage
 *
 * Records usage asynchronously (fire-and-forget) to avoid
 * adding latency to API responses.
 */
export function trackMCPUsage(params: MCPUsageParams): void {
  // Fire and forget - don't await
  recordUsage(params).catch((error) => {
    console.error('Failed to track MCP usage:', error)
  })
}

async function recordUsage(params: MCPUsageParams): Promise<void> {
  const { userId, tool, responseTimeMs, success, errorCode, metadata } = params

  await withDb(async (prisma) => {
    // Use raw SQL to insert into a dedicated mcp_usage table
    // This avoids needing to add it to Prisma schema for now
    await prisma.$executeRaw`
      INSERT INTO mcp_usage (
        id,
        user_id,
        tool,
        response_time_ms,
        success,
        error_code,
        metadata,
        created_at
      ) VALUES (
        gen_random_uuid(),
        ${userId}::uuid,
        ${tool},
        ${responseTimeMs},
        ${success},
        ${errorCode || null},
        ${metadata ? JSON.stringify(metadata) : null}::jsonb,
        NOW()
      )
    `
  })
}

/**
 * Get usage statistics for a user
 */
export async function getMCPUsageStats(
  userId: string,
  options: {
    startDate?: Date
    endDate?: Date
  } = {}
): Promise<{
  totalRequests: number
  successfulRequests: number
  failedRequests: number
  avgResponseTimeMs: number
  requestsByTool: Record<string, number>
}> {
  const { startDate, endDate } = options
  const start = startDate || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) // Last 30 days
  const end = endDate || new Date()

  const stats = await withDb(async (prisma) => {
    const result = await prisma.$queryRaw<
      Array<{
        total_requests: bigint
        successful_requests: bigint
        failed_requests: bigint
        avg_response_time: number | null
        tools: Record<string, number> | null
      }>
    >`
      SELECT
        COUNT(*) as total_requests,
        COUNT(*) FILTER (WHERE success = true) as successful_requests,
        COUNT(*) FILTER (WHERE success = false) as failed_requests,
        AVG(response_time_ms) as avg_response_time,
        jsonb_object_agg(tool, tool_count) as tools
      FROM (
        SELECT
          tool,
          success,
          response_time_ms,
          COUNT(*) OVER (PARTITION BY tool) as tool_count
        FROM mcp_usage
        WHERE user_id = ${userId}::uuid
          AND created_at >= ${start}
          AND created_at <= ${end}
      ) subq
    `

    if (!result || result.length === 0) {
      return {
        totalRequests: 0,
        successfulRequests: 0,
        failedRequests: 0,
        avgResponseTimeMs: 0,
        requestsByTool: {},
      }
    }

    const row = result[0]
    return {
      totalRequests: Number(row.total_requests),
      successfulRequests: Number(row.successful_requests),
      failedRequests: Number(row.failed_requests),
      avgResponseTimeMs: row.avg_response_time || 0,
      requestsByTool: row.tools || {},
    }
  })

  return stats
}

/**
 * SQL migration for mcp_usage table
 *
 * Run this to create the table:
 *
 * CREATE TABLE mcp_usage (
 *   id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 *   user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 *   tool VARCHAR(100) NOT NULL,
 *   response_time_ms INTEGER NOT NULL,
 *   success BOOLEAN NOT NULL DEFAULT true,
 *   error_code VARCHAR(50),
 *   metadata JSONB,
 *   created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
 * );
 *
 * CREATE INDEX mcp_usage_user_created ON mcp_usage(user_id, created_at DESC);
 * CREATE INDEX mcp_usage_user_tool ON mcp_usage(user_id, tool);
 */
export const MCP_USAGE_MIGRATION = `
CREATE TABLE IF NOT EXISTS mcp_usage (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tool VARCHAR(100) NOT NULL,
  response_time_ms INTEGER NOT NULL,
  success BOOLEAN NOT NULL DEFAULT true,
  error_code VARCHAR(50),
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS mcp_usage_user_created ON mcp_usage(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS mcp_usage_user_tool ON mcp_usage(user_id, tool);
`
