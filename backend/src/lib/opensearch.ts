/**
 * OpenSearch client for full-text search
 *
 * Provides search capabilities across tasks, platforms, and analyses
 * with semantic ranking and filtering support.
 *
 * Indexes AI-generated descriptions (not OCR text) for meaningful search results.
 * Falls back to PostgreSQL (Prisma) if OpenSearch is unavailable.
 *
 * IMPORTANT: OpenSearch SDK is loaded lazily (dynamic import) to avoid ~300MB
 * memory overhead in Lambda functions that don't need it. When OPENSEARCH_ENDPOINT
 * is not configured, all operations go directly to PostgreSQL fallback.
 */

import { getPrismaClient } from './db.js'

// ============================================================================
// Types
// ============================================================================

export interface TaskSearchResult {
  id: string
  score: number
}

export interface PlatformSearchResult {
  id: string
  score: number
}

export interface AnalysisSearchResult {
  id: string
  score: number
}

export interface TaskDocument {
  id: string
  name: string
  description: string
  confidence: number
  occurrenceCount: number
  lastSeenAt: Date
}

export interface PlatformDocument {
  id: string
  name: string
  knowledge: string
  type: string
  workflowCount: number
  lastSeenAt: Date
}

export interface AnalysisDocument {
  id: string
  workflowId: string
  understanding: string
  confidence: number
  createdAt: Date
}

// ============================================================================
// Client (lazy-loaded)
// ============================================================================

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let openSearchClient: any | null = null

function isOpenSearchConfigured(): boolean {
  return !!process.env.OPENSEARCH_ENDPOINT
}

/**
 * Get OpenSearch client instance.
 * Dynamically imports the SDK to avoid loading ~300MB when not needed.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function getOpenSearchClient(): Promise<any> {
  if (openSearchClient) {
    return openSearchClient
  }

  const endpoint = process.env.OPENSEARCH_ENDPOINT
  if (!endpoint) {
    throw new Error('OPENSEARCH_ENDPOINT environment variable is required')
  }

  const { Client } = await import('@opensearch-project/opensearch')
  const useAwsAuth = process.env.OPENSEARCH_USE_AWS_AUTH === 'true'

  if (useAwsAuth) {
    const { AwsSigv4Signer } = await import('@opensearch-project/opensearch/aws')
    const { defaultProvider } = await import('@aws-sdk/credential-provider-node')
    openSearchClient = new Client({
      ...AwsSigv4Signer({
        region: process.env.AWS_REGION || 'us-east-1',
        service: 'es',
        getCredentials: () => {
          const credentialsProvider = defaultProvider()
          return credentialsProvider()
        },
      }),
      node: endpoint,
    })
  } else {
    openSearchClient = new Client({
      node: endpoint,
      auth: {
        username: process.env.OPENSEARCH_USERNAME || 'admin',
        password: process.env.OPENSEARCH_PASSWORD || 'admin',
      },
      ssl: {
        rejectUnauthorized: process.env.NODE_ENV === 'production',
      },
    })
  }

  return openSearchClient
}

// ============================================================================
// Index Definitions
// ============================================================================

const TASKS_INDEX = 'tasks'
const PLATFORMS_INDEX = 'platforms'
const ANALYSES_INDEX = 'analyses'

const TASKS_MAPPING = {
  properties: {
    id: { type: 'keyword' as const },
    userId: { type: 'keyword' as const },
    name: { type: 'text' as const, boost: 2 },
    description: { type: 'text' as const },
    confidence: { type: 'float' as const },
    occurrenceCount: { type: 'integer' as const },
    lastSeenAt: { type: 'date' as const },
  },
}

const PLATFORMS_MAPPING = {
  properties: {
    id: { type: 'keyword' as const },
    userId: { type: 'keyword' as const },
    name: { type: 'text' as const, boost: 3 },
    knowledge: { type: 'text' as const },
    type: { type: 'keyword' as const },
    workflowCount: { type: 'integer' as const },
    lastSeenAt: { type: 'date' as const },
  },
}

const ANALYSES_MAPPING = {
  properties: {
    id: { type: 'keyword' as const },
    userId: { type: 'keyword' as const },
    workflowId: { type: 'keyword' as const },
    understanding: { type: 'text' as const },
    confidence: { type: 'float' as const },
    createdAt: { type: 'date' as const },
  },
}

// ============================================================================
// Index Initialization
// ============================================================================

/**
 * Ensure all required indices exist with proper mappings.
 * Should be called on backend startup.
 */
export async function ensureIndices(): Promise<void> {
  if (!isOpenSearchConfigured()) {
    console.log('OpenSearch not configured, skipping index initialization')
    return
  }

  let client
  try {
    client = await getOpenSearchClient()
  } catch (error) {
    console.error('OpenSearch not available, skipping index initialization:', error)
    return
  }

  const indices = [
    { name: TASKS_INDEX, mappings: TASKS_MAPPING },
    { name: PLATFORMS_INDEX, mappings: PLATFORMS_MAPPING },
    { name: ANALYSES_INDEX, mappings: ANALYSES_MAPPING },
  ]

  for (const { name, mappings } of indices) {
    try {
      const exists = await client.indices.exists({ index: name })
      if (!exists.body) {
        await client.indices.create({
          index: name,
          body: {
            settings: {
              number_of_shards: 2,
              number_of_replicas: 1,
            },
            mappings,
          },
        })
        console.log(`Created OpenSearch index: ${name}`)
      }
    } catch (error) {
      console.error(`Failed to create OpenSearch index ${name}:`, error)
    }
  }
}

// ============================================================================
// Indexing Operations
// ============================================================================

/**
 * Index a task document
 */
export async function indexTask(
  userId: string,
  task: TaskDocument
): Promise<void> {
  if (!isOpenSearchConfigured()) return
  try {
    const client = await getOpenSearchClient()
    await client.index({
      index: TASKS_INDEX,
      id: task.id,
      body: {
        id: task.id,
        userId,
        name: task.name,
        description: task.description,
        confidence: task.confidence,
        occurrenceCount: task.occurrenceCount,
        lastSeenAt: task.lastSeenAt.toISOString(),
      },
      refresh: true,
    })
  } catch (error) {
    console.error(`Failed to index task ${task.id}:`, error)
  }
}

/**
 * Index a platform document
 */
export async function indexPlatform(
  userId: string,
  platform: PlatformDocument
): Promise<void> {
  if (!isOpenSearchConfigured()) return
  try {
    const client = await getOpenSearchClient()
    await client.index({
      index: PLATFORMS_INDEX,
      id: platform.id,
      body: {
        id: platform.id,
        userId,
        name: platform.name,
        knowledge: platform.knowledge,
        type: platform.type,
        workflowCount: platform.workflowCount,
        lastSeenAt: platform.lastSeenAt.toISOString(),
      },
      refresh: true,
    })
  } catch (error) {
    console.error(`Failed to index platform ${platform.id}:`, error)
  }
}

/**
 * Index an analysis document
 */
export async function indexAnalysis(
  userId: string,
  analysis: AnalysisDocument
): Promise<void> {
  if (!isOpenSearchConfigured()) return
  try {
    const client = await getOpenSearchClient()
    await client.index({
      index: ANALYSES_INDEX,
      id: analysis.id,
      body: {
        id: analysis.id,
        userId,
        workflowId: analysis.workflowId,
        understanding: analysis.understanding,
        confidence: analysis.confidence,
        createdAt: analysis.createdAt.toISOString(),
      },
      refresh: false,
    })
  } catch (error) {
    console.error(`Failed to index analysis ${analysis.id}:`, error)
  }
}

// ============================================================================
// Batch Indexing Operations
// ============================================================================

/**
 * Batch index multiple tasks using OpenSearch's _bulk API
 */
export async function indexTasksBatch(
  userId: string,
  tasks: TaskDocument[]
): Promise<void> {
  if (tasks.length === 0 || !isOpenSearchConfigured()) return

  try {
    const client = await getOpenSearchClient()
    const body = tasks.flatMap((task) => [
      { index: { _index: TASKS_INDEX, _id: task.id } },
      {
        id: task.id,
        userId,
        name: task.name,
        description: task.description,
        confidence: task.confidence,
        occurrenceCount: task.occurrenceCount,
        lastSeenAt: task.lastSeenAt.toISOString(),
      },
    ])

    const response = await client.bulk({ body, refresh: true })
    if (response.body.errors) {
      const failed = response.body.items.filter(
        (item: { index?: { error?: unknown } }) => item.index?.error
      )
      console.error(`Failed to index ${failed.length}/${tasks.length} tasks:`, failed)
    }
  } catch (error) {
    console.error(`Failed to batch index ${tasks.length} tasks:`, error)
  }
}

/**
 * Batch index multiple platforms using OpenSearch's _bulk API
 */
export async function indexPlatformsBatch(
  userId: string,
  platforms: PlatformDocument[]
): Promise<void> {
  if (platforms.length === 0 || !isOpenSearchConfigured()) return

  try {
    const client = await getOpenSearchClient()
    const body = platforms.flatMap((platform) => [
      { index: { _index: PLATFORMS_INDEX, _id: platform.id } },
      {
        id: platform.id,
        userId,
        name: platform.name,
        knowledge: platform.knowledge,
        type: platform.type,
        workflowCount: platform.workflowCount,
        lastSeenAt: platform.lastSeenAt.toISOString(),
      },
    ])

    const response = await client.bulk({ body, refresh: true })
    if (response.body.errors) {
      const failed = response.body.items.filter(
        (item: { index?: { error?: unknown } }) => item.index?.error
      )
      console.error(`Failed to index ${failed.length}/${platforms.length} platforms:`, failed)
    }
  } catch (error) {
    console.error(`Failed to batch index ${platforms.length} platforms:`, error)
  }
}

/**
 * Batch index multiple analyses using OpenSearch's _bulk API
 */
export async function indexAnalysesBatch(
  userId: string,
  analyses: AnalysisDocument[]
): Promise<void> {
  if (analyses.length === 0 || !isOpenSearchConfigured()) return

  try {
    const client = await getOpenSearchClient()
    const body = analyses.flatMap((analysis) => [
      { index: { _index: ANALYSES_INDEX, _id: analysis.id } },
      {
        id: analysis.id,
        userId,
        workflowId: analysis.workflowId,
        understanding: analysis.understanding,
        confidence: analysis.confidence,
        createdAt: analysis.createdAt.toISOString(),
      },
    ])

    const response = await client.bulk({ body, refresh: false })
    if (response.body.errors) {
      const failed = response.body.items.filter(
        (item: { index?: { error?: unknown } }) => item.index?.error
      )
      console.error(`Failed to index ${failed.length}/${analyses.length} analyses:`, failed)
    }
  } catch (error) {
    console.error(`Failed to batch index ${analyses.length} analyses:`, error)
  }
}

// ============================================================================
// Search Operations
// ============================================================================

/**
 * Search tasks by query (for MCP nimbus_search_tasks).
 * Falls back to PostgreSQL if OpenSearch is unavailable.
 */
export async function searchTasks(
  userId: string,
  query: string,
  limit: number = 10
): Promise<TaskSearchResult[]> {
  if (!isOpenSearchConfigured()) {
    return searchTasksFallback(userId, query, limit)
  }
  try {
    const client = await getOpenSearchClient()
    const response = await client.search({
      index: TASKS_INDEX,
      body: {
        query: {
          bool: {
            must: [
              {
                multi_match: {
                  query,
                  fields: ['name^2', 'description'],
                  type: 'best_fields',
                  fuzziness: 'AUTO',
                },
              },
            ],
            filter: [{ term: { userId } }],
          },
        },
        size: limit,
        sort: [{ _score: 'desc' }],
      },
    })

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return response.body.hits.hits.map((hit: any) => ({
      id: hit._id as string,
      score: Number(hit._score),
    }))
  } catch (error) {
    console.error('OpenSearch searchTasks failed, falling back to PostgreSQL:', error)
    return searchTasksFallback(userId, query, limit)
  }
}

/**
 * Search platforms by query (for MCP nimbus_search_platforms).
 * Falls back to PostgreSQL if OpenSearch is unavailable.
 */
export async function searchPlatforms(
  userId: string,
  query: string,
  limit: number = 10
): Promise<PlatformSearchResult[]> {
  if (!isOpenSearchConfigured()) {
    return searchPlatformsFallback(userId, query, limit)
  }
  try {
    const client = await getOpenSearchClient()
    const response = await client.search({
      index: PLATFORMS_INDEX,
      body: {
        query: {
          bool: {
            must: [
              {
                multi_match: {
                  query,
                  fields: ['name^3', 'knowledge'],
                  type: 'best_fields',
                  fuzziness: 'AUTO',
                },
              },
            ],
            filter: [{ term: { userId } }],
          },
        },
        size: limit,
        sort: [{ _score: 'desc' }],
      },
    })

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return response.body.hits.hits.map((hit: any) => ({
      id: hit._id as string,
      score: Number(hit._score),
    }))
  } catch (error) {
    console.error('OpenSearch searchPlatforms failed, falling back to PostgreSQL:', error)
    return searchPlatformsFallback(userId, query, limit)
  }
}

/**
 * Search analyses by query (for MCP nimbus_search_analyses).
 * Falls back to PostgreSQL if OpenSearch is unavailable.
 */
export async function searchAnalyses(
  userId: string,
  query: string,
  limit: number = 10
): Promise<AnalysisSearchResult[]> {
  if (!isOpenSearchConfigured()) {
    return searchAnalysesFallback(userId, query, limit)
  }
  try {
    const client = await getOpenSearchClient()
    const response = await client.search({
      index: ANALYSES_INDEX,
      body: {
        query: {
          bool: {
            must: [
              {
                match: {
                  understanding: {
                    query,
                    fuzziness: 'AUTO',
                  },
                },
              },
            ],
            filter: [{ term: { userId } }],
          },
        },
        size: limit,
        sort: [{ _score: 'desc' }],
      },
    })

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return response.body.hits.hits.map((hit: any) => ({
      id: hit._id as string,
      score: Number(hit._score),
    }))
  } catch (error) {
    console.error('OpenSearch searchAnalyses failed, falling back to PostgreSQL:', error)
    return searchAnalysesFallback(userId, query, limit)
  }
}

// ============================================================================
// PostgreSQL Fallback (when OpenSearch is unavailable)
// ============================================================================

async function searchTasksFallback(
  userId: string,
  query: string,
  limit: number
): Promise<TaskSearchResult[]> {
  const prisma = await getPrismaClient()
  const tasks = await prisma.task.findMany({
    where: {
      userId,
      OR: [
        { name: { contains: query, mode: 'insensitive' } },
        { description: { contains: query, mode: 'insensitive' } },
      ],
    },
    select: { id: true },
    orderBy: { lastSeenAt: 'desc' },
    take: limit,
  })

  return tasks.map((task: { id: string }, index: number) => ({
    id: task.id,
    score: 1.0 - index * 0.01, // Synthetic descending score
  }))
}

async function searchAnalysesFallback(
  userId: string,
  query: string,
  limit: number
): Promise<AnalysisSearchResult[]> {
  const prisma = await getPrismaClient()
  const analyses = await prisma.analysis.findMany({
    where: {
      understanding: { contains: query, mode: 'insensitive' },
      workflow: { userId },
    },
    select: { id: true },
    orderBy: { createdAt: 'desc' },
    take: limit,
  })

  return analyses.map((analysis: { id: string }, index: number) => ({
    id: analysis.id,
    score: 1.0 - index * 0.01,
  }))
}

async function searchPlatformsFallback(
  userId: string,
  query: string,
  limit: number
): Promise<PlatformSearchResult[]> {
  const prisma = await getPrismaClient()
  const platforms = await prisma.platform.findMany({
    where: {
      userId,
      OR: [
        { name: { contains: query, mode: 'insensitive' } },
        { knowledge: { contains: query, mode: 'insensitive' } },
      ],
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

// ============================================================================
// Delete Operations
// ============================================================================

/**
 * Delete all analysis documents for a given workflow from OpenSearch.
 * Used when a workflow is deleted to clean up orphaned analysis documents.
 */
export async function deleteAnalysesByWorkflow(
  userId: string,
  workflowId: string
): Promise<{ deleted: number }> {
  if (!isOpenSearchConfigured()) return { deleted: 0 }
  try {
    const client = await getOpenSearchClient()
    const response = await client.deleteByQuery({
      index: ANALYSES_INDEX,
      body: {
        query: {
          bool: {
            filter: [
              { term: { userId } },
              { term: { workflowId } },
            ],
          },
        },
      },
      refresh: true,
    })

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const deleted = (response.body as any).deleted ?? 0
    console.log(`Deleted ${deleted} analysis documents for workflow ${workflowId}`)
    return { deleted }
  } catch (error) {
    console.error(`Failed to delete OpenSearch analyses for workflow ${workflowId}:`, error)
    return { deleted: 0 }
  }
}

// ============================================================================
// Cleanup
// ============================================================================

/**
 * Delete old OCR-based indices that are no longer used
 */
export async function deleteOcrIndices(): Promise<void> {
  if (!isOpenSearchConfigured()) return
  try {
    const client = await getOpenSearchClient()
    for (const index of ['captures']) {
      const exists = await client.indices.exists({ index })
      if (exists.body) {
        await client.indices.delete({ index })
        console.log(`Deleted old OCR-based OpenSearch index: ${index}`)
      }
    }
  } catch (error) {
    console.error('Failed to delete old OCR indices:', error)
  }
}

// ============================================================================
// Health Check
// ============================================================================

/**
 * Check if OpenSearch is healthy
 */
export async function healthCheck(): Promise<{ healthy: boolean; status?: string }> {
  if (!isOpenSearchConfigured()) return { healthy: false, status: 'not_configured' }
  try {
    const client = await getOpenSearchClient()
    const response = await client.cluster.health({})
    return {
      healthy: response.body.status !== 'red',
      status: response.body.status,
    }
  } catch (error) {
    console.error('OpenSearch health check failed:', error)
    return { healthy: false }
  }
}
