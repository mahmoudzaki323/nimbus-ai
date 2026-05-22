// Renderer-specific types
// Core data models are in src/shared/types.ts

export interface TimelineFilter {
  app?: string
  dateRange?: {
    start: Date
    end: Date
  }
  taskId?: string
  workflowId?: string | null
}

export interface SearchQuery {
  query: string
  filters?: TimelineFilter
}

// Local sync status
export type LocalSyncStatus = 'pending' | 'syncing' | 'synced' | 'failed'

// Local capture from storage (matches the IPC return type)
export interface LocalCapture {
  id: string
  timestamp: number
  screenshot_path: string | null
  active_app: string | null
  active_url: string | null
  trigger_type: string
  mouse_position: string | null
  created_at: number
  sync_status: LocalSyncStatus
  sync_attempts: number
  last_sync_attempt: number | null
  workflow_id?: string | null
  workflow_name?: string | null
}

// Get captures options
export interface GetCapturesOptions {
  limit?: number
  offset?: number
  syncStatus?: LocalSyncStatus
  fromTimestamp?: number
  toTimestamp?: number
  order?: 'asc' | 'desc'
  workflowId?: string | null
}

// Get captures result
export interface GetCapturesResult {
  captures: LocalCapture[]
  total: number
  hasMore: boolean
}

// Timeline view types
export interface TimelineCapture extends LocalCapture {
  // Parsed JSON fields for easier access
  parsedActiveApp?: {
    bundle_id: string | null
    name: string
    window_title: string
  }
  parsedMousePosition?: { x: number; y: number }
  // Screenshot data (loaded on demand)
  screenshotData?: string
}

export interface DateGroup {
  label: string // "Today", "Yesterday", or formatted date
  date: Date
  captures: TimelineCapture[]
}

export interface TimeGroup {
  startTime: number
  endTime: number
  label: string // e.g., "2:30 PM - 2:45 PM"
  captures: TimelineCapture[]
  workflowId?: string
  workflowName?: string
}

// Pagination state
export interface TimelinePagination {
  offset: number
  limit: number
  hasMore: boolean
  total: number
  isLoading: boolean
  isLoadingMore: boolean
}

// Quick actions
export type CaptureQuickAction = 'delete' | 'annotate' | 'view'

// Keyboard navigation
export interface TimelineNavigationState {
  selectedCaptureId: string | null
  selectedIndex: number
}

// Search types
export interface SearchFilters {
  apps?: string[]
  dateRange?: {
    start: Date
    end: Date
  }
  taskId?: string | null
  workflowId?: string | null
}

export interface SearchResult {
  capture: TimelineCapture
  excerpt: string
  matches: string[]
  score: number
  task?: {
    id: string
    name: string
  } | null
}

export interface SearchResponse {
  results: SearchResult[]
  total: number
}

export interface ParsedQuery {
  keywords: string
  dateRange?: {
    start: Date
    end: Date
  }
  apps?: string[]
}

export type SearchSuggestionType = 'recent' | 'suggested'

export interface SearchSuggestion {
  type: SearchSuggestionType
  query: string
  label?: string
}
