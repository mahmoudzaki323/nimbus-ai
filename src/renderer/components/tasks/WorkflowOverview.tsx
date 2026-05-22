/**
 * WorkflowOverview Component
 * Shows the "agent's eye view" of a workflow: tasks, steps, platforms,
 * AI analysis timeline, and questions. Helps users judge whether their
 * AI agent has enough information to understand/reproduce the workflow.
 */

import { useEffect, useState, useMemo } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { format } from 'date-fns'
import {
  Brain,
  ChevronDown,
  Target,
  Globe,
  MessageCircleQuestion,
  FileText,
  Lightbulb,
  CheckCircle,
  XCircle,
  Clock,
  AlertCircle,
  Loader2,
} from 'lucide-react'
import { Card, CardContent } from '@/renderer/components/ui/card'
import { Badge } from '@/renderer/components/ui/badge'
import { Progress } from '@/renderer/components/ui/progress'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/renderer/components/ui/collapsible'
import { cn } from '@/renderer/lib/utils'
import { transitions, staggerContainer, staggerItem } from '@/renderer/lib/animations'
import { MarkdownContent } from '@/renderer/components/shared/MarkdownContent'
import { ConfidenceBadge } from '@/renderer/components/shared/ConfidenceBadge'
import { useWorkflowDetailStore } from '@/renderer/stores/workflow-detail-store'
import { useCapturesStore } from '@/renderer/stores/captures-store'
import type { WorkflowSummary } from '@/shared/types'
import type {
  WorkflowDetailTask,
  WorkflowDetailPlatform,
  WorkflowDetailAnalysis,
  WorkflowDetailQuestion,
} from '@/preload/index.d'

interface WorkflowOverviewProps {
  workflowId: string
  session: WorkflowSummary
}

const WORKFLOW_INTELLIGENCE_POLL_MS = 2500
const LONG_PROCESSING_HINT_MS = 2 * 60 * 1000

export function WorkflowOverview({ workflowId, session }: WorkflowOverviewProps) {
  const { tasks, platforms, analyses, questions, workflow, isLoading, error, fetchWorkflowDetail } =
    useWorkflowDetailStore()

  useEffect(() => {
    void fetchWorkflowDetail(workflowId)
  }, [workflowId, fetchWorkflowDetail])

  useEffect(() => {
    if (!window.api?.storage?.workflowSessions?.onChanged) {
      return
    }

    return window.api.storage.workflowSessions.onChanged(() => {
      void fetchWorkflowDetail(workflowId)
    })
  }, [workflowId, fetchWorkflowDetail])

  const workflowStatus = workflow?.status ?? session.status
  const isRecording = workflowStatus === 'recording'
  const isProcessing = workflowStatus === 'processing'
  const isIntelligenceInProgress = isRecording || isProcessing
  const hasTasks = tasks.length > 0
  const hasAnalyses = analyses.length > 0
  const overviewSummary =
    session.aiSummary ??
    workflow?.ai_summary ??
    analyses.at(-1)?.understanding ??
    null
  const processingStartedAt =
    workflow?.ended_at ??
    session.endedAt ??
    workflow?.started_at ??
    session.startedAt
  const isLongRunningProcessing =
    isProcessing &&
    Number.isFinite(processingStartedAt) &&
    Date.now() - processingStartedAt >= LONG_PROCESSING_HINT_MS

  useEffect(() => {
    if (!isIntelligenceInProgress) {
      return
    }

    const intervalId = window.setInterval(() => {
      void fetchWorkflowDetail(workflowId)
    }, WORKFLOW_INTELLIGENCE_POLL_MS)

    return () => window.clearInterval(intervalId)
  }, [isIntelligenceInProgress, workflowId, fetchWorkflowDetail])

  if (isLoading) {
    return <OverviewSkeleton />
  }

  if (error) {
    return (
      <div className="text-center py-16">
        <AlertCircle className="h-12 w-12 mx-auto text-muted-foreground/50 mb-4" />
        <p className="text-muted-foreground">Failed to load workflow details</p>
      </div>
    )
  }

  return (
    <motion.div
      variants={staggerContainer(0.08)}
      initial="initial"
      animate="animate"
      className="space-y-6"
    >
      {/* Summary section */}
      {overviewSummary && (
        <motion.div variants={staggerItem}>
          <Card>
            <CardContent className="pt-6">
              <div className="flex items-start gap-3">
                <FileText className="h-5 w-5 text-muted-foreground mt-0.5 shrink-0" />
                <p className="text-sm text-muted-foreground leading-relaxed">
                  {overviewSummary}
                </p>
              </div>
            </CardContent>
          </Card>
        </motion.div>
      )}

      {/* Stats row */}
      <motion.div variants={staggerItem}>
        <div className="flex flex-wrap gap-4 text-sm text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <Target className="h-4 w-4" />
            {tasks.length} task{tasks.length !== 1 ? 's' : ''} identified
          </span>
          <span className="flex items-center gap-1.5">
            <Globe className="h-4 w-4" />
            {platforms.length} platform{platforms.length !== 1 ? 's' : ''}
          </span>
          <span className="flex items-center gap-1.5">
            <Brain className="h-4 w-4" />
            {analyses.length} analysis run{analyses.length !== 1 ? 's' : ''}
          </span>
          {questions.length > 0 && (
            <span className="flex items-center gap-1.5">
              <MessageCircleQuestion className="h-4 w-4" />
              {questions.length} question{questions.length !== 1 ? 's' : ''}
            </span>
          )}
        </div>
      </motion.div>

      {/* Workflow intelligence pending notice */}
      {isIntelligenceInProgress && (
        <motion.div variants={staggerItem}>
          <Card className="border-primary/25 bg-gradient-to-b from-primary/[0.10] to-primary/[0.03]">
            <CardContent className="pt-5 pb-5">
              <div className="flex items-start gap-3">
                <div className="rounded-full bg-primary/15 p-2 mt-0.5">
                  <Loader2 className="h-4 w-4 text-primary animate-spin" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-medium">
                      {isRecording ? 'Recording in progress' : 'Nimbus is organizing this workflow'}
                    </p>
                    {!isRecording && (
                      <Badge
                        variant="outline"
                        className="h-5 text-[10px] border-primary/40 text-primary bg-primary/10"
                      >
                        Processing
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {isRecording
                      ? 'Tasks, steps, and platform knowledge will be identified when the workflow ends.'
                      : 'Tasks and platform knowledge are still being generated. They will appear here automatically when ready.'}
                  </p>
                  {isLongRunningProcessing && (
                    <p className="text-xs text-amber-300/90 mt-2">
                      This is taking longer than expected, but analysis is still running in the background.
                    </p>
                  )}
                  <div className="mt-3 space-y-2">
                    <div className="rounded-md border border-border/60 bg-card/50 p-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">Analysis runs completed</span>
                        <span className="font-medium text-foreground">{analyses.length}</span>
                      </div>
                    </div>
                    <div className="rounded-md border border-border/60 bg-card/50 p-2.5 space-y-2">
                      <Skeleton className="h-2.5 w-3/4" />
                      <Skeleton className="h-2.5 w-1/2" />
                    </div>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </motion.div>
      )}

      {/* Tasks section */}
      {hasTasks && (
        <motion.div variants={staggerItem}>
          <div className="space-y-3">
            <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-2">
              <Target className="h-4 w-4" />
              Tasks
            </h2>
            <div className="space-y-3">
              {tasks.map((task) => (
                <WorkflowTaskCard
                  key={task.id}
                  task={task}
                  defaultExpanded={tasks.length === 1}
                />
              ))}
            </div>
          </div>
        </motion.div>
      )}

      {/* No tasks but completed */}
      {!hasTasks && !isIntelligenceInProgress && (
        <motion.div variants={staggerItem}>
          <Card>
            <CardContent className="py-8 text-center">
              <Target className="h-10 w-10 mx-auto text-muted-foreground/30 mb-3" />
              <p className="text-sm text-muted-foreground">No tasks were identified for this workflow.</p>
            </CardContent>
          </Card>
        </motion.div>
      )}

      {/* Platforms section */}
      {platforms.length > 0 && (
        <motion.div variants={staggerItem}>
          <div className="space-y-3">
            <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-2">
              <Globe className="h-4 w-4" />
              Platform Knowledge
            </h2>
            <div className="space-y-3">
              {platforms.map((platform) => (
                <Collapsible key={platform.id} className="rounded-lg border bg-card">
                  <CollapsibleTrigger className="flex w-full items-center justify-between px-4 py-3 text-left">
                    <div className="flex items-center gap-2">
                      <Globe className="h-4 w-4 text-muted-foreground" />
                      <span className="text-sm font-medium">{platform.name}</span>
                      <Badge variant="outline" className="text-[10px] h-4">
                        {platform.type}
                      </Badge>
                    </div>
                    <ChevronDown className="h-4 w-4 text-muted-foreground" />
                  </CollapsibleTrigger>
                  <CollapsibleContent className="px-4 pb-4">
                    <PlatformKnowledgeCard platform={platform} />
                  </CollapsibleContent>
                </Collapsible>
              ))}
            </div>
          </div>
        </motion.div>
      )}

      {/* AI Analysis Timeline */}
      {hasAnalyses && (
        <motion.div variants={staggerItem}>
          <AnalysisTimelineSection analyses={analyses} />
        </motion.div>
      )}

      {/* Questions section */}
      {questions.length > 0 && (
        <motion.div variants={staggerItem}>
          <QuestionsSection questions={questions} />
        </motion.div>
      )}
    </motion.div>
  )
}

// =============================================================================
// Task Card (workflow-scoped)
// =============================================================================


function WorkflowTaskCard({
  task,
  defaultExpanded,
}: {
  task: WorkflowDetailTask
  defaultExpanded: boolean
}) {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded)

  return (
    <Card>
      <Collapsible open={isExpanded} onOpenChange={setIsExpanded}>
        <CollapsibleTrigger className="w-full text-left px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-sm font-medium truncate">{task.name}</span>
                <ConfidenceBadge confidence={task.confidence} />
                {task.occurrenceCount > 1 && (
                  <Badge variant="secondary" className="text-xs shrink-0">
                    {task.occurrenceCount}x
                  </Badge>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {task.platforms.length > 0 && (
                  <div className="hidden sm:flex gap-1">
                    {task.platforms.slice(0, 2).map((p) => (
                      <Badge key={p.id} variant="outline" className="text-xs">
                        {p.name}
                      </Badge>
                    ))}
                    {task.platforms.length > 2 && (
                      <Badge variant="outline" className="text-xs">
                        +{task.platforms.length - 2}
                      </Badge>
                    )}
                  </div>
                )}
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
                <CardContent className="pt-0 space-y-5">
                  {/* Description */}
                  <div>
                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1.5">
                      Description
                    </p>
                    <div className="rounded-md bg-muted/40 p-3">
                      <p className="text-sm leading-relaxed">{task.description}</p>
                    </div>
                  </div>

                  {/* Context */}
                  {task.context && (task.context.specificGoal || task.context.outcome) && (
                    <div>
                      <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1.5">
                        Context
                      </p>
                      <div className="space-y-2">
                        {task.context.specificGoal && (
                          <div className="flex gap-2 text-sm">
                            <span className="text-muted-foreground shrink-0 w-16">Goal:</span>
                            <span>{task.context.specificGoal}</span>
                          </div>
                        )}
                        {task.context.inputs && task.context.inputs.length > 0 && (
                          <div className="flex gap-2 text-sm">
                            <span className="text-muted-foreground shrink-0 w-16">Inputs:</span>
                            <span>{task.context.inputs.join(', ')}</span>
                          </div>
                        )}
                        {task.context.outcome && (
                          <div className="flex gap-2 text-sm">
                            <span className="text-muted-foreground shrink-0 w-16">Outcome:</span>
                            <span>{task.context.outcome}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Steps */}
                  {task.steps.length > 0 && (
                    <div>
                      <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1.5">
                        Steps ({task.steps.length})
                      </p>
                      <div className="space-y-0">
                        {task.steps.map((step) => (
                          <StepRow key={step.id} step={step} />
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Platforms used in this task */}
                  {task.platforms.length > 0 && (
                    <div>
                      <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1.5">
                        Platforms
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {task.platforms.map((platform) => (
                          <Badge key={platform.id} variant="outline" className="text-xs gap-1.5 py-1">
                            <Globe className="h-3 w-3 text-muted-foreground" />
                            {platform.name}
                            <span className="text-muted-foreground font-normal">({platform.type})</span>
                          </Badge>
                        ))}
                      </div>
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
// Step Row with optional screenshot thumbnail
// =============================================================================

function StepRow({ step }: { step: { id: string; position: number; description: string; captureId: string | null } }) {
  const [thumbnail, setThumbnail] = useState<string | null>(null)
  const { getScreenshot } = useCapturesStore()

  useEffect(() => {
    if (!step.captureId) return
    let mounted = true
    getScreenshot(step.captureId).then((data) => {
      if (mounted && data) {
        setThumbnail(`data:image/webp;base64,${data}`)
      }
    })
    return () => { mounted = false }
  }, [step.captureId, getScreenshot])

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
      <p className="text-sm leading-relaxed flex-1 min-w-0">
        {step.description}
      </p>
    </div>
  )
}

// =============================================================================
// Platform Knowledge Card
// =============================================================================

function PlatformKnowledgeCard({ platform }: { platform: WorkflowDetailPlatform }) {
  const identifiers = platform.identifiers as { domains?: string[]; bundleIds?: string[] }

  return (
    <div className="space-y-2">
      {identifiers.domains && identifiers.domains.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {identifiers.domains.join(', ')}
        </p>
      )}
      {identifiers.bundleIds && identifiers.bundleIds.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {identifiers.bundleIds.join(', ')}
        </p>
      )}
      {platform.knowledge && (
        <div className="rounded bg-muted/40 p-2.5">
          <div className="flex items-center gap-1.5 mb-1">
            <Lightbulb className="h-3 w-3 text-primary" />
            <span className="text-xs font-medium text-muted-foreground">Knowledge</span>
          </div>
          <MarkdownContent content={platform.knowledge} className="space-y-1 text-muted-foreground" />
        </div>
      )}
    </div>
  )
}

// =============================================================================
// AI Analysis Timeline
// =============================================================================

function AnalysisTimelineSection({ analyses }: { analyses: WorkflowDetailAnalysis[] }) {
  const [isExpanded, setIsExpanded] = useState(false)

  // Sort by position ascending
  const sorted = useMemo(
    () => [...analyses].sort((a, b) => a.position - b.position),
    [analyses]
  )

  const latestConfidence = sorted.length > 0 ? sorted[sorted.length - 1].confidence : 0

  return (
    <div className="space-y-3">
      <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-2">
        <Brain className="h-4 w-4" />
        AI Understanding Timeline
      </h2>
      <Collapsible open={isExpanded} onOpenChange={setIsExpanded}>
        <CollapsibleTrigger className="flex w-full items-center justify-between px-4 py-3 text-left rounded-lg border bg-card">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>Latest: {Math.round(latestConfidence * 100)}%</span>
            <Progress value={latestConfidence * 100} className="w-16 h-1.5" />
          </div>
          <ChevronDown className="h-4 w-4 text-muted-foreground" />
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
                <Card className="mt-2">
                  <CardContent className="pt-4">
                    <div className="space-y-0">
                      {sorted.map((analysis, index) => (
                        <AnalysisEntry
                          key={analysis.id}
                          analysis={analysis}
                          isLast={index === sorted.length - 1}
                        />
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
            </CollapsibleContent>
          )}
        </AnimatePresence>
      </Collapsible>
    </div>
  )
}

function AnalysisEntry({
  analysis,
  isLast,
}: {
  analysis: WorkflowDetailAnalysis
  isLast: boolean
}) {
  const [isTextExpanded, setIsTextExpanded] = useState(false)
  const confidencePercent = Math.round(analysis.confidence * 100)
  const hasChanged = analysis.understanding_changed === 1

  return (
    <div className={cn('flex gap-3 py-3', !isLast && 'border-b border-border/50')}>
      {/* Timeline dot */}
      <div className="flex flex-col items-center shrink-0">
        <div
          className={cn(
            'w-2 h-2 rounded-full mt-1.5',
            hasChanged ? 'bg-primary' : 'bg-muted-foreground/30'
          )}
        />
        {!isLast && <div className="w-px flex-1 bg-border/50 mt-1" />}
      </div>

      {/* Content */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1">
          <span className="text-xs text-muted-foreground">
            #{analysis.position}
          </span>
          <span className="text-xs text-muted-foreground">
            {format(new Date(analysis.created_at), 'h:mm:ss a')}
          </span>
          <Badge
            variant="outline"
            className={cn(
              'text-[10px] h-4',
              analysis.confidence >= 0.8
                ? 'text-green-400 border-green-400/30'
                : analysis.confidence >= 0.5
                  ? 'text-yellow-400 border-yellow-400/30'
                  : 'text-red-400 border-red-400/30'
            )}
          >
            {confidencePercent}%
          </Badge>
          {hasChanged && (
            <Badge variant="secondary" className="text-[10px] h-4">
              Updated
            </Badge>
          )}
        </div>
        <p
          onClick={() => setIsTextExpanded(!isTextExpanded)}
          className={cn(
            'text-xs text-muted-foreground leading-relaxed cursor-pointer',
            !isTextExpanded && 'line-clamp-2'
          )}
        >
          {analysis.understanding}
        </p>
      </div>
    </div>
  )
}

// =============================================================================
// Questions Section
// =============================================================================

function QuestionsSection({ questions }: { questions: WorkflowDetailQuestion[] }) {
  const statusIcon = {
    answered: <CheckCircle className="h-3.5 w-3.5 text-green-400" />,
    dismissed: <XCircle className="h-3.5 w-3.5 text-muted-foreground" />,
    expired: <Clock className="h-3.5 w-3.5 text-yellow-400" />,
    pending: <MessageCircleQuestion className="h-3.5 w-3.5 text-primary" />,
  }

  return (
    <div className="space-y-3">
      <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-2">
        <MessageCircleQuestion className="h-4 w-4" />
        Questions
      </h2>
      <Card>
        <CardContent className="pt-4">
          <div className="space-y-3">
            {questions.map((q) => (
              <div key={q.id} className="flex gap-3">
                <div className="mt-0.5 shrink-0">
                  {statusIcon[q.status] || statusIcon.pending}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm">{q.question_text}</p>
                  {q.answer && (
                    <p className="text-xs text-muted-foreground mt-1">
                      Answer: {q.answer}
                    </p>
                  )}
                  <div className="flex items-center gap-2 mt-1">
                    <Badge variant="outline" className="text-[10px] h-4 capitalize">
                      {q.status}
                    </Badge>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

// =============================================================================
// Skeleton
// =============================================================================

function OverviewSkeleton() {
  return (
    <div className="space-y-6">
      <div className="h-20 bg-muted/40 animate-pulse rounded-lg" />
      <div className="flex gap-4">
        <div className="h-5 w-24 bg-muted/40 animate-pulse rounded" />
        <div className="h-5 w-24 bg-muted/40 animate-pulse rounded" />
        <div className="h-5 w-24 bg-muted/40 animate-pulse rounded" />
      </div>
      <div className="space-y-3">
        <div className="h-5 w-16 bg-muted/40 animate-pulse rounded" />
        <div className="h-40 bg-muted/40 animate-pulse rounded-lg" />
      </div>
    </div>
  )
}
