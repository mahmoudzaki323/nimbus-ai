import Stripe from 'stripe'
import { getSecureParameter } from './ssm.js'

/**
 * Pinned Stripe API version.
 * Changing this may alter webhook payload shapes (e.g. current_period_end location).
 * Test thoroughly before bumping.
 *
 * Cast to LatestApiVersion is intentional: the stripe SDK types only accept
 * LatestApiVersion, but we pin to an older version for payload stability.
 * When upgrading stripe SDK, update this string and verify webhook field paths.
 */
const STRIPE_API_VERSION = '2025-04-30.basil' as Stripe.LatestApiVersion

let stripeInstance: Stripe | null = null
let stripeCreatedAt = 0
const STRIPE_TTL_MS = 5 * 60 * 1000 // Matches SSM cache TTL (5 min)

/**
 * Get the Stripe client singleton.
 *
 * Stripe API key is fetched from AWS SSM Parameter Store (SecureString).
 * The key path is set via STRIPE_SECRET_KEY_SSM_PATH env var.
 *
 * Lazy-initialized on first call. Recreated when the SSM cache TTL expires
 * so that key rotations propagate without a cold start.
 */
export async function getStripe(): Promise<Stripe> {
  const now = Date.now()
  if (!stripeInstance || (now - stripeCreatedAt) > STRIPE_TTL_MS) {
    const ssmPath = process.env.STRIPE_SECRET_KEY_SSM_PATH
    if (!ssmPath) {
      throw new Error('STRIPE_SECRET_KEY_SSM_PATH environment variable is required')
    }

    const key = await getSecureParameter(ssmPath)
    stripeInstance = new Stripe(key, { apiVersion: STRIPE_API_VERSION })
    stripeCreatedAt = now
  }
  return stripeInstance
}

/**
 * Get the Stripe webhook secret from SSM Parameter Store.
 *
 * Used by webhook handler to verify Stripe signatures.
 */
export async function getStripeWebhookSecret(): Promise<string> {
  const ssmPath = process.env.STRIPE_WEBHOOK_SECRET_SSM_PATH
  if (!ssmPath) {
    throw new Error('STRIPE_WEBHOOK_SECRET_SSM_PATH environment variable is required')
  }

  return getSecureParameter(ssmPath)
}
