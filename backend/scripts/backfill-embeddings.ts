/**
 * Backfill embeddings for existing tasks and platforms
 *
 * Run locally (not in Lambda) after deploying vector search:
 *   DATABASE_URL=... OPENAI_EMBEDDINGS_API_KEY=... npx tsx backend/scripts/backfill-embeddings.ts
 *
 * Note: This script reads the key from env vars directly (not SSM) since it runs locally.
 *
 * Or source env vars first:
 *   export $(grep -v '^#' .env | grep -v '^$' | xargs)
 *   npx tsx backend/scripts/backfill-embeddings.ts
 *
 * Processes rows where embedding IS NULL in batches of 100.
 * 1s delay between batches to respect OpenAI rate limits.
 */

import OpenAI from 'openai'
import { PrismaClient } from '../../src/generated/prisma/index.js'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)

const EMBEDDING_MODEL = 'text-embedding-3-small'
const EMBEDDING_DIMENSIONS = 512
const BATCH_SIZE = 100
const DELAY_MS = 1000

function requireEnv(name: string): string {
  const value = process.env[name]
  if (!value) {
    console.error(`Missing required environment variable: ${name}`)
    process.exit(1)
  }
  return value
}

function buildTaskText(name: string, description: string | null): string {
  const parts = [`Task: ${name}`]
  if (description && description.trim().length > 0) {
    parts.push(description.trim())
  }
  return parts.join('\n\n')
}

function buildPlatformText(name: string, type: string | null, knowledge: string | null): string {
  const header = type ? `Platform: ${name} (${type})` : `Platform: ${name}`
  const parts = [header]
  if (knowledge && knowledge.trim().length > 0) {
    parts.push(knowledge.trim())
  }
  return parts.join('\n\n')
}

function vectorToSql(embedding: number[]): string {
  return `[${embedding.join(',')}]`
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function main() {
  const connectionString = requireEnv('DATABASE_URL')
  const apiKey = requireEnv('OPENAI_EMBEDDINGS_API_KEY')

  const openai = new OpenAI({ apiKey })

  // Initialize Prisma with pg adapter (same pattern as backend db.ts)
  const adapterModule = require('@prisma/adapter-pg') as {
    PrismaPg?: new (config: { connectionString: string }) => any
  }
  if (!adapterModule.PrismaPg) {
    console.error('@prisma/adapter-pg PrismaPg export not found')
    process.exit(1)
  }
  const adapter = new adapterModule.PrismaPg({ connectionString })
  const prisma = new PrismaClient({ adapter })
  await prisma.$connect()

  try {
    // Backfill tasks
    console.log('Backfilling task embeddings...')
    let totalTasks = 0

    while (true) {
      const tasks: { id: string; name: string; description: string | null }[] =
        await prisma.$queryRawUnsafe(
          `SELECT id, name, description FROM tasks WHERE embedding IS NULL ORDER BY created_at LIMIT $1`,
          BATCH_SIZE
        )

      if (tasks.length === 0) break

      const texts = tasks.map((row) => buildTaskText(row.name, row.description))

      const response = await openai.embeddings.create({
        model: EMBEDDING_MODEL,
        dimensions: EMBEDDING_DIMENSIONS,
        input: texts,
      })

      for (const item of response.data) {
        const row = tasks[item.index]
        await prisma.$executeRawUnsafe(
          `UPDATE tasks SET embedding = $1::vector WHERE id = $2::uuid`,
          vectorToSql(item.embedding),
          row.id
        )
      }

      totalTasks += tasks.length
      console.log(`  Tasks processed: ${totalTasks}`)

      if (tasks.length < BATCH_SIZE) break
      await sleep(DELAY_MS)
    }

    console.log(`Tasks backfill complete: ${totalTasks} rows`)

    // Backfill platforms
    console.log('Backfilling platform embeddings...')
    let totalPlatforms = 0

    while (true) {
      const platforms: { id: string; name: string; type: string | null; knowledge: string | null }[] =
        await prisma.$queryRawUnsafe(
          `SELECT id, name, type, knowledge FROM platforms WHERE embedding IS NULL ORDER BY created_at LIMIT $1`,
          BATCH_SIZE
        )

      if (platforms.length === 0) break

      const texts = platforms.map((row) => buildPlatformText(row.name, row.type, row.knowledge))

      const response = await openai.embeddings.create({
        model: EMBEDDING_MODEL,
        dimensions: EMBEDDING_DIMENSIONS,
        input: texts,
      })

      for (const item of response.data) {
        const row = platforms[item.index]
        await prisma.$executeRawUnsafe(
          `UPDATE platforms SET embedding = $1::vector WHERE id = $2::uuid`,
          vectorToSql(item.embedding),
          row.id
        )
      }

      totalPlatforms += platforms.length
      console.log(`  Platforms processed: ${totalPlatforms}`)

      if (platforms.length < BATCH_SIZE) break
      await sleep(DELAY_MS)
    }

    console.log(`Platform backfill complete: ${totalPlatforms} rows`)
    console.log(`\nDone! ${totalTasks} tasks + ${totalPlatforms} platforms backfilled.`)
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((error) => {
  console.error('Backfill failed:', error)
  process.exit(1)
})
