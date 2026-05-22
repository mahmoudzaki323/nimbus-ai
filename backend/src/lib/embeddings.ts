/**
 * Embedding generation service using OpenAI text-embedding-3-small
 *
 * Generates 512-dimensional embeddings for semantic search via pgvector.
 * All functions return null on failure rather than throwing — callers
 * fall back to ILIKE keyword search when embeddings are unavailable.
 */

import OpenAI from 'openai'
import { getSecureParameter } from './ssm.js'

const EMBEDDING_MODEL = 'text-embedding-3-small'
const EMBEDDING_DIMENSIONS = 512
const MAX_BATCH_SIZE = 100

let openaiClient: OpenAI | null = null
let ssmFetchAttempted = false

async function getOpenAIClient(): Promise<OpenAI | null> {
  if (openaiClient) return openaiClient
  if (ssmFetchAttempted) return null

  const ssmPath = process.env.OPENAI_EMBEDDINGS_API_KEY_SSM_PATH
  if (!ssmPath) {
    console.warn('[embeddings] OPENAI_EMBEDDINGS_API_KEY_SSM_PATH not set — semantic search disabled')
    ssmFetchAttempted = true
    return null
  }

  try {
    const apiKey = await getSecureParameter(ssmPath)
    openaiClient = new OpenAI({ apiKey })
    return openaiClient
  } catch (error) {
    console.warn('[embeddings] Failed to fetch OpenAI API key from SSM — semantic search disabled:', error instanceof Error ? error.message : error)
    ssmFetchAttempted = true
    return null
  }
}

/**
 * Build the text to embed for a task.
 * Concatenates name and description with labels for semantic clarity.
 */
export function buildTaskEmbeddingText(name: string, description: string | null): string {
  const parts = [`Task: ${name}`]
  if (description && description.trim().length > 0) {
    parts.push(description.trim())
  }
  return parts.join('\n\n')
}

/**
 * Build the text to embed for a platform.
 * Concatenates name, type, and knowledge with labels.
 */
export function buildPlatformEmbeddingText(
  name: string,
  type: string | null,
  knowledge: string | null
): string {
  const header = type ? `Platform: ${name} (${type})` : `Platform: ${name}`
  const parts = [header]
  if (knowledge && knowledge.trim().length > 0) {
    parts.push(knowledge.trim())
  }
  return parts.join('\n\n')
}

/**
 * Generate an embedding for a single text string.
 * Returns null if the API call fails or the key is not configured.
 */
export async function generateEmbedding(text: string): Promise<number[] | null> {
  const results = await generateEmbeddings([text])
  return results[0]
}

/**
 * Generate embeddings for a batch of texts.
 * Returns an array of the same length as input — null for any failed items.
 * Batches are split into chunks of MAX_BATCH_SIZE for the OpenAI API.
 */
export async function generateEmbeddings(texts: string[]): Promise<(number[] | null)[]> {
  if (texts.length === 0) return []

  const client = await getOpenAIClient()
  if (!client) {
    return texts.map(() => null)
  }

  // Filter out empty texts, tracking their indices
  const results: (number[] | null)[] = new Array(texts.length).fill(null)
  const validEntries: { index: number; text: string }[] = []

  for (let i = 0; i < texts.length; i++) {
    const trimmed = texts[i].trim()
    if (trimmed.length > 0) {
      validEntries.push({ index: i, text: trimmed })
    }
  }

  if (validEntries.length === 0) return results

  // Process in chunks
  for (let offset = 0; offset < validEntries.length; offset += MAX_BATCH_SIZE) {
    const chunk = validEntries.slice(offset, offset + MAX_BATCH_SIZE)

    try {
      const response = await client.embeddings.create({
        model: EMBEDDING_MODEL,
        dimensions: EMBEDDING_DIMENSIONS,
        input: chunk.map((entry) => entry.text),
      })

      for (const item of response.data) {
        const entry = chunk[item.index]
        if (entry) {
          results[entry.index] = item.embedding
        }
      }
    } catch (error) {
      console.error(
        `[embeddings] Failed to generate embeddings for batch at offset ${offset}:`,
        error instanceof Error ? error.message : error
      )
      // Leave results as null for this chunk — caller falls back to ILIKE
    }
  }

  return results
}
