/**
 * Screenshot Encryption Module
 *
 * Encrypts/decrypts screenshot files using AES-256-GCM.
 * Encryption key is derived from Electron's safeStorage API.
 */

import { safeStorage } from 'electron'
import { randomBytes, createCipheriv, createDecipheriv, createHash } from 'crypto'
import { hostname, userInfo } from 'os'

const ALGORITHM = 'aes-256-gcm'
const IV_LENGTH = 12 // GCM standard
const TAG_LENGTH = 16 // GCM auth tag
const KEY_SOURCE = 'nimbus-screenshot-encryption-key-v1'

// Encrypted file format: [IV (12 bytes)] [Auth Tag (16 bytes)] [Ciphertext]

let cachedKey: Buffer | null = null

/**
 * Get or derive the encryption key using safeStorage.
 * Falls back to a deterministic key if safeStorage is unavailable (logged warning).
 */
function getEncryptionKey(): Buffer {
  if (cachedKey) return cachedKey

  if (safeStorage.isEncryptionAvailable()) {
    // Use safeStorage to encrypt a known seed, then derive a key from it.
    // This is deterministic per-machine (safeStorage uses OS keychain).
    const encrypted = safeStorage.encryptString(KEY_SOURCE)
    cachedKey = createHash('sha256').update(encrypted).digest()
  } else {
    console.warn('[Encryption] safeStorage unavailable — using fallback key (less secure)')
    // Fallback: derive from machine-specific values
    cachedKey = createHash('sha256')
      .update(`${KEY_SOURCE}-${hostname()}-${userInfo().username}`)
      .digest()
  }

  return cachedKey
}

/**
 * Encrypt a buffer (screenshot data).
 * Returns a single buffer: [IV (12)] [AuthTag (16)] [Ciphertext]
 */
export function encryptBuffer(plaintext: Buffer): Buffer {
  const key = getEncryptionKey()
  const iv = randomBytes(IV_LENGTH)

  const cipher = createCipheriv(ALGORITHM, key, iv)
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()])
  const authTag = cipher.getAuthTag()

  // Pack: IV + AuthTag + Ciphertext
  return Buffer.concat([iv, authTag, encrypted])
}

/**
 * Decrypt a buffer that was encrypted with encryptBuffer().
 * Expects format: [IV (12)] [AuthTag (16)] [Ciphertext]
 */
export function decryptBuffer(packed: Buffer): Buffer {
  if (packed.length < IV_LENGTH + TAG_LENGTH + 1) {
    throw new Error('Encrypted data too short')
  }

  const key = getEncryptionKey()
  const iv = packed.subarray(0, IV_LENGTH)
  const authTag = packed.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH)
  const ciphertext = packed.subarray(IV_LENGTH + TAG_LENGTH)

  const decipher = createDecipheriv(ALGORITHM, key, iv)
  decipher.setAuthTag(authTag)

  return Buffer.concat([decipher.update(ciphertext), decipher.final()])
}

/**
 * Check if a buffer appears to be encrypted (heuristic).
 * WebP files start with "RIFF", PNG with 0x89504E47.
 * If neither header is found, assume encrypted.
 */
export function isEncrypted(buffer: Buffer): boolean {
  if (buffer.length < 4) return true
  // WebP: starts with "RIFF"
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46
  ) {
    return false
  }
  // PNG: starts with 0x89 0x50 0x4E 0x47
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return false
  }
  return true
}

/**
 * Decrypt a buffer if it appears encrypted, otherwise return as-is.
 * Provides backward compatibility with legacy unencrypted screenshots.
 */
export function decryptIfNeeded(buffer: Buffer): Buffer {
  return isEncrypted(buffer) ? decryptBuffer(buffer) : buffer
}
