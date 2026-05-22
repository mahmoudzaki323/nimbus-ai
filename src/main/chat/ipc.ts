/**
 * Chat IPC Handlers
 *
 * Registers IPC channels for the chat feature:
 * - chat:send — Process a user message and return AI response
 * - chat:clear — Reset chat state (if any server-side state)
 * - chat:getStore — Get chat data from electron-store
 * - chat:setStore — Save chat data to electron-store
 */

import { randomUUID } from 'crypto'
import { ipcMain } from 'electron'
import { getChatService } from './service'
import { getAiKeyManager } from '../sync/ai-key-manager'
import { AIAuthError } from '../ai/ai-client'
import type { ChatSendRequest, ChatMessage, ChatResponse, ChatStreamResult } from './types'
import { trackEvent } from '../lib/analytics'

// Chat store instance (lazy loaded to handle ESM-only electron-store)
let chatStore: any = null

async function getChatStore(): Promise<any> {
  if (!chatStore) {
    const Store = (await import('electron-store')).default
    chatStore = new Store({
      name: 'nimbus-chat',
      clearInvalidConfig: true // Clear if corrupted
    })
  }
  return chatStore
}

export function registerChatIpcHandlers(): void {
  ipcMain.handle('chat:send', async (_event, args: ChatSendRequest) => {
    void trackEvent('chat_message_sent', {
      has_workflow_context: !!args.selectedWorkflowId
    })
    const chatService = getChatService()
    return chatService.processMessage(args.message, args.history, args.selectedWorkflowId)
  })

  ipcMain.handle('chat:clear', async () => {
    // No server-side state to clear currently.
    // The chat history lives in the renderer's Zustand store.
    return { success: true }
  })

  // Streaming chat handler: returns a streamId immediately, then pushes
  // token chunks and the final response via webContents.send events.
  ipcMain.handle('chat:send-stream', async (event, args: ChatSendRequest) => {
    void trackEvent('chat_message_sent', { has_workflow_context: !!args.selectedWorkflowId, streaming: true })

    const streamId = randomUUID()
    const sender = event.sender

    // Fire-and-forget: stream runs in the background
    ;(async () => {
      try {
        const chatService = getChatService()
        const generator = chatService.processMessageStream(
          args.message, args.history, args.selectedWorkflowId
        )

        let streamResult: ChatStreamResult | undefined

        while (true) {
          const iterResult = await generator.next()
          if (iterResult.done) {
            streamResult = iterResult.value
            break
          }
          if (!sender.isDestroyed()) {
            sender.send('chat:stream-chunk', { streamId, chunk: iterResult.value })
          }
        }

        // Build the final ChatResponse (same shape as non-streaming)
        const assistantMessage: ChatMessage = {
          id: randomUUID(),
          role: 'assistant',
          content: streamResult!.cleanContent,
          timestamp: Date.now(),
          references: streamResult!.references.length > 0 ? streamResult!.references : undefined,
        }

        const response: ChatResponse = {
          success: true,
          message: assistantMessage,
          workflowOptions: streamResult!.contextResult.workflowOptions,
          selectedWorkflowId: streamResult!.contextResult.selectedWorkflowId,
          workflowSelectionSuggested: streamResult!.contextResult.workflowSelectionSuggested,
          workflowDigest: {
            total: streamResult!.contextResult.context.workflows.length,
            workflows: streamResult!.contextResult.context.workflows,
          },
          selectedWorkflowDetail: streamResult!.contextResult.context.selectedWorkflow,
        }

        if (!sender.isDestroyed()) {
          sender.send('chat:stream-done', { streamId, response })
        }
      } catch (error) {
        console.error('[Chat] Stream error:', error)

        // Auth error → refresh key and fall back to non-streaming
        if (error instanceof AIAuthError) {
          try {
            const chatService = getChatService()
            chatService.resetClient()
            const aiKeyManager = getAiKeyManager()
            await aiKeyManager.refreshKey()
            const fallbackResponse = await chatService.processMessage(
              args.message, args.history, args.selectedWorkflowId
            )
            if (!sender.isDestroyed()) {
              sender.send('chat:stream-done', { streamId, response: fallbackResponse })
            }
            return
          } catch { /* fall through to error */ }
        }

        if (!sender.isDestroyed()) {
          sender.send('chat:stream-error', {
            streamId,
            error: error instanceof Error ? error.message : 'An unexpected error occurred',
          })
        }
      }
    })()

    return { streamId }
  })

  // Chat persistence via electron-store (bypasses localStorage 5MB limit)
  ipcMain.handle('chat:getStore', async (_event, key: string) => {
    try {
      const store = await getChatStore()
      return store.get(key)
    } catch (error) {
      console.error('[ChatIPC] Failed to get store:', error)
      return null
    }
  })

  ipcMain.handle('chat:setStore', async (_event, key: string, value: unknown) => {
    try {
      const store = await getChatStore()
      store.set(key, value)
      return { success: true }
    } catch (error) {
      console.error('[ChatIPC] Failed to set store:', error)
      return { success: false, error: String(error) }
    }
  })
}
