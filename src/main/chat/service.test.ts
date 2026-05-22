/**
 * Chat Service Tests
 *
 * Tests the conversational AI chat service that orchestrates:
 * 1. Context retrieval from backend (tasks, platforms, workflows)
 * 2. System prompt building with retrieved context
 * 3. AI call with chat history
 * 4. Reference parsing from AI response
 *
 * Reliability-critical — chat is a key user-facing feature.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { ChatMessage, ChatResponse } from './types'

// ============================================================================
// Mocks
// ============================================================================

// Mock AI client
const mockAIClientAnalyze = vi.fn()
const mockAIProxyClientAnalyze = vi.fn()
const mockAIProxyClientSetApiClient = vi.fn()

vi.mock('../ai/ai-client', () => {
  class AIClient {
    constructor(_apiKey: string) {}
    analyze(...args: any[]) {
      return mockAIClientAnalyze(...args)
    }
  }

  class AIProxyClient {
    setApiClient(...args: any[]) {
      return mockAIProxyClientSetApiClient(...args)
    }
    analyze(...args: any[]) {
      return mockAIProxyClientAnalyze(...args)
    }
  }

  class AIAuthError extends Error {
    constructor(message: string) {
      super(message)
      this.name = 'AIAuthError'
    }
  }

  return { AIClient, AIProxyClient, AIAuthError }
})

// Mock model config
vi.mock('../ai/model-config', () => ({
  getModelForChat: () => 'grok-4-1-fast',
}))

// Mock AI key manager
const mockAiKeyManager = {
  useProxy: false,
  getKey: vi.fn(async () => 'test-api-key'),
  refreshKey: vi.fn(async () => {}),
  getProxyApiClient: vi.fn(() => mockApiClient),
}

vi.mock('../sync/ai-key-manager', () => ({
  getAiKeyManager: () => mockAiKeyManager,
}))

// Mock API client
const mockApiClient = {
  apiRequest: vi.fn(),
}

vi.mock('../sync/api-client', () => ({
  getSyncApiClient: () => mockApiClient,
}))

// Mock storage
vi.mock('../storage', () => ({
  getWorkflowDetail: vi.fn(() => ({
    tasks: [],
    platforms: [],
    analyses: [],
    questions: [],
  })),
}))

// Mock prompts
vi.mock('./prompts', () => ({
  buildSystemPrompt: vi.fn((context) => 'System prompt with context'),
  parseReferences: vi.fn((content, context) => ({
    cleanContent: content,
    references: [],
  })),
}))

// Mock crypto for randomUUID
vi.mock('crypto', () => ({
  randomUUID: () => `msg-${Date.now()}`,
}))

import { getChatService } from './service'
import * as storage from '../storage'
import * as prompts from './prompts'

describe('Chat Service', () => {
  let chatService: ReturnType<typeof getChatService>

  beforeEach(() => {
    // Reset all mocks
    vi.clearAllMocks()

    // Reset proxy mode to false
    mockAiKeyManager.useProxy = false

    // Get fresh instance
    chatService = getChatService()

    // Setup default successful API responses
    mockApiClient.apiRequest.mockImplementation(async (method: string, path: string) => {
      if (path === '/mcp/v1/tools/nimbus_search_tasks') {
        return {
          success: true,
          statusCode: 200,
          data: {
            tasks: [
              {
                id: 'task-1',
                name: 'Login to app',
                description: 'User authentication flow',
                confidence: 0.9,
                occurrence_count: 5,
                last_performed: '2024-01-01T00:00:00Z',
                platforms: ['Chrome', 'Slack'],
              },
            ],
            total_matches: 1,
          },
        }
      }

      if (path === '/mcp/v1/tools/nimbus_search_platforms') {
        return {
          success: true,
          statusCode: 200,
          data: {
            platforms: [
              {
                id: 'plat-1',
                name: 'Chrome',
                type: 'app',
                knowledge: 'Web browser for browsing',
                workflow_count: 10,
                last_seen: '2024-01-01T00:00:00Z',
                related_tasks: [],
              },
            ],
            total_matches: 1,
          },
        }
      }

      if (path === '/mcp/v1/tools/nimbus_search_workflows') {
        return {
          success: true,
          statusCode: 200,
          data: {
            workflows: [
              {
                id: 'wf-1',
                name: 'Login session',
                status: 'completed',
                started_at: '2024-01-01T00:00:00Z',
                ended_at: '2024-01-01T01:00:00Z',
                summary: 'Logged in to app',
                capture_count: 20,
                analysis_count: 5,
              },
            ],
            total_matches: 1,
          },
        }
      }

      return { success: true, statusCode: 200, data: {} }
    })

    // Setup default AI response
    mockAIClientAnalyze.mockResolvedValue({
      content: 'Here is your answer.',
      usage: {
        inputTokens: 100,
        outputTokens: 50,
        totalTokens: 150,
      },
      latencyMs: 500,
    })
  })

  // =========================================================================
  // Basic Message Processing
  // =========================================================================

  describe('processMessage', () => {
    it('processes a basic message successfully', async () => {
      const history: ChatMessage[] = []
      const userMessage = 'How do I login?'

      const response = await chatService.processMessage(userMessage, history)

      expect(response.success).toBe(true)
      expect(response.message).toBeDefined()
      expect(response.message!.role).toBe('assistant')
      expect(response.message!.content).toBe('Here is your answer.')
      expect(response.error).toBeUndefined()
    })

    it('calls AI client with correct parameters', async () => {
      const history: ChatMessage[] = []
      const userMessage = 'What tasks did I do?'

      await chatService.processMessage(userMessage, history)

      expect(mockAIClientAnalyze).toHaveBeenCalledWith({
        systemPrompt: expect.any(String),
        messages: [{ role: 'user', content: userMessage }],
        responseFormat: 'text',
        model: 'grok-4-1-fast',
      })
    })

    it('includes chat history in AI messages', async () => {
      const history: ChatMessage[] = [
        {
          id: 'msg-1',
          role: 'user',
          content: 'First message',
          timestamp: Date.now() - 1000,
        },
        {
          id: 'msg-2',
          role: 'assistant',
          content: 'First response',
          timestamp: Date.now() - 500,
        },
      ]
      const userMessage = 'Follow-up question'

      await chatService.processMessage(userMessage, history)

      expect(mockAIClientAnalyze).toHaveBeenCalledWith({
        systemPrompt: expect.any(String),
        messages: [
          { role: 'user', content: 'First message' },
          { role: 'assistant', content: 'First response' },
          { role: 'user', content: 'Follow-up question' },
        ],
        responseFormat: 'text',
        model: 'grok-4-1-fast',
      })
    })

    it('limits chat history to last 20 messages', async () => {
      const history: ChatMessage[] = []
      for (let i = 0; i < 30; i++) {
        history.push({
          id: `msg-${i}`,
          role: i % 2 === 0 ? 'user' : 'assistant',
          content: `Message ${i}`,
          timestamp: Date.now() - (30 - i) * 1000,
        })
      }

      const userMessage = 'Latest message'

      await chatService.processMessage(userMessage, history)

      const analyzeCall = mockAIClientAnalyze.mock.calls[0][0]
      // Should be last 20 history messages + current message = 21 total
      expect(analyzeCall.messages).toHaveLength(21)
      expect(analyzeCall.messages[0].content).toBe('Message 10')
      expect(analyzeCall.messages[20].content).toBe('Latest message')
    })
  })

  // =========================================================================
  // Context Retrieval
  // =========================================================================

  describe('Context Retrieval', () => {
    it('retrieves tasks from backend', async () => {
      await chatService.processMessage('What tasks?', [])

      expect(mockApiClient.apiRequest).toHaveBeenCalledWith(
        'POST',
        '/mcp/v1/tools/nimbus_search_tasks',
        { query: 'What tasks?', limit: 5 }
      )
    })

    it('retrieves platforms from backend', async () => {
      await chatService.processMessage('What platforms?', [])

      expect(mockApiClient.apiRequest).toHaveBeenCalledWith(
        'POST',
        '/mcp/v1/tools/nimbus_search_platforms',
        { query: 'What platforms?', limit: 3 }
      )
    })

    it('does not retrieve workflows by default', async () => {
      await chatService.processMessage('What tools exist?', [])

      const workflowCalls = mockApiClient.apiRequest.mock.calls.filter(
        (call) => call[1] === '/mcp/v1/tools/nimbus_search_workflows'
      )
      expect(workflowCalls).toHaveLength(0)
    })

    it('retrieves workflows when workflow intent detected', async () => {
      await chatService.processMessage('Show me my workflows', [])

      expect(mockApiClient.apiRequest).toHaveBeenCalledWith(
        'POST',
        '/mcp/v1/tools/nimbus_search_workflows',
        { query: 'Show me my workflows', limit: 6 }
      )
    })

    it('retrieves workflows when selectedWorkflowId provided', async () => {
      await chatService.processMessage('Tell me more', [], 'wf-123')

      expect(mockApiClient.apiRequest).toHaveBeenCalledWith(
        'POST',
        '/mcp/v1/tools/nimbus_search_workflows',
        expect.objectContaining({ limit: 6 })
      )
    })

    it('handles API request failures gracefully', async () => {
      mockApiClient.apiRequest.mockImplementation(async (method: string, path: string) => {
        if (path === '/mcp/v1/tools/nimbus_search_tasks') {
          return {
            success: false,
            statusCode: 500,
            error: 'Internal server error',
          }
        }
        return { success: true, statusCode: 200, data: { platforms: [], total_matches: 0 } }
      })

      const response = await chatService.processMessage('Test', [])

      // Should still succeed even if one API call fails
      expect(response.success).toBe(true)
    })

    it('handles API request timeouts', async () => {
      mockApiClient.apiRequest.mockImplementation(
        () => new Promise((resolve) => setTimeout(() => resolve({ success: true, data: {} }), 20000))
      )

      const response = await chatService.processMessage('Test', [])

      // Should complete despite timeout (falls back to empty data)
      expect(response.success).toBe(true)
    }, 15000) // 15s timeout for this test
  })

  // =========================================================================
  // Workflow Intent Detection
  // =========================================================================

  describe('Workflow Intent Detection', () => {
    it('detects explicit workflow references', async () => {
      const response = await chatService.processMessage('Show me [[workflow:wf-123]]', [])

      expect(response.workflowOptions).toBeDefined()
    })

    it('detects "my workflow" phrases', async () => {
      const response = await chatService.processMessage('What is my workflow?', [])

      expect(mockApiClient.apiRequest).toHaveBeenCalledWith(
        'POST',
        '/mcp/v1/tools/nimbus_search_workflows',
        expect.any(Object)
      )
    })

    it('detects "my session" phrases', async () => {
      const response = await chatService.processMessage('Show me my sessions', [])

      expect(mockApiClient.apiRequest).toHaveBeenCalledWith(
        'POST',
        '/mcp/v1/tools/nimbus_search_workflows',
        expect.any(Object)
      )
    })

    it('avoids false positives for generic "workflow" mentions', async () => {
      await chatService.processMessage('What is the best workflow for coding?', [])

      const workflowCalls = mockApiClient.apiRequest.mock.calls.filter(
        (call) => call[1] === '/mcp/v1/tools/nimbus_search_workflows'
      )
      expect(workflowCalls).toHaveLength(0)
    })
  })

  // =========================================================================
  // Reference Parsing
  // =========================================================================

  describe('Reference Parsing', () => {
    it('parses references from AI response', async () => {
      vi.mocked(prompts.parseReferences).mockReturnValueOnce({
        cleanContent: 'Check out [[task:task-1]]',
        references: [
          {
            type: 'task',
            id: 'task-1',
            name: 'Login to app',
            description: 'User authentication flow',
          },
        ],
      })

      const response = await chatService.processMessage('What tasks?', [])

      expect(response.message!.references).toHaveLength(1)
      expect(response.message!.references![0].type).toBe('task')
      expect(response.message!.references![0].id).toBe('task-1')
    })

    it('includes no references when none found', async () => {
      vi.mocked(prompts.parseReferences).mockReturnValueOnce({
        cleanContent: 'Plain text response',
        references: [],
      })

      const response = await chatService.processMessage('Hello', [])

      expect(response.message!.references).toBeUndefined()
    })
  })

  // =========================================================================
  // Workflow Context
  // =========================================================================

  describe('Workflow Context', () => {
    it('uses cloud workflows directly without local fetch', async () => {
      const response = await chatService.processMessage('my workflow', [])

      expect(response.workflowDigest?.workflows).toBeDefined()
      // Cloud workflows should be used directly
      const workflow = response.workflowDigest?.workflows.find((w) => w.id === 'wf-1')
      expect(workflow).toBeDefined()
      expect(workflow!.source).toBe('cloud')
    })

    it('loads workflow detail when selectedWorkflowId provided', async () => {
      vi.mocked(storage).getWorkflowDetail.mockReturnValueOnce({
        tasks: [{ id: 'task-1', name: 'Task 1', description: 'Desc', confidence: 0.9 }],
        platforms: [{ id: 'plat-1', name: 'Chrome', type: 'app', knowledge: 'Browser' }],
        analyses: [{ id: 'analysis-1', understanding: 'Test', confidence: 0.8, created_at: 1000 }],
        questions: [{ id: 'q-1', question_text: 'What?', status: 'pending' }],
      })

      const response = await chatService.processMessage('Tell me more', [], 'wf-detail')

      expect(vi.mocked(storage).getWorkflowDetail).toHaveBeenCalledWith('wf-detail')
    })
  })

  // =========================================================================
  // Error Handling
  // =========================================================================

  describe('Error Handling', () => {
    it('returns error response on AI failure', async () => {
      mockAIClientAnalyze.mockRejectedValueOnce(new Error('AI service down'))

      const response = await chatService.processMessage('Test', [])

      expect(response.success).toBe(false)
      expect(response.error).toBe('AI service down')
    })

    it('refreshes API key on auth error and retries', async () => {
      const { AIAuthError } = await import('../ai/ai-client')

      mockAIClientAnalyze
        .mockRejectedValueOnce(new AIAuthError('Invalid API key'))
        .mockResolvedValueOnce({
          content: 'Success after refresh',
          usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 },
          latencyMs: 500,
        })

      const response = await chatService.processMessage('Test', [])

      expect(mockAiKeyManager.refreshKey).toHaveBeenCalled()
      expect(response.success).toBe(true)
      expect(response.message!.content).toBe('Success after refresh')
    })

    it('returns auth error if refresh fails', async () => {
      const { AIAuthError } = await import('../ai/ai-client')

      mockAIClientAnalyze.mockRejectedValue(new AIAuthError('Invalid API key'))
      mockAiKeyManager.refreshKey.mockRejectedValueOnce(new Error('Refresh failed'))

      const response = await chatService.processMessage('Test', [])

      expect(response.success).toBe(false)
      expect(response.error).toBe('Authentication failed. Please sign in again.')
    })
  })

  // =========================================================================
  // AI Proxy Mode
  // =========================================================================

  describe('AI Proxy Mode', () => {
    beforeEach(() => {
      mockAiKeyManager.useProxy = true
    })

    it('uses proxy client when useProxy is true', async () => {
      mockAIProxyClientAnalyze.mockResolvedValueOnce({
        content: 'Proxy response',
        usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 },
        latencyMs: 500,
      })

      const response = await chatService.processMessage('Test', [])

      expect(mockAiKeyManager.getProxyApiClient).toHaveBeenCalled()
      expect(mockAIProxyClientSetApiClient).toHaveBeenCalled()
      expect(mockAIProxyClientAnalyze).toHaveBeenCalled()
      expect(response.success).toBe(true)
      expect(response.message!.content).toBe('Proxy response')
    })
  })

})
