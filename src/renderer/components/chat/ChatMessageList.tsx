import { useRef, useEffect } from 'react'
import { ChatMessage } from './ChatMessage'
import { ChatLoading } from './ChatLoading'
import { useChatStore } from '@/renderer/stores/chat-store'
import type { ChatMessage as ChatMessageType } from '@/renderer/stores/chat-store'

interface ChatMessageListProps {
  messages: ChatMessageType[]
  isLoading: boolean
}

export function ChatMessageList({ messages, isLoading }: ChatMessageListProps) {
  const bottomRef = useRef<HTMLDivElement>(null)
  const streamingContent = useChatStore((s) => s.streamingContent)
  const streamingMessageId = useChatStore((s) => s.streamingMessageId)

  // Auto-scroll to bottom on new messages, loading state change, or streaming content
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length, isLoading, streamingContent])

  const streamingMessage: ChatMessageType | null =
    streamingMessageId && streamingContent.length > 0
      ? {
          id: streamingMessageId,
          role: 'assistant' as const,
          content: streamingContent,
          timestamp: Date.now(),
        }
      : null

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="py-4">
        {messages.map((message) => (
          <ChatMessage key={message.id} message={message} />
        ))}
        {streamingMessage && (
          <ChatMessage key={streamingMessage.id} message={streamingMessage} />
        )}
        {isLoading && !streamingContent && <ChatLoading />}
        <div ref={bottomRef} />
      </div>
    </div>
  )
}
