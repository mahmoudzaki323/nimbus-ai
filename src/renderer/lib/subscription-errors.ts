/**
 * Normalize subscription/checkout error messages so UI surfaces actionable feedback.
 */
export function normalizeSubscriptionErrorMessage(error: unknown, fallback: string): string {
  const rawMessage =
    typeof error === 'string'
      ? error
      : (error as { message?: string } | null)?.message

  const message = rawMessage
    ?.replace(/^Error invoking remote method '[^']+': Error:\s*/i, '')
    ?.trim()

  if (!message) {
    return fallback
  }

  if (/^an unexpected error occurred$/i.test(message)) {
    return 'Billing is temporarily unavailable. Please try again shortly.'
  }

  if (/^not_authenticated$/i.test(message)) {
    return 'Session expired. Please sign in again.'
  }

  if (/rate limit exceeded/i.test(message)) {
    return 'Too many billing attempts. Please wait a minute and try again.'
  }

  if (/STRIPE_PRO_PRICE_ID is not configured/i.test(message)) {
    return 'Billing is not fully configured yet. Please contact support.'
  }

  return message
}
