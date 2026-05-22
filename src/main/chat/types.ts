/**
 * Chat Feature Types
 *
 * Types for the conversational AI chat that queries the user's
 * recorded workflow data and returns natural language responses.
 */

// ============================================================================
// Chat Messages
// ============================================================================

export type ChatRole = 'user' | 'assistant'

export interface ChatMessage {
  id: string
  role: ChatRole
  content: string
  timestamp: number
  references?: ChatReference[]
}

export interface ChatReference {
  type: 'task' | 'platform' | 'workflow'
  id: string
  name: string
  description: string
}

// ============================================================================
// IPC Request/Response
// ============================================================================

export interface ChatSendRequest {
  message: string
  history: ChatMessage[]
  selectedWorkflowId?: string | null
}

export interface ChatResponse {
  success: boolean
  message?: ChatMessage
  error?: string
  workflowOptions?: RetrievedWorkflowOption[]
  selectedWorkflowId?: string | null
  workflowSelectionSuggested?: boolean
  workflowDigest?: {
    total: number
    workflows: RetrievedWorkflow[]
  }
  selectedWorkflowDetail?: RetrievedWorkflowDetail | null
}

// ============================================================================
// Streaming
// ============================================================================

export interface ChatStreamResult {
  cleanContent: string
  references: ChatReference[]
  analyzeResult: {
    content: string
    usage: { inputTokens: number; outputTokens: number; totalTokens: number }
    latencyMs: number
  }
  contextResult: {
    context: RetrievedContext
    workflowOptions: RetrievedWorkflowOption[]
    selectedWorkflowId: string | null
    workflowSelectionSuggested: boolean
  }
}

// ============================================================================
// Retrieved Context (from backend search)
// ============================================================================

export interface RetrievedContext {
  tasks: RetrievedTask[]
  platforms: RetrievedPlatform[]
  workflows: RetrievedWorkflow[]
  analyses: RetrievedAnalysis[]
  selectedWorkflow: RetrievedWorkflowDetail | null
}

export interface RetrievedTask {
  id: string
  name: string
  description: string
  confidence: number
  occurrence_count: number
  last_performed: string | null
  platforms: string[]
}

export interface RetrievedPlatform {
  id: string
  name: string
  type: string
  knowledge: string
  workflow_count: number
  last_seen: string
  related_tasks: Array<{
    id: string
    name: string
    occurrence_count: number
  }>
}

export interface RetrievedAnalysis {
  id: string
  workflow_id: string
  understanding: string
  confidence: number
  created_at: string
}

export interface RetrievedWorkflowOption {
  id: string
  name: string
  started_at: number
  ended_at: number | null
  capture_count: number
  analysis_count: number
  status: 'recording' | 'processing' | 'completed' | 'error' | 'unknown'
}

export interface RetrievedWorkflow extends RetrievedWorkflowOption {
  summary: string | null
  source: 'local' | 'cloud' | 'merged'
}

export interface RetrievedWorkflowDetail {
  workflow: RetrievedWorkflow
  tasks: Array<{
    id: string
    name: string
    description: string
    confidence: number
  }>
  platforms: Array<{
    id: string
    name: string
    type: string
    knowledge: string
  }>
  analyses: Array<{
    id: string
    understanding: string
    confidence: number
    created_at: number
  }>
  questions: Array<{
    id: string
    question_text: string
    status: string
  }>
}
