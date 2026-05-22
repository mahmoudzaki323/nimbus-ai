/**
 * MCP API: Ask User Handler
 *
 * POST /mcp/v1/tools/nimbus_ask_user
 *
 * Queues a question for the user (async). The user will be
 * notified via the desktop app and can respond when convenient.
 */

import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import type { AuthenticatedEvent } from '../../types/api.js'
import { askUserInputSchema, type AskUserOutput } from '../../types/mcp.js'
import { withDualAuth, handleError, success, withDb, withLogging } from '../../lib/index.js'
import { validateBody } from '../../lib/validation.js'
import { enforceRateLimit, getRateLimitHeaders } from '../../lib/rate-limit.js'
import { trackMCPUsage } from '../../lib/mcp-usage.js'
import { logAuditEvent, extractRequestContext } from '../../lib/audit-log.js'

async function askUserHandler(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  const startTime = Date.now()
  const { userId } = event.auth

  try {
    // Rate limit key: API key hash when present, userId for JWT auth
    const apiKeyHeader = event.headers['X-Api-Key'] || event.headers['x-api-key'] || ''
    let rateLimitKey: string
    if (apiKeyHeader.length > 0) {
      const crypto = await import('crypto')
      rateLimitKey = crypto.createHash('sha256').update(apiKeyHeader).digest('hex')
    } else {
      rateLimitKey = `user:${userId}`
    }

    // Enforce rate limit
    const rateLimitInfo = await enforceRateLimit(rateLimitKey)

    // Validate input
    const input = validateBody(event.body, askUserInputSchema)
    const { question, context: questionContext, suggested_answers } = input

    // Create the question in the database
    const questionRecord = await withDb(async (prisma) => {
      // Check if user has too many pending questions (rate limit at application level)
      const pendingCount = await prisma.question.count({
        where: {
          userId,
          status: 'pending',
        },
      })

      // Limit to 10 pending questions per user
      if (pendingCount >= 10) {
        // Find and expire oldest pending questions
        const oldestQuestions = await prisma.question.findMany({
          where: {
            userId,
            status: 'pending',
          },
          orderBy: { createdAt: 'asc' },
          take: pendingCount - 9, // Keep 9, expire the rest
          select: { id: true },
        })

        if (oldestQuestions.length > 0) {
          await prisma.question.updateMany({
            where: {
              id: { in: oldestQuestions.map((q) => q.id) },
            },
            data: {
              status: 'expired',
            },
          })
        }
      }

      // Create the new question
      const now = new Date()
      const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000) // 24 hours

      return prisma.question.create({
        data: {
          userId,
          // No workflowId or analysisId — agent-initiated, not AI-during-session
          questionText: formatQuestionText(question, questionContext),
          suggestedAnswers: suggested_answers || [],
          status: 'pending',
          createdAt: now,
          expiresAt,
        },
        select: {
          id: true,
        },
      })
    })

    const response: AskUserOutput = {
      question_id: questionRecord.id,
      status: 'queued',
    }

    // Track usage
    trackMCPUsage({
      userId,
      tool: 'nimbus_ask_user',
      responseTimeMs: Date.now() - startTime,
      success: true,
      metadata: { questionId: questionRecord.id },
    })

    logAuditEvent({
      timestamp: new Date().toISOString(),
      level: 'info',
      event: 'data_access',
      userId,
      ...extractRequestContext(event),
      statusCode: 201,
      latencyMs: Date.now() - startTime,
      resourceType: 'question',
      resourceId: questionRecord.id,
      action: 'create',
    })

    const result = success(response, 201, {
      requestId: _context.awsRequestId,
      took: Date.now() - startTime,
    })

    return {
      ...result,
      headers: {
        ...result.headers,
        ...getRateLimitHeaders(rateLimitInfo),
      },
    }
  } catch (error) {
    // Track failed usage
    trackMCPUsage({
      userId,
      tool: 'nimbus_ask_user',
      responseTimeMs: Date.now() - startTime,
      success: false,
      errorCode: (error as { code?: string }).code || 'UNKNOWN',
    })

    return handleError(error)
  }
}

/**
 * Format question text with context if provided
 */
function formatQuestionText(question: string, context?: string): string {
  if (!context) {
    return question
  }

  return `${question}\n\nContext: ${context}`
}

export const handler = withLogging(withDualAuth(askUserHandler), 'mcpAskUser')

/**
 * Additional endpoint to check question status
 *
 * GET /mcp/v1/questions/:questionId
 */
export async function getQuestionStatusHandler(
  event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  const startTime = Date.now()
  const { userId } = event.auth
  const questionId = event.pathParameters?.questionId

  try {
    if (!questionId) {
      return handleError(new Error('Question ID is required'))
    }

    const question = await withDb(async (prisma) => {
      return prisma.question.findFirst({
        where: {
          id: questionId,
          userId,
        },
        select: {
          id: true,
          questionText: true,
          status: true,
          answer: true,
          answeredAt: true,
          createdAt: true,
          expiresAt: true,
        },
      })
    })

    if (!question) {
      return handleError(new Error('Question not found'))
    }

    return success(
      {
        question_id: question.id,
        question: question.questionText,
        status: question.status,
        answer: question.answer,
        answered_at: question.answeredAt?.toISOString() || null,
        created_at: question.createdAt.toISOString(),
        expires_at: question.expiresAt?.toISOString() || null,
      },
      200,
      {
        requestId: _context.awsRequestId,
        took: Date.now() - startTime,
      }
    )
  } catch (error) {
    return handleError(error)
  }
}

export const statusHandler = withDualAuth(getQuestionStatusHandler)
