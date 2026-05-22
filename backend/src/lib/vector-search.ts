/**
 * Vector search using pgvector cosine similarity
 *
 * Provides semantic search for tasks and platforms by:
 * 1. Embedding the query text via OpenAI
 * 2. Running a cosine similarity search against pgvector columns
 *
 * Returns empty array on failure — callers fall back to ILIKE search.
 */

import { getPrismaClient } from './db.js'
import { generateEmbedding } from './embeddings.js'
import type { SearchResult } from './search.js'
import type { TemporalFilter } from '../types/mcp.js'

/**
 * Format a vector as a pgvector-compatible string: '[0.1,0.2,...]'
 */
function vectorToSql(embedding: number[]): string {
  return `[${embedding.join(',')}]`
}

/**
 * Search tasks by semantic similarity using pgvector.
 * Returns results sorted by cosine similarity (highest first).
 */
export async function vectorSearchTasks(
  userId: string,
  query: string,
  limit: number = 10,
  temporal?: TemporalFilter
): Promise<SearchResult[]> {
  if (!query) return []

  const embedding = await generateEmbedding(query)
  if (!embedding) return []

  try {
    const prisma = await getPrismaClient()
    const vectorStr = vectorToSql(embedding)

    const results: { id: string; score: number }[] = await prisma.$queryRawUnsafe(
      `SELECT id, 1 - (embedding <=> $1::vector) as score
       FROM tasks
       WHERE user_id = $2::uuid
         AND embedding IS NOT NULL
         AND ($4::timestamptz IS NULL OR last_seen_at >= $4::timestamptz)
         AND ($5::timestamptz IS NULL OR last_seen_at <= $5::timestamptz)
       ORDER BY embedding <=> $1::vector
       LIMIT $3`,
      vectorStr,
      userId,
      limit,
      temporal?.after ?? null,
      temporal?.before ?? null
    )

    return results.map((row) => ({
      id: row.id,
      score: Number(row.score),
    }))
  } catch (error) {
    console.error(
      '[vector-search] Task search failed:',
      error instanceof Error ? error.message : error
    )
    return []
  }
}

/**
 * Search platforms by semantic similarity using pgvector.
 * Returns results sorted by cosine similarity (highest first).
 */
export async function vectorSearchPlatforms(
  userId: string,
  query: string,
  limit: number = 10,
  temporal?: TemporalFilter
): Promise<SearchResult[]> {
  if (!query) return []

  const embedding = await generateEmbedding(query)
  if (!embedding) return []

  try {
    const prisma = await getPrismaClient()
    const vectorStr = vectorToSql(embedding)

    const results: { id: string; score: number }[] = await prisma.$queryRawUnsafe(
      `SELECT id, 1 - (embedding <=> $1::vector) as score
       FROM platforms
       WHERE user_id = $2::uuid
         AND embedding IS NOT NULL
         AND ($4::timestamptz IS NULL OR last_seen_at >= $4::timestamptz)
         AND ($5::timestamptz IS NULL OR last_seen_at <= $5::timestamptz)
       ORDER BY embedding <=> $1::vector
       LIMIT $3`,
      vectorStr,
      userId,
      limit,
      temporal?.after ?? null,
      temporal?.before ?? null
    )

    return results.map((row) => ({
      id: row.id,
      score: Number(row.score),
    }))
  } catch (error) {
    console.error(
      '[vector-search] Platform search failed:',
      error instanceof Error ? error.message : error
    )
    return []
  }
}

/**
 * Store embeddings for tasks in the database.
 * Updates the embedding column via raw SQL (Prisma doesn't support vector types).
 */
export async function storeTaskEmbeddings(
  taskIds: string[],
  embeddings: (number[] | null)[]
): Promise<void> {
  const prisma = await getPrismaClient()

  for (let i = 0; i < taskIds.length; i++) {
    const embedding = embeddings[i]
    if (!embedding) continue

    try {
      await prisma.$executeRawUnsafe(
        `UPDATE tasks SET embedding = $1::vector WHERE id = $2::uuid`,
        vectorToSql(embedding),
        taskIds[i]
      )
    } catch (error) {
      console.error(
        `[vector-search] Failed to store task embedding for ${taskIds[i]}:`,
        error instanceof Error ? error.message : error
      )
    }
  }
}

/**
 * Store embeddings for platforms in the database.
 * Updates the embedding column via raw SQL (Prisma doesn't support vector types).
 */
export async function storePlatformEmbeddings(
  platformIds: string[],
  embeddings: (number[] | null)[]
): Promise<void> {
  const prisma = await getPrismaClient()

  for (let i = 0; i < platformIds.length; i++) {
    const embedding = embeddings[i]
    if (!embedding) continue

    try {
      await prisma.$executeRawUnsafe(
        `UPDATE platforms SET embedding = $1::vector WHERE id = $2::uuid`,
        vectorToSql(embedding),
        platformIds[i]
      )
    } catch (error) {
      console.error(
        `[vector-search] Failed to store platform embedding for ${platformIds[i]}:`,
        error instanceof Error ? error.message : error
      )
    }
  }
}
