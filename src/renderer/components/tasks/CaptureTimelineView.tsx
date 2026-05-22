import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { FolderOpen, ChevronLeft, Play, Pause, Square, Camera, LayoutDashboard, Image, Brain } from 'lucide-react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/renderer/components/ui/select'
import { Button } from '@/renderer/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/renderer/components/ui/tabs'
import { CaptureDetail } from '@/renderer/components/timeline/CaptureDetail'
import { DateGroupSection } from '@/renderer/components/tasks/DateGroupSection'
import { WorkflowOverview } from '@/renderer/components/tasks/WorkflowOverview'
import { Pagination } from '@/renderer/components/tasks/Pagination'
import { variants } from '@/renderer/lib/animations'
import { CAPTURE_PAGE_SIZE_OPTIONS } from '@/renderer/lib/pagination'
import type { WorkflowSummary } from '@/shared/types'
import type { DateGroup } from '@/renderer/types'
import { useWorkflowDetailStore } from '@/renderer/stores/workflow-detail-store'

interface CaptureTimelineViewProps {
  viewingSession: WorkflowSummary
  activeSession: WorkflowSummary | null
  recordingState: 'recording' | 'paused' | 'stopped'
  dateGroups: DateGroup[]
  selectedCaptureId: string | null
  totalCaptures: number
  totalPages: number
  currentPage: number
  capturesLoading: boolean
  itemsPerPage: number
  shownCapturesCount: number
  detailModalOpen: boolean
  onBack: () => void
  onPauseResume: () => void
  onEndTask: () => void
  onItemsPerPageChange: (value: string) => void
  onPageChange: (page: number) => void
  onSelectCapture: (id: string) => void
  onViewDetail: (id: string) => void
  onDetailOpenChange: (open: boolean) => void
}

export function CaptureTimelineView({
  viewingSession,
  activeSession,
  recordingState,
  dateGroups,
  selectedCaptureId,
  totalCaptures,
  totalPages,
  currentPage,
  capturesLoading,
  itemsPerPage,
  shownCapturesCount,
  detailModalOpen,
  onBack,
  onPauseResume,
  onEndTask,
  onItemsPerPageChange,
  onPageChange,
  onSelectCapture,
  onViewDetail,
  onDetailOpenChange,
}: CaptureTimelineViewProps) {
  const [activeTab, setActiveTab] = useState<string>('overview')
  const { analyses, workflow, fetchWorkflowDetail } = useWorkflowDetailStore()

  useEffect(() => {
    void fetchWorkflowDetail(viewingSession.id)
  }, [viewingSession.id, fetchWorkflowDetail])

  return (
    <motion.div
      variants={variants.fadeIn}
      initial="initial"
      animate="animate"
      className="mx-auto max-w-5xl"
    >
      {/* Header */}
      <div className="mb-6 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={onBack}
              className="h-7 px-2 -ml-2"
            >
              <ChevronLeft className="h-4 w-4 mr-1" />
              Back to Workflows
            </Button>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
            <FolderOpen className="h-5 w-5 text-muted-foreground" />
            {viewingSession.name || workflow?.name || 'Workflow'}
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            {totalCaptures} capture{totalCaptures !== 1 ? 's' : ''} in this workflow
          </p>
        </div>

        {activeSession?.id === viewingSession.id && (
          <div className="flex items-center gap-2 shrink-0">
            {recordingState === 'recording' && (
              <Button variant="outline" size="sm" onClick={onPauseResume}>
                <Pause className="mr-2 h-4 w-4" />
                Pause
              </Button>
            )}
            {recordingState !== 'recording' && (
              <Button size="sm" onClick={onPauseResume}>
                <Play className="mr-2 h-4 w-4" />
                Resume
              </Button>
            )}
            <Button variant="destructive" size="sm" onClick={onEndTask}>
              <Square className="mr-2 h-4 w-4" />
              End Workflow
            </Button>
          </div>
        )}
      </div>

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
        <TabsList className="inline-flex w-fit items-center gap-1 rounded-full bg-muted/40 p-1">
          <TabsTrigger value="overview" className="gap-2 px-3 rounded-full">
            <LayoutDashboard className="h-4 w-4" />
            Overview
          </TabsTrigger>
          <TabsTrigger value="analyses" className="gap-2 px-3 rounded-full">
            <Brain className="h-4 w-4" />
            Analyses
          </TabsTrigger>
          <TabsTrigger value="captures" className="gap-2 px-3 rounded-full">
            <Image className="h-4 w-4" />
            Captures
          </TabsTrigger>
        </TabsList>

        {/* Overview Tab */}
        <TabsContent value="overview">
          <WorkflowOverview
            workflowId={viewingSession.id}
            session={viewingSession}
          />
        </TabsContent>

        {/* Captures Tab (original timeline) */}
        <TabsContent value="captures">
          {(totalCaptures > 0 || capturesLoading) && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
              <span>
                Showing {shownCapturesCount} of {totalCaptures} captures
                {totalPages > 1 && ` • Page ${currentPage} of ${totalPages}`}
              </span>
              <div className="flex items-center gap-2">
                <span>Per page</span>
                <Select value={String(itemsPerPage)} onValueChange={onItemsPerPageChange}>
                  <SelectTrigger className="h-8 w-[96px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CAPTURE_PAGE_SIZE_OPTIONS.map((option) => (
                      <SelectItem key={option} value={String(option)}>
                        {option}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          {capturesLoading ? (
            <div className="space-y-8">
              {[1, 2, 3].map((i) => (
                <div key={i} className="space-y-4">
                  <div className="h-6 w-32 bg-muted animate-pulse rounded" />
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                    {[1, 2, 3, 4].map((j) => (
                      <div key={j} className="aspect-video bg-muted animate-pulse rounded-lg" />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : shownCapturesCount === 0 ? (
            <div className="text-center py-16">
              <Camera className="h-16 w-16 mx-auto text-muted-foreground/50 mb-4" />
              <h3 className="text-lg font-medium mb-2">No captures yet</h3>
              <p className="text-muted-foreground">
                Captures will appear here as you work on this workflow
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-10">
                {dateGroups.map((group) => (
                  <DateGroupSection
                    key={group.date.toISOString()}
                    group={group}
                    selectedCaptureId={selectedCaptureId}
                    onSelectCapture={onSelectCapture}
                    onViewDetail={onViewDetail}
                  />
                ))}
              </div>

              <Pagination
                currentPage={currentPage}
                totalPages={totalPages}
                onPageChange={onPageChange}
                isLoading={capturesLoading}
              />

              <CaptureDetail
                open={detailModalOpen}
                onOpenChange={onDetailOpenChange}
              />
            </>
          )}
        </TabsContent>

        <TabsContent value="analyses">
          <div className="space-y-4">
            {analyses.length === 0 ? (
              <div className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">
                No analysis runs yet for this workflow.
              </div>
            ) : (
              analyses
                .slice()
                .sort((a, b) => a.position - b.position)
                .map((analysis) => (
                  <div key={analysis.id} className="rounded-xl border bg-card p-4">
                    <div className="mb-2 text-xs text-muted-foreground">
                      Run #{analysis.position} • confidence {Math.round(analysis.confidence * 100)}%
                    </div>
                    <p className="text-sm leading-relaxed">{analysis.understanding}</p>
                  </div>
                ))
            )}
          </div>
        </TabsContent>
      </Tabs>
    </motion.div>
  )
}
