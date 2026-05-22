/**
 * Stores Index
 * Exports all Zustand stores
 */

export { useAuthStore, setupAuthStateListener } from './auth-store'
export { useCapturesStore } from './captures-store'
export {
  useTaskStore,
  useFilteredTasks,
  useTaskApps,
  type TaskFilters,
  type TaskSortBy,
} from './task-store'
export {
  useSettingsStore,
  useGeneralSettings,
  useCaptureSettings,
  usePrivacySettings,
  type QuestionMode,
  type RetentionPeriod,
  type BlockedApp,
  type SettingsState,
} from './settings-store'
export {
  useQuestionsStore,
  usePendingQuestions,
  useQuestionPanel,
  useQuestionStats,
  useQuestionBadge,
  type Question,
  type QuestionStatus,
  type QuestionStats,
} from './questions-store'
export {
  useWorkflowStore,
  useActiveWorkflow,
  useRecentWorkflows,
  useAiStatus,
  useAnalysisCount,
  useQuotaExceeded,
} from './workflow-store'
export {
  useSyncStore,
  useSyncStatus,
  useSyncVisualState,
  deriveSyncVisualState,
  type SyncState,
  type SyncVisualState,
} from './sync-store'
export {
  useSubscriptionStore,
  useSubscriptionPlan,
  useSubscription,
  type SubscriptionState,
} from './subscription-store'
export {
  usePlatformStore,
  useFilteredPlatforms,
  usePlatformCount,
  type PlatformFilters,
  type PlatformSortBy,
  type PlatformFilterType,
} from './platform-store'
