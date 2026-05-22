import { SSMClient, GetParameterCommand } from '@aws-sdk/client-ssm'

const client = new SSMClient({})

const cache = new Map<string, { value: string; expiresAt: number }>()
const CACHE_TTL_MS = 5 * 60 * 1000 // 5 minutes

/**
 * Fetch a SecureString parameter from AWS SSM Parameter Store.
 * Results are cached in memory for 5 minutes to reduce API calls
 * during Lambda container reuse.
 */
export async function getSecureParameter(name: string): Promise<string> {
  const now = Date.now()
  const cached = cache.get(name)
  if (cached && cached.expiresAt > now) {
    return cached.value
  }

  const command = new GetParameterCommand({
    Name: name,
    WithDecryption: true,
  })

  const response = await client.send(command)
  const value = response.Parameter?.Value

  if (!value) {
    throw new Error(`SSM parameter not found or empty: ${name}`)
  }

  cache.set(name, { value, expiresAt: now + CACHE_TTL_MS })
  return value
}
