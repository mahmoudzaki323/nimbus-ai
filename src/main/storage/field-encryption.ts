/**
 * Field-Level Encryption for SQLite
 *
 * Encrypts sensitive database fields using AES-256-GCM.
 * Uses Electron safeStorage for key derivation.
 *
 * Encrypted values are stored as base64 strings prefixed with "enc:v1:"
 * to distinguish from plaintext (backward compatibility).
 *
 * Sensitive fields encrypted:
 * - captures.active_app — App name/window title (JSON string)
 * - captures.active_url — Full URL (may contain search queries, session tokens)
 * - analyses.understanding — AI analysis of user behavior
 * - questions.question_text — AI-generated questions about user activities
 * - questions.answer — User answers to those questions
 * - workflows.summary — AI-generated workflow summaries
 */

import { safeStorage } from 'electron'
import { randomBytes, createCipheriv, createDecipheriv, createHash } from 'crypto'

const ALGORITHM = 'aes-256-gcm'
const IV_LENGTH = 12
const TAG_LENGTH = 16
const ENCRYPTED_PREFIX = 'enc:v1:'
const KEY_SOURCE = 'nimbus-field-encryption-key-v1'

let cachedKey: Buffer | null = null

function getFieldEncryptionKey(): Buffer {
  if (cachedKey) return cachedKey

  if (safeStorage.isEncryptionAvailable()) {
    const encrypted = safeStorage.encryptString(KEY_SOURCE)
    cachedKey = createHash('sha256').update(encrypted).digest()
  } else {
    console.warn('[FieldEncryption] safeStorage unavailable — using fallback key derivation')
    const os = require('os')
    cachedKey = createHash('sha256')
      .update(`${KEY_SOURCE}-${os.hostname()}-${os.userInfo().username}`)
      .digest()
  }

  return cachedKey
}

/**
 * Encrypt a string field value.
 * Returns "enc:v1:<base64(iv + authTag + ciphertext)>"
 * Returns null/empty values unchanged.
 */
export function encryptField(plaintext: string | null | undefined): string | null {
  if (plaintext == null || plaintext === '') return plaintext as string | null

  const key = getFieldEncryptionKey()
  const iv = randomBytes(IV_LENGTH)
  const cipher = createCipheriv(ALGORITHM, key, iv)

  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const authTag = cipher.getAuthTag()

  const packed = Buffer.concat([iv, authTag, encrypted])
  return ENCRYPTED_PREFIX + packed.toString('base64')
}

/**
 * Decrypt a field value.
 * If the value doesn't have the encrypted prefix, returns it as-is (backward compat).
 */
export function decryptField(value: string | null | undefined): string | null {
  if (value == null || value === '') return value as string | null
  if (!value.startsWith(ENCRYPTED_PREFIX)) return value // plaintext (legacy data)

  try {
    const key = getFieldEncryptionKey()
    const packed = Buffer.from(value.slice(ENCRYPTED_PREFIX.length), 'base64')

    if (packed.length < IV_LENGTH + TAG_LENGTH + 1) {
      console.error('[FieldEncryption] Encrypted data too short')
      return value // Return raw if can't decrypt
    }

    const iv = packed.subarray(0, IV_LENGTH)
    const authTag = packed.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH)
    const ciphertext = packed.subarray(IV_LENGTH + TAG_LENGTH)

    const decipher = createDecipheriv(ALGORITHM, key, iv)
    decipher.setAuthTag(authTag)

    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
  } catch (error) {
    console.error('[FieldEncryption] Decryption failed:', error)
    return value // Return raw on failure (graceful degradation)
  }
}

/**
 * Check if a value is encrypted.
 */
export function isFieldEncrypted(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.startsWith(ENCRYPTED_PREFIX)
}

/**
 * Clear the cached encryption key.
 * Call this when the app is shutting down or on auth state change.
 */
export function clearEncryptionKeyCache(): void {
  cachedKey = null
}
