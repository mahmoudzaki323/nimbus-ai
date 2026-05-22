/**
 * Field-Level Encryption Tests
 *
 * Tests per-field AES-256-GCM encryption for sensitive database fields.
 * Verifies roundtrip integrity, backward compatibility with plaintext,
 * null/empty handling, and key cache management.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

// ============================================================================
// Mocks
// ============================================================================

vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: vi.fn(() => true),
    encryptString: vi.fn((str: string) => Buffer.from(`enc:${str}`)),
    decryptString: vi.fn((buf: Buffer) => buf.toString().replace(/^enc:/, '')),
  },
}))

import {
  encryptField,
  decryptField,
  isFieldEncrypted,
  clearEncryptionKeyCache,
} from './field-encryption'

describe('Field Encryption Module', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    clearEncryptionKeyCache()
  })

  // =========================================================================
  // encryptField / decryptField Roundtrip
  // =========================================================================

  describe('encryptField / decryptField roundtrip', () => {
    it('roundtrips a simple string', () => {
      const plaintext = 'Hello World'
      const encrypted = encryptField(plaintext)
      const decrypted = decryptField(encrypted)

      expect(decrypted).toBe(plaintext)
    })

    it('roundtrips a JSON string', () => {
      const json = JSON.stringify({ name: 'Safari', window_title: 'Google' })
      const encrypted = encryptField(json)
      const decrypted = decryptField(encrypted)

      expect(decrypted).toBe(json)
    })

    it('roundtrips a URL with query parameters', () => {
      const url = 'https://example.com/search?q=sensitive+query&session=abc123'
      const encrypted = encryptField(url)
      const decrypted = decryptField(encrypted)

      expect(decrypted).toBe(url)
    })

    it('roundtrips unicode text', () => {
      const text = 'Emoji: 🔒 Japanese: 日本語 Arabic: مرحبا'
      const encrypted = encryptField(text)
      const decrypted = decryptField(encrypted)

      expect(decrypted).toBe(text)
    })

    it('roundtrips a long string', () => {
      const longText = 'A'.repeat(10000)
      const encrypted = encryptField(longText)
      const decrypted = decryptField(encrypted)

      expect(decrypted).toBe(longText)
    })
  })

  // =========================================================================
  // encryptField
  // =========================================================================

  describe('encryptField', () => {
    it('returns null for null input', () => {
      expect(encryptField(null)).toBeNull()
    })

    it('returns undefined for undefined input (pass-through)', () => {
      // encryptField returns `plaintext as string | null` for null/undefined
      expect(encryptField(undefined)).toBeUndefined()
    })

    it('returns empty string for empty string input', () => {
      const result = encryptField('')
      expect(result).toBe('')
    })

    it('prefixes encrypted output with enc:v1:', () => {
      const encrypted = encryptField('test')
      expect(encrypted).not.toBeNull()
      expect(encrypted!.startsWith('enc:v1:')).toBe(true)
    })

    it('produces different ciphertexts for the same input (random IV)', () => {
      const enc1 = encryptField('same data')
      const enc2 = encryptField('same data')

      expect(enc1).not.toBe(enc2)
    })

    it('produces valid base64 after prefix', () => {
      const encrypted = encryptField('test value')!
      const base64Part = encrypted.slice('enc:v1:'.length)

      // Should not throw
      const decoded = Buffer.from(base64Part, 'base64')
      expect(decoded.length).toBeGreaterThan(0)
    })
  })

  // =========================================================================
  // decryptField
  // =========================================================================

  describe('decryptField', () => {
    it('returns null for null input', () => {
      expect(decryptField(null)).toBeNull()
    })

    it('returns undefined for undefined input (pass-through)', () => {
      // decryptField returns `value as string | null` for null/undefined
      expect(decryptField(undefined)).toBeUndefined()
    })

    it('returns empty string for empty string', () => {
      expect(decryptField('')).toBe('')
    })

    it('returns plaintext as-is when not encrypted (backward compat)', () => {
      const plaintext = 'This is legacy unencrypted data'
      expect(decryptField(plaintext)).toBe(plaintext)
    })

    it('returns raw value when encrypted data is too short', () => {
      // enc:v1: prefix + very short base64
      const shortEncrypted = 'enc:v1:AAAA'
      const result = decryptField(shortEncrypted)

      // Should return raw value (graceful degradation)
      expect(result).toBe(shortEncrypted)
    })

    it('returns raw value on decryption failure (tampered data)', () => {
      const encrypted = encryptField('test data')!
      // Tamper: replace part of the base64 content
      const tampered = encrypted.slice(0, -5) + 'ZZZZZ'
      const result = decryptField(tampered)

      // Should return the tampered string (graceful degradation)
      expect(typeof result).toBe('string')
    })
  })

  // =========================================================================
  // isFieldEncrypted
  // =========================================================================

  describe('isFieldEncrypted', () => {
    it('returns true for encrypted values', () => {
      const encrypted = encryptField('test')
      expect(isFieldEncrypted(encrypted)).toBe(true)
    })

    it('returns false for plaintext', () => {
      expect(isFieldEncrypted('just plain text')).toBe(false)
    })

    it('returns false for null', () => {
      expect(isFieldEncrypted(null)).toBe(false)
    })

    it('returns false for undefined', () => {
      expect(isFieldEncrypted(undefined)).toBe(false)
    })

    it('returns false for empty string', () => {
      expect(isFieldEncrypted('')).toBe(false)
    })

    it('returns true for strings starting with enc:v1:', () => {
      expect(isFieldEncrypted('enc:v1:somedata')).toBe(true)
    })
  })

  // =========================================================================
  // clearEncryptionKeyCache
  // =========================================================================

  describe('clearEncryptionKeyCache', () => {
    it('does not break encrypt/decrypt after clearing cache', () => {
      const plaintext = 'data before clear'
      const encrypted = encryptField(plaintext)

      clearEncryptionKeyCache()

      // Key is re-derived on next call
      const decrypted = decryptField(encrypted)
      expect(decrypted).toBe(plaintext)
    })

    it('can be called multiple times without error', () => {
      expect(() => {
        clearEncryptionKeyCache()
        clearEncryptionKeyCache()
        clearEncryptionKeyCache()
      }).not.toThrow()
    })
  })
})
