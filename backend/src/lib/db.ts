import { Prisma, PrismaClient } from '../../../src/generated/prisma/index.js'

// Note: `require` is provided by the esbuild banner in serverless.yml:
//   import { createRequire } from 'module'; const require = createRequire(import.meta.url);
// Do NOT re-import createRequire here — it causes duplicate declaration errors in Lambda.

// Singleton Prisma client instance
let prismaClient: PrismaClient | null = null

function getPrismaLogConfig(): Prisma.PrismaClientOptions['log'] {
  return process.env.NODE_ENV === 'development'
    ? ['query', 'info', 'warn', 'error']
    : ['error']
}

function createPrismaClient(): PrismaClient {
  const log = getPrismaLogConfig()
  const connectionString = process.env.DATABASE_URL

  if (!connectionString) {
    throw new Error('DATABASE_URL is required for Prisma client initialization')
  }

  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const adapterModule = require('@prisma/adapter-pg') as {
    PrismaPg?: new (config: { connectionString: string }) => Prisma.PrismaClientOptions['adapter']
  }

  if (typeof adapterModule.PrismaPg !== 'function') {
    throw new Error('@prisma/adapter-pg is required but PrismaPg export was not found')
  }

  const adapter = new adapterModule.PrismaPg({ connectionString })
  const options: Prisma.PrismaClientOptions = { adapter, log }
  return new PrismaClient(options)
}

/**
 * Get the Prisma client instance
 *
 * Uses singleton pattern to reuse connections across Lambda invocations.
 * Prisma 7.x requires a driver adapter for the "client" engine type.
 * Retries once on transient connection errors (pool exhaustion, timeouts).
 */
export async function getPrismaClient(): Promise<PrismaClient> {
  if (prismaClient) {
    return prismaClient
  }

  prismaClient = createPrismaClient()

  // Verify connection with a single retry for transient pool errors
  try {
    await prismaClient.$connect()
  } catch (err) {
    const msg = err instanceof Error ? err.message : ''
    const isTransient =
      msg.includes('max clients reached') ||
      msg.includes('MaxClientsInSessionMode') ||
      msg.includes('Connection terminated') ||
      msg.includes('connection timeout')

    if (isTransient) {
      console.warn('[DB] Transient connection error, retrying in 500ms:', msg)
      prismaClient = null
      await new Promise((r) => setTimeout(r, 500))
      prismaClient = createPrismaClient()
      await prismaClient.$connect()
    } else {
      prismaClient = null
      throw err
    }
  }

  return prismaClient
}

/**
 * Disconnect the Prisma client
 *
 * Call this when shutting down or during cleanup
 */
export async function disconnectPrisma(): Promise<void> {
  if (prismaClient) {
    await prismaClient.$disconnect()
    prismaClient = null
  }
}

/**
 * Execute a database operation with automatic connection handling
 */
export async function withDb<T>(
  operation: (prisma: PrismaClient) => Promise<T>
): Promise<T> {
  const prisma = await getPrismaClient()
  return operation(prisma)
}
