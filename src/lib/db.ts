/**
 * Database client for Nimbus
 *
 * This module exports the Prisma client instance and type definitions
 * for use throughout the application.
 *
 * Usage:
 *   import { prisma } from '@/lib/db'
 *   import type { User, Capture, Task } from '@/lib/db'
 */

import { PrismaClient } from '../generated/prisma'

// Export the Prisma client instance
// In development, reuse the client to avoid too many connections
declare global {
  // eslint-disable-next-line no-var
  var __prisma: PrismaClient | undefined
}

export const prisma: PrismaClient =
  globalThis.__prisma ||
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
  })

if (process.env.NODE_ENV !== 'production') {
  globalThis.__prisma = prisma
}

// Re-export types from generated Prisma client for convenience
export type {
  User,
  Capture,
  Task,
  Question,
  Prisma,
} from '../generated/prisma'

// Export commonly used Prisma types
export { Prisma as PrismaTypes } from '../generated/prisma'
// JsonValue can be imported as: import { PrismaTypes } from '@/lib/db'; type Json = PrismaTypes.JsonValue
