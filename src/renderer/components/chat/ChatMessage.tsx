import { memo } from 'react'
import { motion } from 'framer-motion'
import { cn } from '@/renderer/lib/utils'
import { variants, transitions } from '@/renderer/lib/animations'
import { ChatReferenceCard } from './ChatReferenceCard'
import { NimbusLogo } from '@/renderer/components/brand/NimbusLogo'
import type { ChatMessage as ChatMessageType } from '@/renderer/stores/chat-store'

interface ChatMessageProps {
  message: ChatMessageType
}

export const ChatMessage = memo(function ChatMessage({ message }: ChatMessageProps) {
  const isUser = message.role === 'user'
  const visibleReferences = message.references ?? []
  const hasReferences = visibleReferences.length > 0

  return (
    <motion.div
      variants={variants.slideUp}
      initial="initial"
      animate="animate"
      transition={transitions.snappy}
      className={cn('flex gap-3 px-4 py-3', isUser && 'justify-end')}
    >
      {/* Assistant avatar */}
      {!isUser && (
        <div className="flex h-7 w-7 shrink-0 items-center justify-center">
          <NimbusLogo size={20} />
        </div>
      )}

      <div className={cn('max-w-[85%] space-y-2', isUser && 'items-end')}>
        {/* Message bubble */}
        <div
          className={cn(
            'rounded-2xl px-4 py-2.5 text-sm leading-relaxed',
            isUser
              ? 'bg-primary text-primary-foreground rounded-br-md'
              : 'bg-muted/50 rounded-bl-md'
          )}
        >
          <MessageContent content={message.content} />
        </div>

        {/* Reference chips below assistant messages */}
        {!isUser && hasReferences && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {visibleReferences.map((ref) => (
              <ChatReferenceCard key={`${ref.type}:${ref.id}`} reference={ref} />
            ))}
          </div>
        )}
      </div>
    </motion.div>
  )
})

/**
 * Render message content with markdown-like formatting.
 * Handles headers (###), bold (**), italic (*), inline code (`),
 * line breaks, and list items.
 */
function MessageContent({ content }: { content: string }) {
  const paragraphs = content.split('\n\n')

  return (
    <div className="space-y-2.5">
      {paragraphs.map((paragraph, i) => {
        const lines = paragraph.split('\n')

        // Check if this paragraph is entirely a list
        const isList = lines.every(
          (l) => l.startsWith('- ') || l.startsWith('• ') || /^\d+\.\s/.test(l) || l.trim() === ''
        )

        if (isList) {
          return (
            <ul key={i} className="space-y-1 pl-1">
              {lines
                .filter((l) => l.trim())
                .map((line, j) => (
                  <li key={j} className="flex gap-1.5">
                    <span className="text-muted-foreground mt-0.5 shrink-0">•</span>
                    <span>
                      <FormattedText text={line.replace(/^[-•]\s+|^\d+\.\s+/, '')} />
                    </span>
                  </li>
                ))}
            </ul>
          )
        }

        // Render each line, detecting section titles, headers, and regular text
        return (
          <div key={i}>
            {lines.map((line, j) => {
              // Standalone bold line = section title (e.g. "**Overview**" on its own)
              const sectionMatch = line.match(/^\*\*([^*]+)\*\*$/)
              if (sectionMatch) {
                return (
                  <p key={j} className="text-[13px] font-semibold tracking-wide text-foreground/90 mt-3 mb-0.5 first:mt-0 uppercase">
                    {sectionMatch[1]}
                  </p>
                )
              }

              // Regular line
              return (
                <p key={j} className={j > 0 ? 'mt-1' : ''}>
                  <FormattedText text={line} />
                </p>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}

/**
 * Handle inline formatting: **bold**, *italic*, `code`
 */
function FormattedText({ text }: { text: string }) {
  // Split on bold, italic, and inline code patterns
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/)
  return (
    <>
      {parts.map((part, i) => {
        if (part.startsWith('**') && part.endsWith('**')) {
          return (
            <span key={i} className="font-semibold">
              {part.slice(2, -2)}
            </span>
          )
        }
        if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
          return (
            <span key={i} className="italic">
              {part.slice(1, -1)}
            </span>
          )
        }
        if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
          return (
            <code key={i} className="rounded bg-muted px-1 py-0.5 text-xs font-mono">
              {part.slice(1, -1)}
            </code>
          )
        }
        return <span key={i}>{part}</span>
      })}
    </>
  )
}
