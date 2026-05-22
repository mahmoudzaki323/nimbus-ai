import { useNavigate } from 'react-router-dom'
import { ListChecks, Globe, FolderKanban } from 'lucide-react'
import { cn } from '@/renderer/lib/utils'
import type { ChatReference } from '@/renderer/stores/chat-store'
import { useChatStore } from '@/renderer/stores/chat-store'

interface ChatReferenceCardProps {
  reference: ChatReference
}

export function ChatReferenceCard({ reference }: ChatReferenceCardProps) {
  const navigate = useNavigate()
  const { setSelectedWorkflowId, sendMessage } = useChatStore()

  const handleClick = () => {
    if (reference.type === 'workflow') {
      navigate(`/tasks?workflowId=${reference.id}`)
    } else if (reference.type === 'task') {
      setSelectedWorkflowId(null)
      void sendMessage(`Tell me about my task "${reference.name}"`)
    } else {
      setSelectedWorkflowId(null)
      void sendMessage(`Tell me about the platform "${reference.name}"`)
    }
  }

  const Icon = reference.type === 'task' ? ListChecks : reference.type === 'workflow' ? FolderKanban : Globe

  return (
    <button
      onClick={handleClick}
      className={cn(
        'group inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5',
        'bg-muted/40 hover:bg-muted text-sm transition-colors cursor-pointer',
        'max-w-[260px]'
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0 text-primary" />
      <span className="truncate font-medium">{reference.name}</span>
    </button>
  )
}
