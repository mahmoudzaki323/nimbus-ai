/**
 * TasksTabContent Component
 * Renders the Tasks tab within the Library page.
 * Reuses existing TaskCard, TaskFilters, and TaskDetail components.
 */

import { useEffect } from 'react'
import { motion } from 'framer-motion'
import { Target } from 'lucide-react'
import { Card } from '@/renderer/components/ui/card'
import { TaskCard } from './TaskCard'
import { TaskDetail } from './TaskDetail'
import { TaskFilters } from './TaskFilters'
import { useTaskStore, useFilteredTasks } from '@/renderer/stores/task-store'
import { staggerContainer, staggerItem } from '@/renderer/lib/animations'

export function TasksTabContent() {
  const {
    isLoading,
    error,
    expandedTaskId,
    tasks,
    fetchTasks,
    expandTask,
  } = useTaskStore()
  const filteredTasks = useFilteredTasks()

  useEffect(() => {
    fetchTasks()
  }, [fetchTasks])

  // If a task is expanded, show detail view
  const expandedTask = expandedTaskId
    ? tasks.find((t) => t.id === expandedTaskId)
    : null

  if (expandedTask) {
    return <TaskDetail task={expandedTask} onBack={() => expandTask(null)} />
  }

  return (
    <div className="space-y-4">
      <TaskFilters />

      {/* Loading state */}
      {isLoading && tasks.length === 0 && (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <Card key={i} className="p-4">
              <div className="h-16 bg-muted animate-pulse rounded" />
            </Card>
          ))}
        </div>
      )}

      {/* Error state */}
      {error && (
        <Card className="border-destructive/40 bg-destructive/5 p-4">
          <p className="text-sm text-destructive">{error}</p>
        </Card>
      )}

      {/* Empty state */}
      {!isLoading && !error && tasks.length === 0 && (
        <div className="text-center py-16">
          <Target className="h-16 w-16 mx-auto text-muted-foreground/50 mb-4" />
          <h3 className="text-lg font-medium mb-2">No tasks yet</h3>
          <p className="text-muted-foreground max-w-sm mx-auto">
            Tasks are automatically detected from your recording sessions. Start recording to build your task library.
          </p>
        </div>
      )}

      {/* No results for current filters */}
      {!isLoading && tasks.length > 0 && filteredTasks.length === 0 && (
        <div className="text-center py-12">
          <Target className="h-12 w-12 mx-auto text-muted-foreground/30 mb-3" />
          <p className="text-sm text-muted-foreground">No tasks match your filters</p>
        </div>
      )}

      {/* Task list */}
      {filteredTasks.length > 0 && (
        <motion.div
          variants={staggerContainer(0.04)}
          initial="initial"
          animate="animate"
          className="space-y-2"
        >
          {filteredTasks.map((task) => (
            <motion.div key={task.id} variants={staggerItem}>
              <TaskCard
                task={task}
                onExpand={() => expandTask(task.id)}
                onDelete={() => {
                  useTaskStore.getState().deleteTask(task.id)
                }}
              />
            </motion.div>
          ))}
        </motion.div>
      )}
    </div>
  )
}
