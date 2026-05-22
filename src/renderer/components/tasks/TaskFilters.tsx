/**
 * TaskFilters Component
 * Filter controls for the tasks list
 */

import { useEffect, useRef } from 'react'
import { Search, SlidersHorizontal, X } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { Input } from '@/renderer/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/renderer/components/ui/select'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/renderer/components/ui/popover'
import { Calendar } from '@/renderer/components/ui/calendar'
import { Badge } from '@/renderer/components/ui/badge'
import { Separator } from '@/renderer/components/ui/separator'
import { useTaskStore, useTaskApps, useFilteredTasks, type TaskSortBy } from '@/renderer/stores/task-store'
import { format } from 'date-fns'
import { cn } from '@/renderer/lib/utils'
import { useAnalytics } from '@/renderer/hooks/useAnalytics'

// App name mapping for display
const appDisplayNames: Record<string, string> = {
  'com.apple.Safari': 'Safari',
  'com.google.Chrome': 'Chrome',
  'com.figma.Desktop': 'Figma',
  'com.microsoft.VSCode': 'VS Code',
  'com.apple.finder': 'Finder',
  'com.slack.Slack': 'Slack',
}

function getAppDisplayName(bundleId: string): string {
  return appDisplayNames[bundleId] || bundleId.split('.').pop() || bundleId
}

export function TaskFilters() {
  const { filters, setFilters, resetFilters } = useTaskStore()
  const apps = useTaskApps()
  const filteredTasks = useFilteredTasks()
  const { track } = useAnalytics()
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout>>()

  // Track search_performed with debounce (fires 1s after user stops typing)
  useEffect(() => {
    if (!filters.searchQuery) return

    clearTimeout(searchDebounceRef.current)
    searchDebounceRef.current = setTimeout(() => {
      track('search_performed', { result_count: filteredTasks.length })
    }, 1000)

    return () => clearTimeout(searchDebounceRef.current)
  }, [filters.searchQuery, filteredTasks.length, track])

  const hasActiveFilters =
    filters.filterApp !== null ||
    filters.dateRange.start !== null ||
    filters.dateRange.end !== null ||
    filters.searchQuery !== ''

  const activeFilterCount = [
    filters.filterApp !== null,
    filters.dateRange.start !== null || filters.dateRange.end !== null,
  ].filter(Boolean).length

  return (
    <div className="flex flex-col gap-4 mb-6">
      {/* Main filter row */}
      <div className="flex flex-wrap items-center gap-3">
        {/* Search input */}
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="text"
            placeholder="Search tasks..."
            value={filters.searchQuery}
            onChange={(e) => setFilters({ searchQuery: e.target.value })}
            className="pl-9 pr-8"
          />
          {filters.searchQuery && (
            <button
              onClick={() => setFilters({ searchQuery: '' })}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <Separator orientation="vertical" className="h-6" />

        {/* Sort by */}
        <Select
          value={filters.sortBy}
          onValueChange={(value: TaskSortBy) => setFilters({ sortBy: value })}
        >
          <SelectTrigger className="w-[160px]">
            <SelectValue placeholder="Sort by" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="last_performed">Last performed</SelectItem>
            <SelectItem value="name">Name</SelectItem>
            <SelectItem value="occurrence_count">Most frequent</SelectItem>
          </SelectContent>
        </Select>

        {/* App filter */}
        {apps.length > 0 && (
          <Select
            value={filters.filterApp || 'all'}
            onValueChange={(value) =>
              setFilters({ filterApp: value === 'all' ? null : value })
            }
          >
            <SelectTrigger className="w-[140px]">
              <SelectValue placeholder="App" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All apps</SelectItem>
              {apps.map((app) => (
                <SelectItem key={app} value={app}>
                  {getAppDisplayName(app)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        {/* Date range filter */}
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              className={cn(
                'justify-start text-left font-normal',
                (filters.dateRange.start || filters.dateRange.end) &&
                  'text-foreground'
              )}
            >
              <SlidersHorizontal className="mr-2 h-4 w-4" />
              {filters.dateRange.start && filters.dateRange.end ? (
                <>
                  {format(filters.dateRange.start, 'MMM d')} -{' '}
                  {format(filters.dateRange.end, 'MMM d')}
                </>
              ) : filters.dateRange.start ? (
                <>From {format(filters.dateRange.start, 'MMM d')}</>
              ) : filters.dateRange.end ? (
                <>Until {format(filters.dateRange.end, 'MMM d')}</>
              ) : (
                'Date range'
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="start">
            <Calendar
              mode="range"
              selected={{
                from: filters.dateRange.start || undefined,
                to: filters.dateRange.end || undefined,
              }}
              onSelect={(range) =>
                setFilters({
                  dateRange: {
                    start: range?.from || null,
                    end: range?.to || null,
                  },
                })
              }
              numberOfMonths={2}
              disabled={(date) => date > new Date()}
            />
            {(filters.dateRange.start || filters.dateRange.end) && (
              <div className="p-2 border-t">
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full"
                  onClick={() =>
                    setFilters({ dateRange: { start: null, end: null } })
                  }
                >
                  Clear dates
                </Button>
              </div>
            )}
          </PopoverContent>
        </Popover>

        {/* Clear filters button */}
        {hasActiveFilters && (
          <Button
            variant="ghost"
            size="sm"
            onClick={resetFilters}
            className="text-muted-foreground"
          >
            Clear all
            {activeFilterCount > 0 && (
              <Badge variant="secondary" className="ml-2 h-5 px-1.5">
                {activeFilterCount}
              </Badge>
            )}
          </Button>
        )}
      </div>
    </div>
  )
}
