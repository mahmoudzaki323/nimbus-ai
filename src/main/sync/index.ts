/**
 * Sync Module
 *
 * Background sync engine that uploads captures from the local queue to the cloud.
 * Re-exports all public sync functionality.
 */

// Types
export type {
  SyncConfig,
  SyncStatus,
  SyncState,
  NetworkStatus,
  ConnectionType,
  BatchProgress,
  RetryInfo,
  SyncEventType,
  SyncEvent,
  PrepareUploadRequest,
  PrepareUploadResponse,
  CapturesBatchRequest,
  CapturesBatchResponse,
  CaptureMetadata,
  UploadInfo,
  FailedCapture
} from './types'

export { DEFAULT_SYNC_CONFIG } from './types'

// Service
export {
  SyncService,
  getSyncService,
  initSyncService,
  shutdownSyncService
} from './service'

// API Client
export { SyncApiClient, getSyncApiClient } from './api-client'

// IPC
export {
  registerSyncIpcHandlers,
  unregisterSyncIpcHandlers,
  setupSyncEventForwarding,
  SYNC_IPC_CHANNELS
} from './ipc'
