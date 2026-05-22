import { useCallback } from 'react'
import { motion } from 'framer-motion'
import { History, Plus } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { variants } from '@/renderer/lib/animations'
import { useChatStore } from '@/renderer/stores/chat-store'
import { useChatStreamListener } from '@/renderer/hooks/useChatStreamListener'
import { ChatMessageList } from './ChatMessageList'
import { ChatInput } from './ChatInput'
import { ChatEmpty } from './ChatEmpty'
import { ChatHistoryPanel } from './ChatHistoryPanel'

export function ChatPage() {
  useChatStreamListener()

  const {
    messages,
    isLoading,
    error,
    sendMessage,
    newChat,
    dismissError,
    toggleHistory
  } = useChatStore()

  const hasMessages = messages.length > 0

  const handleSend = useCallback(
    (content: string) => {
      sendMessage(content)
    },
    [sendMessage]
  )

  return (
    <motion.div
      variants={variants.fadeIn}
      initial="initial"
      animate="animate"
      className="-mx-6 -mb-6 -mt-3 relative flex h-[calc(100%+24px+12px)] flex-col"
    >
      <div className="flex items-center justify-between border-b px-6 pb-4 pt-0">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Chat</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Ask anything about your workflows
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Button variant="ghost" size="sm" onClick={toggleHistory}>
            <History className="mr-2 h-3.5 w-3.5" />
            History
          </Button>
          {hasMessages && (
            <Button variant="ghost" size="sm" onClick={newChat}>
              <Plus className="mr-2 h-3.5 w-3.5" />
              New chat
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div className="mx-4 mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm text-destructive">
          <div className="flex items-center justify-between gap-2">
            <span>{error}. Try sending your message again.</span>
            <Button
              variant="ghost"
              size="sm"
              className="h-auto shrink-0 p-1 text-destructive hover:text-destructive"
              onClick={dismissError}
            >
              Dismiss
            </Button>
          </div>
        </div>
      )}

      {hasMessages ? (
        <ChatMessageList messages={messages} isLoading={isLoading} />
      ) : (
        <ChatEmpty onSuggestedPrompt={handleSend} />
      )}

      <ChatInput onSend={handleSend} isLoading={isLoading} />
      <ChatHistoryPanel />
    </motion.div>
  )
}
