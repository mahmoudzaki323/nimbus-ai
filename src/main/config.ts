/**
 * Centralized configuration accessors for the Nimbus main process.
 */

/**
 * Returns the API base URL, stripping any trailing slash.
 * Requires API_BASE_URL env var to be set — logs a warning and returns empty string if missing.
 */
export function getApiBaseUrl(): string {
  const url = process.env.API_BASE_URL
  if (!url) {
    console.warn(
      '[Config] API_BASE_URL is not configured. Cloud sync and API key generation will not work. ' +
      'Set API_BASE_URL in .env to your backend API Gateway URL.'
    )
    return ''
  }
  return url.replace(/\/+$/, '')
}
