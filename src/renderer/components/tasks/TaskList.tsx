/**
 * TaskList Component
 * List container for task cards with delete confirmation dialog
 */

import { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Button } from '@/renderer/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/renderer/components/ui/dialog'
import { TaskCard } from './TaskCard'
import { TasksEmpty } from './TasksEmpty'
import type { Task } from '@/shared/types'
import { useTaskStore, useFilteredTasks } from '@/renderer/stores/task-store'
import { staggerContainer, staggerItem, transitions } from '@/renderer/lib/animations'

interface TaskListProps {
  /** Callback when a task is expanded */
  onTaskExpand: (taskId: string) => void
}

export function TaskList({ onTaskExpand }: TaskListProps) {
  const { deleteTask, expandTask, filters, resetFilters } = useTaskStore()

  const filteredTasks = useFilteredTasks()

  // Delete dialog state
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [taskToDelete, setTaskToDelete] = useState<Task | null>(null)

  const hasActiveFilters =
    filters.filterApp !== null ||
    filters.dateRange.start !== null ||
    filters.dateRange.end !== null ||
    filters.searchQuery !== ''

  const handleDeleteClick = (task: Task) => {
    setTaskToDelete(task)
    setDeleteDialogOpen(true)
  }

  const handleDeleteConfirm = async () => {
    if (taskToDelete) {
      await deleteTask(taskToDelete.id)
    }
    setDeleteDialogOpen(false)
    setTaskToDelete(null)
  }

  // Show empty state if no tasks
  if (filteredTasks.length === 0) {
    return (
      <TasksEmpty
        isFiltered={hasActiveFilters}
        onResetFilters={hasActiveFilters ? resetFilters : undefined}
      />
    )
  }

  return (
    <>
      <motion.div
        variants={staggerContainer(0.05)}
        initial="initial"
        animate="animate"
        className="space-y-3"
      >
        <AnimatePresence mode="popLayout">
          {filteredTasks.map((task) => (
            <motion.div
              key={task.id}
              variants={staggerItem}
              layout
              exit={{ opacity: 0, scale: 0.95 }}
              transition={transitions.snappy}
            >
              <TaskCard
                task={task}
                onExpand={() => {
                  expandTask(task.id)
                  onTaskExpand(task.id)
                }}
                onDelete={() => handleDeleteClick(task)}
              />
            </motion.div>
          ))}
        </AnimatePresence>
      </motion.div>

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete task</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete &quot;{taskToDelete?.name}&quot;? This
              action cannot be undone and will remove all associated executions and
              steps.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteDialogOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleDeleteConfirm}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
