/**
 * Local Storage Module
 *
 * Exports all storage functionality for use in the main process.
 */

// Re-export types
export type {
  SyncStatus,
  QueuePriority,
  LocalCapture,
  LocalCaptureInput,
  SyncQueueItem,
  SyncQueueBatch,
  LocalSettings,
  StorageMetrics,
  CaptureQueryOptions,
  StorageSaveResult,
  StorageGetResult,
  LocalWorkflowSession,
  WorkflowSessionSummary,
  LocalTaskSession,
  TaskSessionSummary
} from './types'

export { DEFAULT_LOCAL_SETTINGS } from './types'

// Re-export service functions (main API)
export {
  initStorage,
  shutdownStorage,
  saveCapture,
  saveCaptureSync,
  getCaptures,
  getCapturesCount,
  getCaptureById,
  getWorkflowDetail,
  deleteCapture,
  readScreenshot,
  createWorkflowSession,
  endWorkflowSession,
  renameWorkflowSession,
  deleteWorkflowSession,
  deleteAllWorkflowSessions,
  getActiveWorkflowSession,
  listWorkflowSessions,
  getWorkflowSessionSummaryById,
  createTaskSession,
  endTaskSession,
  deleteTaskSession,
  deleteAllTaskSessions,
  getActiveTaskSession,
  listTaskSessions,
  getTaskSessionSummaryById,
  listAllWorkflows,
  deleteWorkflow,
  deleteWorkflowData,
  deleteAllWorkflows,
  deleteAllWorkflowData,
  getNextSyncBatch,
  markBatchAsPending,
  markBatchAsSyncing,
  markBatchAsSynced,
  markBatchAsFailed,
  requeueFailedCaptures,
  updateCaptureSyncStatus,
  getStorageMetrics,
  isStorageLimitApproaching,
  isStorageLimitExceeded,
  performAutoCleanup,
  enforceStorageLimit,
  getLocalSettings,
  updateLocalSettings,
  backupDatabase,
  shouldBackup,
  getAppDataPath,
  getCapturesBasePath,
  isStorageInitialized
} from './service'

export type { SaveCaptureInput, WorkflowDeletionResult } from './service'

// Re-export compression functions
export {
  compressScreenshot,
  getImageMetadata,
  processScreenshotCapture,
  createThumbnail,
  DEFAULT_COMPRESSION_OPTIONS
} from './compression'

export type { CompressionOptions } from './compression'

// Re-export encryption functions
export {
  encryptBuffer,
  decryptBuffer,
  decryptIfNeeded,
  isEncrypted
} from './encryption'

// Re-export filesystem functions (for advanced use)
export {
  getDateDirectoryPath,
  generateScreenshotPath,
  saveScreenshot,
  readScreenshot as readScreenshotFile,
  deleteScreenshot,
  screenshotExists,
  calculateStorageUsed,
  getScreenshotList
} from './filesystem'

// Re-export database functions (for advanced use)
export {
  getDatabase,
  getSetting,
  setSetting
} from './database'

// Re-export metrics functions (advanced monitoring)
export {
  getStorageSummary,
  getStorageHealth,
  getAvailableStorageGb,
  hasSpaceForCapture,
  cleanupOldCaptures,
  forceCleanup
} from './metrics'

export type { StorageHealth } from './metrics'

// Re-export backup scheduler functions
export {
  startBackupScheduler,
  stopBackupScheduler,
  getBackupStatus,
  setBackupInterval,
  forceBackup,
  isSchedulerRunning
} from './backup'
