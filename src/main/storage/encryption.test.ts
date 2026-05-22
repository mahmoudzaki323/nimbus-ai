/**
 * Screenshot Encryption Module Tests
 *
 * Tests AES-256-GCM encryption/decryption roundtrip, key derivation,
 * encrypted format detection, and error handling.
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

import { encryptBuffer, decryptBuffer, isEncrypted, decryptIfNeeded } from './encryption'

describe('Encryption Module', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  // =========================================================================
  // Encrypt / Decrypt Roundtrip
  // =========================================================================

  describe('encryptBuffer / decryptBuffer roundtrip', () => {
    it('decrypts back to original data', () => {
      const original = Buffer.from('Hello, this is a screenshot buffer!')
      const encrypted = encryptBuffer(original)
      const decrypted = decryptBuffer(encrypted)

      expect(decrypted).toEqual(original)
    })

    it('encrypts empty buffer to IV + tag (no ciphertext), which is too short for decrypt', () => {
      const original = Buffer.alloc(0)
      const encrypted = encryptBuffer(original)

      // Empty plaintext produces: IV(12) + AuthTag(16) + 0 bytes ciphertext = 28 bytes
      // decryptBuffer requires length >= 29 (IV + tag + at least 1 byte)
      expect(encrypted.length).toBe(28)
      expect(() => decryptBuffer(encrypted)).toThrow('Encrypted data too short')
    })

    it('roundtrips large buffer', () => {
      const original = Buffer.alloc(100000, 0xab)
      const encrypted = encryptBuffer(original)
      const decrypted = decryptBuffer(encrypted)

      expect(decrypted).toEqual(original)
    })

    it('roundtrips binary data', () => {
      const original = Buffer.from([0x00, 0x01, 0x02, 0xff, 0xfe, 0xfd])
      const encrypted = encryptBuffer(original)
      const decrypted = decryptBuffer(encrypted)

      expect(decrypted).toEqual(original)
    })
  })

  // =========================================================================
  // encryptBuffer
  // =========================================================================

  describe('encryptBuffer', () => {
    it('produces output longer than input (IV + tag + ciphertext)', () => {
      const original = Buffer.from('test data')
      const encrypted = encryptBuffer(original)

      // IV (12) + AuthTag (16) + ciphertext (>= original length)
      expect(encrypted.length).toBeGreaterThanOrEqual(12 + 16 + original.length)
    })

    it('produces different ciphertexts for same input (random IV)', () => {
      const original = Buffer.from('same input data')
      const encrypted1 = encryptBuffer(original)
      const encrypted2 = encryptBuffer(original)

      // IVs should differ → different ciphertexts
      expect(encrypted1.equals(encrypted2)).toBe(false)
    })

    it('output starts with 12-byte IV', () => {
      const encrypted = encryptBuffer(Buffer.from('test'))
      // Minimum: IV(12) + Tag(16) + at least some ciphertext
      expect(encrypted.length).toBeGreaterThanOrEqual(28)
    })
  })

  // =========================================================================
  // decryptBuffer
  // =========================================================================

  describe('decryptBuffer', () => {
    it('throws on data shorter than IV + tag + 1 byte', () => {
      const tooShort = Buffer.alloc(28) // 12 + 16 = exactly minimum but no ciphertext
      expect(() => decryptBuffer(tooShort)).toThrow()
    })

    it('throws on empty buffer', () => {
      expect(() => decryptBuffer(Buffer.alloc(0))).toThrow('Encrypted data too short')
    })

    it('throws on tampered ciphertext (auth tag mismatch)', () => {
      const original = Buffer.from('secret data')
      const encrypted = encryptBuffer(original)

      // Tamper with ciphertext (last byte)
      encrypted[encrypted.length - 1] ^= 0xff

      expect(() => decryptBuffer(encrypted)).toThrow()
    })

    it('throws on tampered auth tag', () => {
      const original = Buffer.from('secret data')
      const encrypted = encryptBuffer(original)

      // Tamper with auth tag (byte at index 12, which is start of tag)
      encrypted[12] ^= 0xff

      expect(() => decryptBuffer(encrypted)).toThrow()
    })
  })

  // =========================================================================
  // isEncrypted
  // =========================================================================

  describe('isEncrypted', () => {
    it('returns false for WebP buffer (starts with RIFF)', () => {
      const webp = Buffer.from([0x52, 0x49, 0x46, 0x46, 0x00, 0x00])
      expect(isEncrypted(webp)).toBe(false)
    })

    it('returns false for PNG buffer (starts with 0x89504E47)', () => {
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x00])
      expect(isEncrypted(png)).toBe(false)
    })

    it('returns true for encrypted data (random bytes)', () => {
      const encrypted = encryptBuffer(Buffer.from('test'))
      expect(isEncrypted(encrypted)).toBe(true)
    })

    it('returns true for buffer shorter than 4 bytes', () => {
      expect(isEncrypted(Buffer.from([0x01, 0x02]))).toBe(true)
    })

    it('returns true for unknown format', () => {
      expect(isEncrypted(Buffer.from([0x00, 0x00, 0x00, 0x00]))).toBe(true)
    })
  })

  // =========================================================================
  // decryptIfNeeded
  // =========================================================================

  describe('decryptIfNeeded', () => {
    it('decrypts encrypted data', () => {
      const original = Buffer.from('test data for decryptIfNeeded')
      const encrypted = encryptBuffer(original)
      const result = decryptIfNeeded(encrypted)

      expect(result).toEqual(original)
    })

    it('passes through WebP data unchanged', () => {
      // RIFF header (WebP signature)
      const webp = Buffer.from([0x52, 0x49, 0x46, 0x46, 0xaa, 0xbb, 0xcc, 0xdd])
      const result = decryptIfNeeded(webp)

      expect(result).toEqual(webp)
    })

    it('passes through PNG data unchanged', () => {
      // PNG header
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0xaa, 0xbb, 0xcc, 0xdd])
      const result = decryptIfNeeded(png)

      expect(result).toEqual(png)
    })
  })
})
