/**
 * Subscription plan limits and helpers.
 *
 * Single source of truth for plan definitions. Every handler that needs to
 * know about plan limits imports from here instead of hardcoding values.
 *
 * Limit resolution order (first valid value wins):
 *   1. SSM Parameter Store — updated via AWS Console/CLI, propagates in ≤5 min
 *   2. Environment variable — set in serverless.yml or Lambda config
 *   3. Hardcoded default — last resort, always works
 *
 * To change limits without deploying:
 *   aws ssm put-parameter --name /nimbus/{stage}/free-monthly-limit-cents --value 2000 --type String --overwrite
 *   aws ssm put-parameter --name /nimbus/{stage}/pro-monthly-limit-cents --value 8000 --type String --overwrite
 */

import { getSecureParameter } from './ssm.js'

// Hardcoded defaults — last-resort fallback if SSM and env vars are both unavailable.
// These are YOUR cost caps (what Nimbus pays AI providers per user per month),
// NOT charges to the user. Free users pay $0 but still consume AI API costs.
// Set these to whatever makes sense for your unit economics via SSM.
const HARDCODED_DEFAULTS: Record<string, number> = {
  free: 300,  // $2/month max AI cost you absorb per free user
  pro: 800,   // $6/month max AI cost per pro subscriber (~60% margin on $15/mo)
}

// SSM paths read from serverless.yml env vars
const PLAN_LIMIT_SSM_PATHS: Record<string, string | undefined> = {
  free: process.env.FREE_MONTHLY_LIMIT_SSM_PATH,
  pro: process.env.PRO_MONTHLY_LIMIT_SSM_PATH,
}

// Env var fallbacks (set in serverless.yml or Lambda config)
const PLAN_LIMIT_ENV_VARS: Record<string, string> = {
  free: 'FREE_MONTHLY_LIMIT_CENTS',
  pro: 'PRO_MONTHLY_LIMIT_CENTS',
}

export type PlanName = 'free' | 'pro'

/**
 * Get the monthly usage limit for a plan.
 *
 * Resolution: SSM Parameter Store (5-min cache) → env var → hardcoded default.
 * Falls back to free tier limit for unrecognized plan names.
 */
export async function getMonthlyLimitCents(plan: string): Promise<number> {
  const effectivePlan = plan in HARDCODED_DEFAULTS ? plan : 'free'

  // 1. Try SSM (cached for 5 min by ssm.ts)
  const ssmPath = PLAN_LIMIT_SSM_PATHS[effectivePlan]
  if (ssmPath) {
    try {
      const value = await getSecureParameter(ssmPath)
      const parsed = parseInt(value, 10)
      if (!Number.isNaN(parsed) && parsed > 0) return parsed
    } catch (err) {
      console.warn(`[Subscription] SSM lookup failed for ${ssmPath}, falling back to env/defaults:`, err)
    }
  }

  // 2. Try env var
  const envKey = PLAN_LIMIT_ENV_VARS[effectivePlan]
  const envVal = process.env[envKey]
  if (envVal) {
    const parsed = parseInt(envVal, 10)
    if (!Number.isNaN(parsed) && parsed > 0) return parsed
  }

  // 3. Hardcoded default
  return HARDCODED_DEFAULTS[effectivePlan]
}

/**
 * Subtract one month from a Date without the setUTCMonth day-clamping bug.
 *
 * JavaScript's setUTCMonth can overflow: Mar 31 minus 1 month → "Feb 31" → Mar 3.
 * This helper clamps to the last day of the target month instead.
 *
 * Example: subtractOneMonth(new Date("2026-03-31")) → 2026-02-28T…
 */
export function subtractOneMonth(date: Date): Date {
  const result = new Date(date)
  const targetMonth = result.getUTCMonth() - 1
  result.setUTCMonth(targetMonth)
  // If the month overshot (day didn't fit), clamp to the last day of target month
  if (result.getUTCMonth() !== ((targetMonth + 12) % 12)) {
    // Set day to 0 of the next month = last day of target month
    result.setUTCDate(0)
  }
  return result
}

/**
 * Build a subscription JSONB object for storing in the User record.
 *
 * @param plan - 'free' or 'pro'
 * @param status - Subscription status
 * @param currentPeriodEnd - ISO timestamp of current billing period end
 * @param eventTimestamp - Use the Stripe event timestamp instead of wall clock
 */
export function buildSubscription(
  plan: PlanName,
  status: 'active' | 'canceled' | 'past_due' = 'active',
  currentPeriodEnd?: string,
  eventTimestamp?: Date
) {
  return {
    plan,
    status,
    updatedAt: (eventTimestamp ?? new Date()).toISOString(),
    ...(currentPeriodEnd && { currentPeriodEnd }),
  }
}
