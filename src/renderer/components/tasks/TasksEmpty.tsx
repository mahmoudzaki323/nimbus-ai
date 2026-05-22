/**
 * TasksEmpty Component
 * Empty state displayed when no tasks have been detected yet
 */

import { ListTodo, Sparkles, Monitor } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'

interface TasksEmptyProps {
  /** Whether there are tasks but none match current filters */
  isFiltered?: boolean
  /** Callback to reset filters */
  onResetFilters?: () => void
}

export function TasksEmpty({ isFiltered = false, onResetFilters }: TasksEmptyProps) {
  if (isFiltered) {
    return (
      <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
        <div className="rounded-full bg-muted p-4 mb-4">
          <ListTodo className="h-8 w-8 text-muted-foreground" />
        </div>
        <h3 className="text-lg font-medium mb-2">No workflows match your filters</h3>
        <p className="text-sm text-muted-foreground max-w-sm mb-6">
          Try adjusting your filters or search terms to find what you&apos;re looking for.
        </p>
        {onResetFilters && (
          <Button variant="outline" onClick={onResetFilters}>
            Clear all filters
          </Button>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
      <div className="rounded-full bg-muted p-4 mb-6">
        <ListTodo className="h-10 w-10 text-muted-foreground" />
      </div>

      <h3 className="text-xl font-semibold mb-2">No workflows detected yet</h3>
      <p className="text-sm text-muted-foreground max-w-md mb-8">
        Keep working and Nimbus will start recognizing your recurring workflows.
        Workflows are automatically detected as you use your computer.
      </p>

      {/* How tasks are detected explanation */}
      <div className="grid gap-4 sm:grid-cols-2 max-w-lg text-left">
        <div className="flex gap-3 p-4 rounded-lg bg-card border border-border">
          <div className="flex-shrink-0">
            <Monitor className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h4 className="text-sm font-medium mb-1">Screen Capture</h4>
            <p className="text-xs text-muted-foreground">
              Nimbus captures screenshots as you work, building a visual record of your workflows.
            </p>
          </div>
        </div>

        <div className="flex gap-3 p-4 rounded-lg bg-card border border-border">
          <div className="flex-shrink-0">
            <Sparkles className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h4 className="text-sm font-medium mb-1">AI Detection</h4>
            <p className="text-xs text-muted-foreground">
              Our AI analyzes your activity to identify repeated patterns and group them into tasks.
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
