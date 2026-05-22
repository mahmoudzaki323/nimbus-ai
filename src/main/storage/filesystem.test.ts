/**
 * Filesystem Storage Module Tests
 *
 * SECURITY CRITICAL: Tests path traversal prevention, directory operations,
 * file enumeration, and screenshot operations.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { join } from 'path'

// ============================================================================
// Mocks
// ============================================================================

const {
  mockGetPath,
  mockExistsSync,
  mockMkdirSync,
  mockUnlinkSync,
  mockReaddirSync,
  mockStatSync,
  mockRmdirSync,
  mockReadFileSync,
  mockWriteFileSync,
  mockWriteFile,
  mockReadFile,
  mockUnlink,
  mockReaddir,
  mockRmdir,
  mockEncryptBuffer,
  mockDecryptIfNeeded,
} = vi.hoisted(() => ({
  mockGetPath: vi.fn(),
  mockExistsSync: vi.fn(),
  mockMkdirSync: vi.fn(),
  mockUnlinkSync: vi.fn(),
  mockReaddirSync: vi.fn(),
  mockStatSync: vi.fn(),
  mockRmdirSync: vi.fn(),
  mockReadFileSync: vi.fn(),
  mockWriteFileSync: vi.fn(),
  mockWriteFile: vi.fn(),
  mockReadFile: vi.fn(),
  mockUnlink: vi.fn(),
  mockReaddir: vi.fn(),
  mockRmdir: vi.fn(),
  mockEncryptBuffer: vi.fn(),
  mockDecryptIfNeeded: vi.fn(),
}))

vi.mock('electron', () => ({
  app: {
    getPath: mockGetPath,
  },
}))

vi.mock('fs', () => ({
  existsSync: mockExistsSync,
  mkdirSync: mockMkdirSync,
  unlinkSync: mockUnlinkSync,
  readdirSync: mockReaddirSync,
  statSync: mockStatSync,
  rmdirSync: mockRmdirSync,
  readFileSync: mockReadFileSync,
  writeFileSync: mockWriteFileSync,
}))

vi.mock('fs/promises', () => ({
  writeFile: mockWriteFile,
  readFile: mockReadFile,
  unlink: mockUnlink,
  readdir: mockReaddir,
  rmdir: mockRmdir,
}))

vi.mock('./encryption', () => ({
  encryptBuffer: mockEncryptBuffer,
  decryptIfNeeded: mockDecryptIfNeeded,
}))

// Import after mocks
import {
  normalizeManagedScreenshotPath,
  getDateDirectoryPath,
  generateScreenshotPath,
  getHashFromFilename,
  ensureDirectoryExists,
  getYearDirectories,
  getAllCaptureFiles,
  saveScreenshot,
  saveScreenshotSync,
  deleteScreenshot,
  deleteScreenshotSync,
  screenshotExists,
  deleteScreenshotsBefore,
  calculateStorageUsed,
  getScreenshotList,
  getCapturesBasePathExport,
} from './filesystem'

describe('Filesystem Module', () => {
  const mockUserDataPath = '/Users/test/Library/Application Support/nimbus'
  const mockCapturesPath = join(mockUserDataPath, 'captures')

  beforeEach(() => {
    vi.clearAllMocks()
    mockGetPath.mockReturnValue(mockUserDataPath)
    mockEncryptBuffer.mockImplementation((buf: Buffer) => buf) // Pass through by default
    mockDecryptIfNeeded.mockImplementation((buf: Buffer) => buf)
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  // ==========================================================================
  // SECURITY CRITICAL: Path Traversal Prevention
  // ==========================================================================

  describe('normalizeManagedScreenshotPath - SECURITY CRITICAL', () => {
    it('should reject path with .. segments attempting to escape', () => {
      const maliciousPath = join(mockCapturesPath, '..', '..', 'etc', 'passwd')
      const result = normalizeManagedScreenshotPath(maliciousPath)

      expect(result).toBeNull()
    })

    it('should reject ../../../etc/passwd attack', () => {
      // Absolute path that resolves outside captures dir
      const maliciousPath = '/etc/passwd'
      const result = normalizeManagedScreenshotPath(maliciousPath)

      expect(result).toBeNull()
    })

    it('should reject path with parent directory traversal', () => {
      const maliciousPath = join(mockCapturesPath, '2024', '01', '..', '..', '..', 'config.json')
      const result = normalizeManagedScreenshotPath(maliciousPath)

      expect(result).toBeNull()
    })

    it('should reject absolute path outside managed directory', () => {
      const outsidePath = '/tmp/malicious.webp'
      const result = normalizeManagedScreenshotPath(outsidePath)

      expect(result).toBeNull()
    })

    it('should reject non-absolute paths', () => {
      const relativePath = 'captures/2024/01/01/screenshot.webp'
      const result = normalizeManagedScreenshotPath(relativePath)

      expect(result).toBeNull()
    })

    it('should reject empty file path', () => {
      const result = normalizeManagedScreenshotPath('')

      expect(result).toBeNull()
    })

    it('should reject whitespace-only path', () => {
      const result = normalizeManagedScreenshotPath('   ')

      expect(result).toBeNull()
    })

    it('should reject file with invalid extension (.txt)', () => {
      const invalidPath = join(mockCapturesPath, '2024', '01', '01', 'malicious.txt')
      const result = normalizeManagedScreenshotPath(invalidPath)

      expect(result).toBeNull()
    })

    it('should reject file with .exe extension', () => {
      const invalidPath = join(mockCapturesPath, '2024', '01', '01', 'malicious.exe')
      const result = normalizeManagedScreenshotPath(invalidPath)

      expect(result).toBeNull()
    })

    it('should reject file with no extension', () => {
      const invalidPath = join(mockCapturesPath, '2024', '01', '01', 'file')
      const result = normalizeManagedScreenshotPath(invalidPath)

      expect(result).toBeNull()
    })

    it('should accept valid .webp path inside captures directory', () => {
      const validPath = join(mockCapturesPath, '2024', '01', '01', '1234567890-abc123.webp')
      const result = normalizeManagedScreenshotPath(validPath)

      expect(result).toBe(validPath)
    })

    it('should accept valid .png path inside captures directory', () => {
      const validPath = join(mockCapturesPath, '2024', '01', '01', '1234567890-abc123.png')
      const result = normalizeManagedScreenshotPath(validPath)

      expect(result).toBe(validPath)
    })

    it('should reject path exactly at captures base directory', () => {
      const result = normalizeManagedScreenshotPath(mockCapturesPath)

      expect(result).toBeNull()
    })

    it('should handle case-insensitive extension validation', () => {
      const upperCasePath = join(mockCapturesPath, '2024', '01', '01', 'screenshot.WEBP')
      const result = normalizeManagedScreenshotPath(upperCasePath)

      expect(result).toBe(upperCasePath)
    })
  })

  // ==========================================================================
  // Path Generation
  // ==========================================================================

  describe('getDateDirectoryPath', () => {
    it('should generate correct directory path for date', () => {
      const timestamp = new Date('2024-01-15T12:30:00Z').getTime()
      const result = getDateDirectoryPath(timestamp)

      // Note: Result depends on local timezone, so we check the pattern
      expect(result).toContain(mockCapturesPath)
      expect(result).toMatch(/\/captures\/\d{4}\/\d{2}\/\d{2}$/)
    })

    it('should pad month and day with zeros', () => {
      const timestamp = new Date('2024-03-05T12:00:00Z').getTime()
      const result = getDateDirectoryPath(timestamp)

      expect(result).toMatch(/\/\d{2}\/\d{2}$/) // Check for two-digit padding
    })
  })

  describe('generateScreenshotPath', () => {
    it('should generate path with timestamp and hash', () => {
      const timestamp = new Date('2024-01-15T12:30:00Z').getTime()
      const buffer = Buffer.from('test screenshot data')
      const result = generateScreenshotPath(timestamp, buffer)

      expect(result).toContain(mockCapturesPath)
      expect(result).toMatch(/\d+-[a-f0-9]{8}\.webp$/)
    })

    it('should include 8-character MD5 hash in filename', () => {
      const timestamp = 1234567890000
      const buffer = Buffer.from('unique content')
      const result = generateScreenshotPath(timestamp, buffer)

      const filename = result.split('/').pop()
      const hashMatch = filename?.match(/-([a-f0-9]{8})\.webp$/)

      expect(hashMatch).toBeTruthy()
      expect(hashMatch![1]).toHaveLength(8)
    })
  })

  describe('getHashFromFilename', () => {
    it('should extract hash from valid filename', () => {
      const filename = '1234567890-abc12345.webp'
      const result = getHashFromFilename(filename)

      expect(result).toBe('abc12345')
    })

    it('should return null for invalid filename format', () => {
      const filename = 'invalid-filename.webp'
      const result = getHashFromFilename(filename)

      expect(result).toBeNull()
    })

    it('should return null for filename without hash', () => {
      const filename = '1234567890.webp'
      const result = getHashFromFilename(filename)

      expect(result).toBeNull()
    })

    it('should return null for non-webp file', () => {
      const filename = '1234567890-abc12345.png'
      const result = getHashFromFilename(filename)

      expect(result).toBeNull()
    })
  })

  // ==========================================================================
  // Directory Operations
  // ==========================================================================

  describe('ensureDirectoryExists', () => {
    it('should create directory if it does not exist', () => {
      const filePath = join(mockCapturesPath, '2024', '01', '01', 'screenshot.webp')
      mockExistsSync.mockReturnValue(false)

      ensureDirectoryExists(filePath)

      expect(mockMkdirSync).toHaveBeenCalledWith(
        join(mockCapturesPath, '2024', '01', '01'),
        { recursive: true }
      )
    })

    it('should not create directory if it already exists', () => {
      const filePath = join(mockCapturesPath, '2024', '01', '01', 'screenshot.webp')
      mockExistsSync.mockReturnValue(true)

      ensureDirectoryExists(filePath)

      expect(mockMkdirSync).not.toHaveBeenCalled()
    })

    it('should handle deeply nested paths with recursive creation', () => {
      const filePath = join(mockCapturesPath, 'a', 'b', 'c', 'd', 'e', 'screenshot.webp')
      mockExistsSync.mockReturnValue(false)

      ensureDirectoryExists(filePath)

      expect(mockMkdirSync).toHaveBeenCalledWith(
        join(mockCapturesPath, 'a', 'b', 'c', 'd', 'e'),
        { recursive: true }
      )
    })

    it('should throw error when mkdir fails due to permissions', () => {
      const filePath = join(mockCapturesPath, '2024', '01', '01', 'screenshot.webp')
      mockExistsSync.mockReturnValue(false)
      mockMkdirSync.mockImplementation(() => {
        throw new Error('EACCES: permission denied')
      })

      expect(() => ensureDirectoryExists(filePath)).toThrow('EACCES: permission denied')
    })
  })

  describe('getYearDirectories', () => {
    it('should return empty array if captures directory does not exist', () => {
      mockExistsSync.mockReturnValue(false)

      const result = getYearDirectories()

      expect(result).toEqual([])
    })

    it('should return only year directories matching YYYY pattern', () => {
      mockExistsSync.mockReturnValue(true)
      mockReaddirSync.mockReturnValue([
        { name: '2024', isDirectory: () => true },
        { name: '2023', isDirectory: () => true },
        { name: 'invalid', isDirectory: () => true },
        { name: 'file.txt', isDirectory: () => false },
        { name: '202', isDirectory: () => true }, // Too short
        { name: '20245', isDirectory: () => true }, // Too long
      ])

      const result = getYearDirectories()

      expect(result).toEqual([
        join(mockCapturesPath, '2024'),
        join(mockCapturesPath, '2023'),
      ])
    })

    it('should handle empty captures directory', () => {
      mockExistsSync.mockReturnValue(true)
      mockReaddirSync.mockReturnValue([])

      const result = getYearDirectories()

      expect(result).toEqual([])
    })
  })

  describe('getAllCaptureFiles', () => {
    it('should return empty array if directory does not exist', () => {
      mockExistsSync.mockReturnValue(false)

      const result = getAllCaptureFiles('/nonexistent/path')

      expect(result).toEqual([])
    })

    it('should recursively find all .webp files', () => {
      const testDir = join(mockCapturesPath, '2024')
      mockExistsSync.mockReturnValue(true)

      // First call: top level
      mockReaddirSync.mockReturnValueOnce([
        { name: '01', isDirectory: () => true, isFile: () => false },
        { name: 'readme.txt', isDirectory: () => false, isFile: () => true },
      ])

      // Second call: month directory
      mockReaddirSync.mockReturnValueOnce([
        { name: '01', isDirectory: () => true, isFile: () => false },
      ])

      // Third call: day directory
      mockReaddirSync.mockReturnValueOnce([
        { name: '1234567890-abc123.webp', isDirectory: () => false, isFile: () => true },
        { name: '1234567891-def456.webp', isDirectory: () => false, isFile: () => true },
        { name: 'other.png', isDirectory: () => false, isFile: () => true },
      ])

      const result = getAllCaptureFiles(testDir)

      expect(result).toHaveLength(2)
      expect(result).toContain(join(testDir, '01', '01', '1234567890-abc123.webp'))
      expect(result).toContain(join(testDir, '01', '01', '1234567891-def456.webp'))
    })

    it('should filter out non-.webp files', () => {
      const testDir = join(mockCapturesPath, '2024')
      mockExistsSync.mockReturnValue(true)
      mockReaddirSync.mockReturnValue([
        { name: 'screenshot.webp', isDirectory: () => false, isFile: () => true },
        { name: 'screenshot.png', isDirectory: () => false, isFile: () => true },
        { name: 'readme.txt', isDirectory: () => false, isFile: () => true },
      ])

      const result = getAllCaptureFiles(testDir)

      expect(result).toHaveLength(1)
      expect(result[0]).toContain('.webp')
    })

    it('should handle large directory tree efficiently', () => {
      const testDir = join(mockCapturesPath, '2024')
      mockExistsSync.mockReturnValue(true)

      // Simulate 100 files across multiple directories
      const files: Array<{ name: string; isDirectory: () => boolean; isFile: () => boolean }> = []
      for (let i = 0; i < 100; i++) {
        files.push({
          name: `${1234567890 + i}-hash${i}.webp`,
          isDirectory: () => false,
          isFile: () => true,
        })
      }
      mockReaddirSync.mockReturnValue(files)

      const result = getAllCaptureFiles(testDir)

      expect(result).toHaveLength(100)
    })
  })

  // ==========================================================================
  // Screenshot Operations
  // ==========================================================================

  describe('saveScreenshot', () => {
    it('should save screenshot with encryption', async () => {
      const timestamp = 1234567890000
      const buffer = Buffer.from('screenshot data')
      const encryptedBuffer = Buffer.from('encrypted data')

      mockExistsSync.mockReturnValue(true)
      mockEncryptBuffer.mockReturnValue(encryptedBuffer)
      mockWriteFile.mockResolvedValue(undefined)

      const result = await saveScreenshot(timestamp, buffer)

      expect(mockEncryptBuffer).toHaveBeenCalledWith(buffer)
      expect(mockWriteFile).toHaveBeenCalledWith(result, encryptedBuffer)
      expect(result).toMatch(/\.webp$/)
    })

    it('should create directory if it does not exist', async () => {
      const timestamp = 1234567890000
      const buffer = Buffer.from('screenshot data')

      // Reset mock implementation from previous test
      mockMkdirSync.mockImplementation(() => undefined)
      // First call checks if dir exists (returns false), second call is inside mkdir
      mockExistsSync.mockReturnValueOnce(false).mockReturnValue(true)
      mockEncryptBuffer.mockReturnValue(buffer)
      mockWriteFile.mockResolvedValue(undefined)

      await saveScreenshot(timestamp, buffer)

      expect(mockMkdirSync).toHaveBeenCalledWith(
        expect.stringContaining('captures'),
        { recursive: true }
      )
    })

    it('should propagate encryption errors', async () => {
      const timestamp = 1234567890000
      const buffer = Buffer.from('screenshot data')

      mockExistsSync.mockReturnValue(true)
      mockEncryptBuffer.mockImplementation(() => {
        throw new Error('Encryption failed')
      })

      await expect(saveScreenshot(timestamp, buffer)).rejects.toThrow('Encryption failed')
    })

    it('should propagate file write errors', async () => {
      const timestamp = 1234567890000
      const buffer = Buffer.from('screenshot data')

      mockExistsSync.mockReturnValue(true)
      mockEncryptBuffer.mockReturnValue(buffer)
      mockWriteFile.mockRejectedValue(new Error('EACCES: permission denied'))

      await expect(saveScreenshot(timestamp, buffer)).rejects.toThrow('EACCES: permission denied')
    })
  })

  describe('saveScreenshotSync', () => {
    it('should save screenshot synchronously with encryption', () => {
      const timestamp = 1234567890000
      const buffer = Buffer.from('screenshot data')
      const encryptedBuffer = Buffer.from('encrypted data')

      mockExistsSync.mockReturnValue(true)
      mockEncryptBuffer.mockReturnValue(encryptedBuffer)

      const result = saveScreenshotSync(timestamp, buffer)

      expect(mockEncryptBuffer).toHaveBeenCalledWith(buffer)
      expect(mockWriteFileSync).toHaveBeenCalledWith(result, encryptedBuffer)
      expect(result).toMatch(/\.webp$/)
    })

    it('should create directory if it does not exist', () => {
      const timestamp = 1234567890000
      const buffer = Buffer.from('screenshot data')

      // Reset mock implementation from previous test
      mockMkdirSync.mockImplementation(() => undefined)
      // First call checks if dir exists (returns false), second call is inside mkdir
      mockExistsSync.mockReturnValueOnce(false).mockReturnValue(true)
      mockEncryptBuffer.mockReturnValue(buffer)

      saveScreenshotSync(timestamp, buffer)

      expect(mockMkdirSync).toHaveBeenCalledWith(
        expect.stringContaining('captures'),
        { recursive: true }
      )
    })
  })

  describe('deleteScreenshot', () => {
    it('should delete existing screenshot', async () => {
      const filePath = join(mockCapturesPath, '2024', '01', '01', 'screenshot.webp')

      mockExistsSync.mockReturnValue(true)
      mockUnlink.mockResolvedValue(undefined)
      mockReaddir.mockResolvedValue([]) // Empty directory for cleanup

      const result = await deleteScreenshot(filePath)

      expect(mockUnlink).toHaveBeenCalledWith(filePath)
      expect(result).toBe(true)
    })

    it('should return false if file does not exist', async () => {
      const filePath = join(mockCapturesPath, '2024', '01', '01', 'nonexistent.webp')

      mockExistsSync.mockReturnValue(false)

      const result = await deleteScreenshot(filePath)

      expect(mockUnlink).not.toHaveBeenCalled()
      expect(result).toBe(false)
    })

    it('should handle deletion errors gracefully', async () => {
      const filePath = join(mockCapturesPath, '2024', '01', '01', 'screenshot.webp')

      mockExistsSync.mockReturnValue(true)
      mockUnlink.mockRejectedValue(new Error('EACCES: permission denied'))

      const result = await deleteScreenshot(filePath)

      expect(result).toBe(false)
    })

    it('should trigger cleanup of empty directories', async () => {
      const filePath = join(mockCapturesPath, '2024', '01', '01', 'screenshot.webp')

      mockExistsSync.mockReturnValue(true)
      mockUnlink.mockResolvedValue(undefined)
      mockReaddir.mockResolvedValue([]) // Directory becomes empty
      mockRmdir.mockResolvedValue(undefined)

      await deleteScreenshot(filePath)

      expect(mockReaddir).toHaveBeenCalled()
    })
  })

  describe('deleteScreenshotSync', () => {
    it('should delete existing screenshot synchronously', () => {
      const filePath = join(mockCapturesPath, '2024', '01', '01', 'screenshot.webp')

      mockExistsSync.mockReturnValue(true)
      mockReaddirSync.mockReturnValue([]) // Empty directory for cleanup

      const result = deleteScreenshotSync(filePath)

      expect(mockUnlinkSync).toHaveBeenCalledWith(filePath)
      expect(result).toBe(true)
    })

    it('should return false if file does not exist', () => {
      const filePath = join(mockCapturesPath, '2024', '01', '01', 'nonexistent.webp')

      mockExistsSync.mockReturnValue(false)

      const result = deleteScreenshotSync(filePath)

      expect(mockUnlinkSync).not.toHaveBeenCalled()
      expect(result).toBe(false)
    })

    it('should handle deletion errors gracefully', () => {
      const filePath = join(mockCapturesPath, '2024', '01', '01', 'screenshot.webp')

      mockExistsSync.mockReturnValue(true)
      mockUnlinkSync.mockImplementation(() => {
        throw new Error('EACCES: permission denied')
      })

      const result = deleteScreenshotSync(filePath)

      expect(result).toBe(false)
    })
  })

  describe('screenshotExists', () => {
    it('should return true if screenshot exists', () => {
      const filePath = join(mockCapturesPath, '2024', '01', '01', 'screenshot.webp')
      mockExistsSync.mockReturnValue(true)

      const result = screenshotExists(filePath)

      expect(result).toBe(true)
    })

    it('should return false if screenshot does not exist', () => {
      const filePath = join(mockCapturesPath, '2024', '01', '01', 'nonexistent.webp')
      mockExistsSync.mockReturnValue(false)

      const result = screenshotExists(filePath)

      expect(result).toBe(false)
    })
  })

  describe('deleteScreenshotsBefore', () => {
    it('should delete screenshots older than timestamp', async () => {
      const cutoffTimestamp = 1234567890000

      mockExistsSync.mockReturnValue(true)
      mockReaddirSync.mockReturnValue([
        { name: '2024', isDirectory: () => true, isFile: () => false },
      ])
      mockReaddirSync.mockReturnValueOnce([
        { name: '2024', isDirectory: () => true, isFile: () => false },
      ])
      mockReaddirSync.mockReturnValueOnce([
        { name: '01', isDirectory: () => true, isFile: () => false },
      ])
      mockReaddirSync.mockReturnValueOnce([
        { name: '01', isDirectory: () => true, isFile: () => false },
      ])
      mockReaddirSync.mockReturnValueOnce([
        { name: '1234567889000-old.webp', isDirectory: () => false, isFile: () => true }, // Older
        { name: '1234567891000-new.webp', isDirectory: () => false, isFile: () => true }, // Newer
      ])

      mockUnlink.mockResolvedValue(undefined)
      mockReaddir.mockResolvedValue([])

      const result = await deleteScreenshotsBefore(cutoffTimestamp)

      expect(result).toBe(1)
      expect(mockUnlink).toHaveBeenCalledTimes(1)
    })

    it('should return 0 if captures directory does not exist', async () => {
      mockExistsSync.mockReturnValue(false)

      const result = await deleteScreenshotsBefore(1234567890000)

      expect(result).toBe(0)
    })
  })

  // ==========================================================================
  // Storage Metrics
  // ==========================================================================

  describe('calculateStorageUsed', () => {
    it('should calculate total storage from all screenshots', () => {
      mockExistsSync.mockReturnValue(true)
      mockReaddirSync.mockReturnValue([
        { name: 'screenshot1.webp', isDirectory: () => false, isFile: () => true },
        { name: 'screenshot2.webp', isDirectory: () => false, isFile: () => true },
      ])
      mockStatSync.mockReturnValueOnce({ size: 1000 } as any)
      mockStatSync.mockReturnValueOnce({ size: 2000 } as any)

      const result = calculateStorageUsed()

      expect(result).toBe(3000)
    })

    it('should return 0 if captures directory does not exist', () => {
      mockExistsSync.mockReturnValue(false)

      const result = calculateStorageUsed()

      expect(result).toBe(0)
    })

    it('should skip files that fail stat (deleted during scan)', () => {
      mockExistsSync.mockReturnValue(true)
      mockReaddirSync.mockReturnValue([
        { name: 'screenshot1.webp', isDirectory: () => false, isFile: () => true },
        { name: 'screenshot2.webp', isDirectory: () => false, isFile: () => true },
      ])
      mockStatSync.mockReturnValueOnce({ size: 1000 } as any)
      mockStatSync.mockImplementationOnce(() => {
        throw new Error('ENOENT: file not found')
      })

      const result = calculateStorageUsed()

      expect(result).toBe(1000)
    })
  })

  describe('getScreenshotList', () => {
    it('should return list of screenshots with metadata', () => {
      mockExistsSync.mockReturnValue(true)
      mockReaddirSync.mockReturnValue([
        { name: '1234567890-abc123.webp', isDirectory: () => false, isFile: () => true },
        { name: '1234567891-def456.webp', isDirectory: () => false, isFile: () => true },
      ])
      mockStatSync.mockReturnValueOnce({ size: 1000 } as any)
      mockStatSync.mockReturnValueOnce({ size: 2000 } as any)

      const result = getScreenshotList()

      expect(result).toHaveLength(2)
      // Should be sorted descending by timestamp
      expect(result[0].timestamp).toBe(1234567891)
      expect(result[0].size).toBe(2000)
      expect(result[0].path).toContain('1234567891-def456.webp')

      expect(result[1].timestamp).toBe(1234567890)
      expect(result[1].size).toBe(1000)
      expect(result[1].path).toContain('1234567890-abc123.webp')
    })

    it('should sort screenshots by timestamp descending', () => {
      mockExistsSync.mockReturnValue(true)
      mockReaddirSync.mockReturnValue([
        { name: '1000000000-old.webp', isDirectory: () => false, isFile: () => true },
        { name: '3000000000-newest.webp', isDirectory: () => false, isFile: () => true },
        { name: '2000000000-mid.webp', isDirectory: () => false, isFile: () => true },
      ])
      mockStatSync.mockReturnValue({ size: 1000 } as any)

      const result = getScreenshotList()

      expect(result[0].timestamp).toBe(3000000000)
      expect(result[1].timestamp).toBe(2000000000)
      expect(result[2].timestamp).toBe(1000000000)
    })

    it('should return empty array if captures directory does not exist', () => {
      mockExistsSync.mockReturnValue(false)

      const result = getScreenshotList()

      expect(result).toEqual([])
    })

    it('should skip files with invalid filename format', () => {
      mockExistsSync.mockReturnValue(true)
      mockReaddirSync.mockReturnValue([
        { name: '1234567890-abc123.webp', isDirectory: () => false, isFile: () => true },
        { name: 'invalid-filename.webp', isDirectory: () => false, isFile: () => true },
      ])
      mockStatSync.mockReturnValue({ size: 1000 } as any)

      const result = getScreenshotList()

      expect(result).toHaveLength(1)
    })
  })

  describe('getCapturesBasePathExport', () => {
    it('should return captures base path', () => {
      const result = getCapturesBasePathExport()

      expect(result).toBe(mockCapturesPath)
    })
  })
})
