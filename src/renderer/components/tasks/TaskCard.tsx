/**
 * TaskCard Component
 * Individual task card displaying task information
 */

import { ChevronRight, Check } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { motion } from 'framer-motion'
import { Card, CardContent } from '@/renderer/components/ui/card'
import { Badge } from '@/renderer/components/ui/badge'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from '@/renderer/components/ui/context-menu'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/renderer/components/ui/tooltip'
import { ConfidenceBadge } from '@/renderer/components/shared/ConfidenceBadge'
import type { Task } from '@/shared/types'
import { cn } from '@/renderer/lib/utils'
import { hoverLift, transitions } from '@/renderer/lib/animations'

const MAX_VISIBLE_PLATFORMS = 2

function formatRelativeTime(timestamp: number): string {
  return formatDistanceToNow(timestamp, { addSuffix: true })
}

interface TaskCardProps {
  task: Task
  onExpand: () => void
  onDelete: () => void
  isSelected?: boolean
}

export function TaskCard({
  task,
  onExpand,
  onDelete,
  isSelected = false,
}: TaskCardProps) {
  const cardContent = (
    <Card
      className={cn(
        'cursor-pointer transition-all hover:bg-accent/50 group',
        isSelected && 'ring-2 ring-primary bg-accent/30'
      )}
      onClick={onExpand}
    >
      <CardContent className="flex items-center gap-4 p-4 overflow-hidden">
        {/* Task info */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="font-medium truncate">{task.name}</h3>
            {task.user_verified && (
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger>
                    <Badge variant="secondary" className="gap-1">
                      <Check className="h-3 w-3" />
                      Verified
                    </Badge>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>You&apos;ve confirmed this task is correct</p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}
            {!task.user_verified && task.confidence < 0.8 && (
              <ConfidenceBadge confidence={task.confidence} />
            )}
          </div>
          <p className="text-sm text-muted-foreground mt-0.5 truncate">
            {task.occurrence_count} occurrence{task.occurrence_count !== 1 ? 's' : ''} &bull;{' '}
            Last: {formatRelativeTime(task.last_seen_at)}
          </p>
        </div>

        {/* Platforms */}
        {task.platforms.length > 0 && (
          <div className="flex gap-1 flex-nowrap overflow-hidden shrink min-w-0 max-w-[40%]">
            {task.platforms.slice(0, MAX_VISIBLE_PLATFORMS).map((platform) => (
              <Badge key={platform} variant="outline" className="text-xs">
                {platform}
              </Badge>
            ))}
            {task.platforms.length > MAX_VISIBLE_PLATFORMS && (
              <span className="text-xs text-muted-foreground self-center">...</span>
            )}
          </div>
        )}

        {/* Actions */}
        <div className="flex items-center shrink-0">
          <ChevronRight className="h-4 w-4 text-muted-foreground" />
        </div>
      </CardContent>
    </Card>
  )

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <motion.div
          {...hoverLift}
          transition={transitions.snappy}
        >
          {cardContent}
        </motion.div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-48">
        <ContextMenuItem onClick={onExpand}>
          View details
          <ContextMenuShortcut>Enter</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem onClick={onDelete} className="text-destructive focus:text-destructive">
          Delete
          <ContextMenuShortcut>Del</ContextMenuShortcut>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}
