/**
 * Shared quota checking logic.
 *
 * Single function used by ai-proxy, config, and usage/current handlers.
 * SSM call happens BETWEEN DB queries (not inside a held connection)
 * to avoid holding a DB connection while waiting on external I/O.
 */

import { getPrismaClient } from './db.js'
import { getMonthlyLimitCents, subtractOneMonth } from './subscription.js'

export interface QuotaResult {
  plan: string
  monthlyLimitCents: number
  totalCostCents: number
  exceeded: boolean
  periodStart: Date
  periodEnd: Date
}

/**
 * Parse the subscription JSONB field from the User record.
 */
function parseSubscription(raw: unknown): Record<string, unknown> | null {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>
  }
  return null
}

/**
 * Calculate the billing period for a user.
 * Pro users with an active subscription period align to Stripe billing cycle.
 * Free users and expired subscriptions use the user's signup anniversary day.
 * e.g., signed up March 15 → periods run 15th to 14th of each month.
 * If the signup day exceeds the current month's length, clamps to last day.
 */
function calculateBillingPeriod(
  sub: Record<string, unknown> | null,
  now: Date,
  userCreatedAt?: Date
): { periodStart: Date; periodEnd: Date } {
  if (sub && typeof sub.currentPeriodEnd === 'string') {
    const subPeriodEnd = new Date(sub.currentPeriodEnd)
    if (subPeriodEnd.getTime() > now.getTime()) {
      return {
        periodStart: subtractOneMonth(subPeriodEnd),
        periodEnd: subPeriodEnd,
      }
    }
  }

  // Use signup anniversary day as billing anchor, fallback to 1st if unknown
  const anchorDay = userCreatedAt ? userCreatedAt.getUTCDate() : 1
  const year = now.getUTCFullYear()
  const month = now.getUTCMonth()

  // Clamp anchor day to last day of current month
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  const effectiveDay = Math.min(anchorDay, daysInMonth)

  const anchorThisMonth = new Date(Date.UTC(year, month, effectiveDay))

  let periodStart: Date
  let periodEnd: Date

  if (now.getTime() >= anchorThisMonth.getTime()) {
    // We're past (or on) this month's anchor → period is anchorThisMonth to day before next anchor
    periodStart = anchorThisMonth
    // Next anchor: clamp to days in next month
    const nextMonth = month + 1
    const nextYear = nextMonth > 11 ? year + 1 : year
    const nextMonthNorm = nextMonth % 12
    const daysInNextMonth = new Date(Date.UTC(nextYear, nextMonthNorm + 1, 0)).getUTCDate()
    const nextAnchorDay = Math.min(anchorDay, daysInNextMonth)
    periodEnd = new Date(Date.UTC(nextYear, nextMonthNorm, nextAnchorDay) - 1)
  } else {
    // We're before this month's anchor → period started last month's anchor
    const prevMonth = month - 1
    const prevYear = prevMonth < 0 ? year - 1 : year
    const prevMonthNorm = ((prevMonth % 12) + 12) % 12
    const daysInPrevMonth = new Date(Date.UTC(prevYear, prevMonthNorm + 1, 0)).getUTCDate()
    const prevAnchorDay = Math.min(anchorDay, daysInPrevMonth)
    periodStart = new Date(Date.UTC(prevYear, prevMonthNorm, prevAnchorDay))
    periodEnd = new Date(anchorThisMonth.getTime() - 1)
  }

  return { periodStart, periodEnd }
}

/**
 * Check a user's monthly AI usage quota.
 *
 * Sequence: DB (get plan) → SSM (get limit) → DB (aggregate usage).
 * SSM call is intentionally between DB calls so we don't hold a connection
 * during external I/O.
 */
export async function getUsageQuota(userId: string): Promise<QuotaResult> {
  const prisma = await getPrismaClient()
  const now = new Date()

  // 1. Get user subscription + signup date (DB call #1)
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { subscription: true, createdAt: true },
  })

  const sub = parseSubscription(user?.subscription)
  const plan = (sub && typeof sub.plan === 'string') ? sub.plan : 'free'

  // 2. Get limit from SSM (external call — NOT inside a DB transaction)
  const monthlyLimitCents = await getMonthlyLimitCents(plan)

  // 3. Calculate billing period (uses signup date as anchor for free users)
  const { periodStart, periodEnd } = calculateBillingPeriod(sub, now, user?.createdAt ?? undefined)

  // 4. Aggregate usage (DB call #2)
  const aggregate = await prisma.apiUsage.aggregate({
    where: { userId, createdAt: { gte: periodStart, lte: periodEnd } },
    _sum: { costCents: true },
  })

  const totalCostCents = aggregate._sum.costCents ?? 0

  return {
    plan,
    monthlyLimitCents,
    totalCostCents,
    exceeded: totalCostCents >= monthlyLimitCents,
    periodStart,
    periodEnd,
  }
}
