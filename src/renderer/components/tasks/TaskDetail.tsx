/**
 * TaskDetail Component
 * Read-only view showing full task details: description, platforms,
 * and recent executions with steps and screenshots.
 */

import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { formatDistanceToNow, format } from 'date-fns'
import { motion, AnimatePresence } from 'framer-motion'
import {
  ArrowLeft,
  MoreHorizontal,
  Clock,
  Hash,
  Calendar,
  Globe,
  CheckCircle,
  ChevronDown,
  Trash2,
  ExternalLink,
  AlertCircle,
  PlayCircle,
  RefreshCw,
  FileText,
  MessageSquare,
  Plus,
  X,
  HelpCircle,
} from 'lucide-react'
import { Input } from '@/renderer/components/ui/input'
import { Button } from '@/renderer/components/ui/button'
import { Badge } from '@/renderer/components/ui/badge'
import { Card, CardContent } from '@/renderer/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/renderer/components/ui/dropdown-menu'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/renderer/components/ui/dialog'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/renderer/components/ui/collapsible'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/renderer/components/ui/tooltip'
import { ConfidenceBadge } from '@/renderer/components/shared/ConfidenceBadge'
import type { Task } from '@/shared/types'
import type { TaskDetailData } from '@/preload/index.d'
import { cn } from '@/renderer/lib/utils'
import { useTaskStore } from '@/renderer/stores/task-store'
import { transitions, staggerContainer, staggerItem } from '@/renderer/lib/animations'

interface TaskDetailProps {
  task: Task
  onBack: () => void
}

export function TaskDetail({ task, onBack }: TaskDetailProps) {
  const {
    fetchTaskDetail,
    taskDetail,
    isDetailLoading,
    detailError,
    deleteTask,
    expandTask,
    deleteAgentNote,
    addAgentNote,
  } = useTaskStore()

  const [, setSearchParams] = useSearchParams()
  const [isDeleting, setIsDeleting] = useState(false)

  useEffect(() => {
    fetchTaskDetail(task.id)
  }, [task.id, fetchTaskDetail])

  const handleDelete = async () => {
    await deleteTask(task.id)
    setIsDeleting(false)
    onBack()
  }

  const handleWorkflowClick = (workflowId: string) => {
    expandTask(null)
    setSearchParams({ workflowId })
  }

  if (isDetailLoading) {
    return <DetailSkeleton onBack={onBack} taskName={task.name} />
  }

  if (detailError) {
    return (
      <div className="space-y-6">
        <DetailHeader task={task} onBack={onBack} onDelete={() => {}} />
        <div className="text-center py-16">
          <AlertCircle className="h-12 w-12 mx-auto text-muted-foreground/50 mb-4" />
          <p className="text-muted-foreground mb-4">Failed to load task details</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchTaskDetail(task.id)}
            className="gap-2"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </Button>
        </div>
      </div>
    )
  }

  const detail = taskDetail
  const executions = detail?.executions ?? []
  const platforms = detail?.task.platforms ?? []

  return (
    <motion.div
      variants={staggerContainer(0.08)}
      initial="initial"
      animate="animate"
      className="space-y-6"
    >
      {/* Header */}
      <motion.div variants={staggerItem}>
        <DetailHeader
          task={task}
          detail={detail}
          onBack={onBack}
          onDelete={() => setIsDeleting(true)}
        />
      </motion.div>

      {/* Description */}
      {(detail?.task.description || task.description) && (
        <motion.div variants={staggerItem}>
          <Card>
            <CardContent className="pt-6">
              <div className="flex items-start gap-3">
                <FileText className="h-5 w-5 text-muted-foreground mt-0.5 shrink-0" />
                <p className="text-sm text-muted-foreground leading-relaxed">
                  {detail?.task.description || task.description}
                </p>
              </div>
            </CardContent>
          </Card>
        </motion.div>
      )}

      {/* Meta row */}
      <motion.div variants={staggerItem}>
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <span className="flex items-center gap-2 text-muted-foreground">
            <Hash className="h-4 w-4" />
            {task.occurrence_count} occurrence{task.occurrence_count !== 1 ? 's' : ''}
          </span>
          <span className="flex items-center gap-2 text-muted-foreground">
            <Clock className="h-4 w-4" />
            Last {formatDistanceToNow(task.last_seen_at, { addSuffix: true })}
          </span>
          <span className="flex items-center gap-2 text-muted-foreground">
            <Calendar className="h-4 w-4" />
            First seen {format(task.first_seen_at, 'MMM d, yyyy')}
          </span>
        </div>
        {/* Platform badges */}
        {platforms.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-3">
            {platforms.map((platform) => (
              <Badge key={platform.id} variant="outline" className="text-xs gap-1.5 py-1">
                <Globe className="h-3 w-3 text-muted-foreground" />
                {platform.name}
              </Badge>
            ))}
          </div>
        )}
      </motion.div>

      {/* Agent Notes */}
      <motion.div variants={staggerItem}>
        <AgentNotesSection
          notes={detail?.agent_notes ?? []}
          taskId={task.id}
          onDelete={deleteAgentNote}
          onAdd={addAgentNote}
        />
      </motion.div>

      {/* Executions */}
      {executions.length > 0 && (
        <motion.div variants={staggerItem}>
          <ExecutionsSection
            executions={executions}
            onWorkflowClick={handleWorkflowClick}
          />
        </motion.div>
      )}

      {/* No executions */}
      {!isDetailLoading && executions.length === 0 && (
        <motion.div variants={staggerItem}>
          <Card>
            <CardContent className="py-8 text-center">
              <PlayCircle className="h-10 w-10 mx-auto text-muted-foreground/30 mb-3" />
              <p className="text-sm text-muted-foreground">
                No executions recorded yet for this task.
              </p>
            </CardContent>
          </Card>
        </motion.div>
      )}

      {/* Delete confirmation dialog */}
      <Dialog open={isDeleting} onOpenChange={setIsDeleting}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete task</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete &quot;{task.name}&quot;? This action cannot be
              undone and will remove all associated executions and steps.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDeleting(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleDelete}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </motion.div>
  )
}

// =============================================================================
// Agent Notes Section
// =============================================================================

interface AgentNotesSectionProps {
  notes: Array<{ id: string; content: string; source: string | null; created_at: string }>
  taskId: string
  onDelete: (taskId: string, noteId: string) => Promise<void>
  onAdd: (taskId: string, content: string) => Promise<void>
}

const NOTES_MAX_VISIBLE = 3

function AgentNotesSection({ notes, taskId, onDelete, onAdd }: AgentNotesSectionProps) {
  const [newNote, setNewNote] = useState('')
  const [isAdding, setIsAdding] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)
  const visibleNotes = showAll ? notes : notes.slice(0, NOTES_MAX_VISIBLE)
  const hiddenCount = Math.max(0, notes.length - NOTES_MAX_VISIBLE)

  const handleAdd = async () => {
    const trimmed = newNote.trim()
    if (!trimmed) return
    setIsAdding(true)
    try {
      await onAdd(taskId, trimmed)
      setNewNote('')
    } finally {
      setIsAdding(false)
    }
  }

  const handleDelete = async (noteId: string) => {
    if (expandedId === noteId) setExpandedId(null)
    await onDelete(taskId, noteId)
    setDeletingId(null)
  }

  return (
    <div className="space-y-3">
      <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-2">
        <MessageSquare className="h-4 w-4" />
        Agent Notes
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <HelpCircle className="h-3.5 w-3.5 cursor-help text-muted-foreground/60 hover:text-muted-foreground" />
            </TooltipTrigger>
            <TooltipContent side="top" className="max-w-[260px] text-center font-normal normal-case tracking-normal">
              Tips and gotchas left by AI agents (or you) to help future agents avoid repeating mistakes.
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </h2>

      {notes.length > 0 && (
        <div className="space-y-1.5">
          <AnimatePresence mode="popLayout">
            {visibleNotes.map((note) => (
              <motion.div
                key={note.id}
                layout
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={transitions.snappy}
              >
                <div
                  className="group rounded-md border border-border/50 px-3 py-1.5 cursor-pointer hover:border-border transition-colors"
                  onClick={() => setExpandedId(expandedId === note.id ? null : note.id)}
                >
                  <div className="flex items-center gap-2">
                    <p className={cn('text-sm flex-1 min-w-0', expandedId === note.id ? 'whitespace-pre-wrap' : 'line-clamp-1')}>{note.content}</p>
                    <div className="flex items-center gap-2 shrink-0">
                      {note.source && (
                        <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                          {note.source}
                        </Badge>
                      )}
                      <span className="text-[11px] text-muted-foreground whitespace-nowrap">
                        {formatDistanceToNow(new Date(note.created_at), { addSuffix: true })}
                      </span>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-5 w-5 shrink-0 text-muted-foreground hover:text-destructive opacity-0 group-hover:opacity-100 transition-opacity"
                        onClick={(e) => { e.stopPropagation(); setDeletingId(note.id) }}
                      >
                        <X className="h-3 w-3" />
                      </Button>
                    </div>
                  </div>
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
          {hiddenCount > 0 && (
            <button
              onClick={() => setShowAll(!showAll)}
              className="text-xs text-muted-foreground hover:text-foreground transition-colors px-1"
            >
              {showAll ? 'Show less' : `+ ${hiddenCount} more note${hiddenCount === 1 ? '' : 's'}`}
            </button>
          )}
        </div>
      )}

      {/* Add note input */}
      <div className="flex items-center gap-2">
        <Input
          placeholder="Add a note..."
          value={newNote}
          onChange={(e) => setNewNote(e.target.value.slice(0, 1000))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              handleAdd()
            }
          }}
          disabled={isAdding}
          className="flex-1 h-8"
        />
        <Button
          size="sm"
          onClick={handleAdd}
          disabled={isAdding || !newNote.trim()}
          className="gap-1.5 shrink-0 h-8"
        >
          <Plus className="h-3.5 w-3.5" />
          Add
        </Button>
      </div>

      {/* Delete confirmation dialog */}
      <Dialog open={!!deletingId} onOpenChange={(open) => !open && setDeletingId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete note</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete this note? This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeletingId(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => deletingId && handleDelete(deletingId)}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// =============================================================================
// Header
// =============================================================================

function DetailHeader({
  task,
  detail,
  onBack,
  onDelete,
}: {
  task: Task
  detail?: TaskDetailData | null
  onBack: () => void
  onDelete: () => void
}) {
  const confidence = detail?.task.confidence ?? task.confidence
  const userVerified = detail?.task.user_verified ?? task.user_verified

  return (
    <div className="flex items-start justify-between gap-4">
      <div className="flex items-start gap-3 flex-1 min-w-0">
        <Button
          variant="ghost"
          size="icon"
          onClick={onBack}
          className="flex-shrink-0 mt-0.5"
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl font-semibold truncate">{task.name}</h1>
            <ConfidenceBadge confidence={confidence} />
            {userVerified && (
              <Badge variant="secondary" className="gap-1">
                <CheckCircle className="h-3 w-3" />
                Verified
              </Badge>
            )}
          </div>
        </div>
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon" className="flex-shrink-0">
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            onClick={onDelete}
            className="text-destructive focus:text-destructive"
          >
            <Trash2 className="h-4 w-4 mr-2" />
            Delete task
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

// =============================================================================
// Executions Section
// =============================================================================

function ExecutionsSection({
  executions,
  onWorkflowClick,
}: {
  executions: TaskDetailData['executions']
  onWorkflowClick: (workflowId: string) => void
}) {
  return (
    <div className="space-y-3">
      <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-2">
        <PlayCircle className="h-4 w-4" />
        Executions ({executions.length})
      </h2>
      <div className="space-y-3">
        {executions.map((execution, index) => (
          <ExecutionCard
            key={execution.id}
            execution={execution}
            defaultExpanded={index === 0}
            onWorkflowClick={onWorkflowClick}
          />
        ))}
      </div>
    </div>
  )
}

// =============================================================================
// Execution Card
// =============================================================================

function ExecutionCard({
  execution,
  defaultExpanded,
  onWorkflowClick,
}: {
  execution: TaskDetailData['executions'][0]
  defaultExpanded: boolean
  onWorkflowClick: (workflowId: string) => void
}) {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded)

  return (
    <Card>
      <Collapsible open={isExpanded} onOpenChange={setIsExpanded}>
        <CollapsibleTrigger className="w-full text-left px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <Clock className="h-4 w-4 text-muted-foreground shrink-0" />
              <span className="text-sm font-medium truncate">
                {format(new Date(execution.started_at), 'MMM d, yyyy · h:mm a')}
              </span>
              <Badge variant="secondary" className="text-xs shrink-0">
                {execution.steps.length} step{execution.steps.length !== 1 ? 's' : ''}
              </Badge>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                role="link"
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation()
                  onWorkflowClick(execution.workflow_id)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.stopPropagation()
                    onWorkflowClick(execution.workflow_id)
                  }
                }}
                className="text-xs text-primary hover:underline flex items-center gap-1 transition-colors max-w-[200px] cursor-pointer"
              >
                <ExternalLink className="h-3 w-3 shrink-0" />
                <span className="truncate">Workflow</span>
              </span>
              <motion.div
                animate={{ rotate: isExpanded ? 180 : 0 }}
                transition={transitions.snappy}
              >
                <ChevronDown className="h-4 w-4 text-muted-foreground" />
              </motion.div>
            </div>
          </div>
        </CollapsibleTrigger>

        <AnimatePresence>
          {isExpanded && (
            <CollapsibleContent forceMount>
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={transitions.snappy}
              >
                <CardContent className="pt-0 space-y-4">
                  {/* Context */}
                  {execution.context &&
                    (execution.context.specificGoal || execution.context.outcome) && (
                      <div className="rounded-md bg-muted/40 p-3 space-y-1.5">
                        {execution.context.specificGoal && (
                          <div className="flex gap-2 text-sm">
                            <span className="text-muted-foreground shrink-0 w-16 font-medium">
                              Goal:
                            </span>
                            <span>{execution.context.specificGoal}</span>
                          </div>
                        )}
                        {execution.context.inputs &&
                          execution.context.inputs.length > 0 && (
                            <div className="flex gap-2 text-sm">
                              <span className="text-muted-foreground shrink-0 w-16 font-medium">
                                Inputs:
                              </span>
                              <span>{execution.context.inputs.join(', ')}</span>
                            </div>
                          )}
                        {execution.context.outcome && (
                          <div className="flex gap-2 text-sm">
                            <span className="text-muted-foreground shrink-0 w-16 font-medium">
                              Outcome:
                            </span>
                            <span>{execution.context.outcome}</span>
                          </div>
                        )}
                      </div>
                    )}

                  {/* Steps */}
                  {execution.steps.length > 0 && (
                    <div className="space-y-0">
                      {execution.steps.map((step) => (
                        <StepRow key={step.id} step={step} />
                      ))}
                    </div>
                  )}
                </CardContent>
              </motion.div>
            </CollapsibleContent>
          )}
        </AnimatePresence>
      </Collapsible>
    </Card>
  )
}

// =============================================================================
// Step Row with inline screenshot thumbnail (base64 provided by IPC handler)
// =============================================================================

function StepRow({ step }: { step: { id: string; position: number; description: string; captureId: string | null; screenshotBase64?: string | null } }) {
  const thumbnail = step.screenshotBase64
    ? `data:image/webp;base64,${step.screenshotBase64}`
    : null

  return (
    <div className="flex gap-3 py-2 px-2 rounded hover:bg-muted/30 group">
      <div className="flex-shrink-0 w-6 h-6 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-medium mt-0.5">
        {step.position}
      </div>
      {thumbnail && (
        <div className="flex-shrink-0 w-20 aspect-video rounded border overflow-hidden bg-muted">
          <img
            src={thumbnail}
            alt={`Step ${step.position}`}
            className="w-full h-full object-cover"
          />
        </div>
      )}
      <p className="text-sm leading-relaxed flex-1 min-w-0">{step.description}</p>
    </div>
  )
}

// =============================================================================
// Loading Skeleton
// =============================================================================

function DetailSkeleton({
  onBack,
  taskName,
}: {
  onBack: () => void
  taskName: string
}) {
  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3">
        <Button variant="ghost" size="icon" onClick={onBack} className="flex-shrink-0 mt-0.5">
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <h1 className="text-2xl font-semibold truncate">{taskName}</h1>
      </div>
      <div className="h-20 bg-muted/40 animate-pulse rounded-lg" />
      <div className="flex gap-4">
        <div className="h-5 w-28 bg-muted/40 animate-pulse rounded" />
        <div className="h-5 w-28 bg-muted/40 animate-pulse rounded" />
        <div className="h-5 w-28 bg-muted/40 animate-pulse rounded" />
      </div>
      <div className="space-y-3">
        <div className="h-5 w-20 bg-muted/40 animate-pulse rounded" />
        <div className="h-48 bg-muted/40 animate-pulse rounded-lg" />
      </div>
      <div className="space-y-3">
        <div className="h-5 w-24 bg-muted/40 animate-pulse rounded" />
        <div className="h-32 bg-muted/40 animate-pulse rounded-lg" />
      </div>
    </div>
  )
}
