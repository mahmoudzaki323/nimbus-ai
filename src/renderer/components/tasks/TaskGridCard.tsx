import { useState } from 'react'
import { motion } from 'framer-motion'
import { Trash2, Clock } from 'lucide-react'
import { NimbusLogo } from '@/renderer/components/brand/NimbusLogo'
import { formatDistanceStrict } from 'date-fns'
import { Badge } from '@/renderer/components/ui/badge'
import { Button } from '@/renderer/components/ui/button'
import { Input } from '@/renderer/components/ui/input'
import { cn } from '@/renderer/lib/utils'
import { extractLeadingEmoji } from '@/renderer/lib/emoji'
import type { WorkflowSummary } from '@/shared/types'

interface TaskGridCardProps {
  session: WorkflowSummary
  isActive: boolean
  onOpen: () => void
  onDelete: () => void
  onRename: (newName: string) => Promise<void>
}

export function TaskGridCard({
  session,
  isActive,
  onOpen,
  onDelete,
  onRename,
}: TaskGridCardProps) {
  const [isEditing, setIsEditing] = useState(false)
  const [editValue, setEditValue] = useState('')

  const durationLabel = session.endedAt
    ? `${formatDistanceStrict(new Date(session.startedAt), new Date(session.endedAt))}`
    : 'In progress'

  const displayName = session.name || `Workflow ${new Date(session.startedAt).toLocaleTimeString()}`
  const { emoji, text } = extractLeadingEmoji(displayName)
  const taskName = text || 'Untitled Workflow'

  const handleSaveRename = async () => {
    setIsEditing(false)
    const trimmed = editValue.trim()
    if (trimmed && trimmed !== session.name) {
      await onRename(trimmed)
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn(
        'group flex items-center gap-3 px-3 py-2.5 rounded-lg border cursor-pointer transition-all duration-150',
        'bg-card/50 hover:bg-accent/10 hover:border-accent/40',
        isActive && 'border-primary/30 bg-primary/5'
      )}
      onClick={isEditing ? undefined : onOpen}
    >
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-muted/50">
        {emoji ? (
          <span className="text-base">{emoji}</span>
        ) : (
          <NimbusLogo size={16} className="text-muted-foreground" />
        )}
      </div>

      <div className="flex-1 min-w-0">
        {isEditing ? (
          <Input
            value={editValue}
            onChange={(e) => setEditValue(e.target.value)}
            onBlur={() => void handleSaveRename()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleSaveRename()
              if (e.key === 'Escape') setIsEditing(false)
            }}
            onClick={(e) => e.stopPropagation()}
            className="h-6 text-sm px-1"
            autoFocus
            maxLength={120}
          />
        ) : (
          <h3
            className="text-sm font-medium truncate"
            onDoubleClick={(e) => {
              e.stopPropagation()
              setEditValue(session.name || '')
              setIsEditing(true)
            }}
          >
            {taskName}
          </h3>
        )}
      </div>

      {isActive && (
        <Badge variant="default" className="shrink-0 bg-status-recording hover:bg-status-recording text-[10px] h-5">
          Active
        </Badge>
      )}

      <div className="hidden sm:flex items-center gap-3 shrink-0 text-xs text-muted-foreground">
        <span className="flex items-center gap-1">
          <Clock className="h-3 w-3" />
          {durationLabel}
        </span>
      </div>

      {!isActive && (
        <Button
          variant="ghost"
          size="icon"
          onClick={(event) => {
            event.stopPropagation()
            onDelete()
          }}
          className="h-7 w-7 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity text-destructive hover:text-destructive"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      )}
    </motion.div>
  )
}
