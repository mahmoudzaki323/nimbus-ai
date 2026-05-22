/**
 * Search module for MCP handlers
 *
 * Uses pgvector semantic search as primary strategy with ILIKE keyword
 * search as fallback. Vector search is powered by OpenAI text-embedding-3-small
 * embeddings stored in PostgreSQL via pgvector.
 *
 * Fallback to ILIKE occurs when:
 * - OPENAI_EMBEDDINGS_API_KEY is not set
 * - Embedding generation fails (API error)
 * - No rows have embeddings yet (pre-backfill)
 */

import { getPrismaClient } from './db.js'
import { vectorSearchTasks, vectorSearchPlatforms } from './vector-search.js'
import type { TemporalFilter } from '../types/mcp.js'
import { buildTemporalWhere } from '../types/mcp.js'

export interface SearchResult {
  id: string
  score: number
}

/**
 * Search tasks — vector search primary, ILIKE fallback
 */
export async function searchTasks(
  userId: string,
  query: string,
  limit: number = 10,
  temporal?: TemporalFilter
): Promise<SearchResult[]> {
  // Try vector search first
  const vectorResults = await vectorSearchTasks(userId, query, limit, temporal)
  if (vectorResults.length > 0) return vectorResults

  // Fall back to ILIKE keyword search
  return searchTasksILIKE(userId, query, limit, temporal)
}

/**
 * Search platforms — vector search primary, ILIKE fallback
 */
export async function searchPlatforms(
  userId: string,
  query: string,
  limit: number = 10,
  temporal?: TemporalFilter
): Promise<SearchResult[]> {
  // Try vector search first
  const vectorResults = await vectorSearchPlatforms(userId, query, limit, temporal)
  if (vectorResults.length > 0) return vectorResults

  // Fall back to ILIKE keyword search
  return searchPlatformsILIKE(userId, query, limit, temporal)
}

// ---------------------------------------------------------------------------
// ILIKE fallback implementations
// ---------------------------------------------------------------------------

async function searchTasksILIKE(
  userId: string,
  query: string,
  limit: number,
  temporal?: TemporalFilter
): Promise<SearchResult[]> {
  const prisma = await getPrismaClient()
  const tasks = await prisma.task.findMany({
    where: {
      userId,
      ...buildTemporalWhere(temporal, 'lastSeenAt'),
      ...(query
        ? {
            OR: [
              { name: { contains: query, mode: 'insensitive' } },
              { description: { contains: query, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    select: { id: true },
    orderBy: { lastSeenAt: 'desc' },
    take: limit,
  })

  return tasks.map((task: { id: string }, index: number) => ({
    id: task.id,
    score: 1.0 - index * 0.01,
  }))
}

async function searchPlatformsILIKE(
  userId: string,
  query: string,
  limit: number,
  temporal?: TemporalFilter
): Promise<SearchResult[]> {
  const prisma = await getPrismaClient()
  const platforms = await prisma.platform.findMany({
    where: {
      userId,
      ...buildTemporalWhere(temporal, 'lastSeenAt'),
      ...(query
        ? {
            OR: [
              { name: { contains: query, mode: 'insensitive' } },
              { knowledge: { contains: query, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    select: { id: true },
    orderBy: { lastSeenAt: 'desc' },
    take: limit,
  })

  return platforms.map((platform: { id: string }, index: number) => ({
    id: platform.id,
    score: 1.0 - index * 0.01,
  }))
}
