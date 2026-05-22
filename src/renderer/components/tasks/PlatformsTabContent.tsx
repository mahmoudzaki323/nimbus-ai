/**
 * PlatformsTabContent Component
 * Renders the Platforms tab within the Library page.
 * Shows platform cards with knowledge, identifiers, and related tasks.
 */

import { useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Globe,
  Search,
  X,
  ChevronDown,
  Lightbulb,
  Monitor,
} from 'lucide-react'
import { Card } from '@/renderer/components/ui/card'
import { Badge } from '@/renderer/components/ui/badge'
import { Input } from '@/renderer/components/ui/input'
import { Separator } from '@/renderer/components/ui/separator'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/renderer/components/ui/select'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/renderer/components/ui/collapsible'
import { MarkdownContent } from '@/renderer/components/shared/MarkdownContent'
import {
  usePlatformStore,
  useFilteredPlatforms,
  type PlatformSortBy,
  type PlatformFilterType,
} from '@/renderer/stores/platform-store'
import { staggerContainer, staggerItem, transitions } from '@/renderer/lib/animations'
import type { Platform } from '@/shared/types'

export function PlatformsTabContent() {
  const {
    platforms,
    isLoading,
    error,
    filters,
    fetchPlatforms,
    setFilters,
  } = usePlatformStore()
  const filteredPlatforms = useFilteredPlatforms()

  useEffect(() => {
    fetchPlatforms()
  }, [fetchPlatforms])

  return (
    <div className="space-y-4">
      {/* Filter bar */}
      <PlatformFilterBar
        filters={filters}
        onFiltersChange={setFilters}
      />

      {/* Loading state */}
      {isLoading && platforms.length === 0 && (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <Card key={i} className="p-4">
              <div className="h-14 bg-muted animate-pulse rounded" />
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
      {!isLoading && !error && platforms.length === 0 && (
        <div className="text-center py-16">
          <Globe className="h-16 w-16 mx-auto text-muted-foreground/50 mb-4" />
          <h3 className="text-lg font-medium mb-2">No platforms yet</h3>
          <p className="text-muted-foreground max-w-sm mx-auto">
            Platforms are automatically detected from your recording sessions. Start recording to build your platform knowledge base.
          </p>
        </div>
      )}

      {/* No results for current filters */}
      {!isLoading && platforms.length > 0 && filteredPlatforms.length === 0 && (
        <div className="text-center py-12">
          <Globe className="h-12 w-12 mx-auto text-muted-foreground/30 mb-3" />
          <p className="text-sm text-muted-foreground">No platforms match your filters</p>
        </div>
      )}

      {/* Platform list */}
      {filteredPlatforms.length > 0 && (
        <motion.div
          variants={staggerContainer(0.04)}
          initial="initial"
          animate="animate"
          className="space-y-2"
        >
          {filteredPlatforms.map((platform) => (
            <motion.div key={platform.id} variants={staggerItem}>
              <PlatformCard platform={platform} />
            </motion.div>
          ))}
        </motion.div>
      )}
    </div>
  )
}

// =============================================================================
// Platform Filter Bar
// =============================================================================

function PlatformFilterBar({
  filters,
  onFiltersChange,
}: {
  filters: { sortBy: PlatformSortBy; filterType: PlatformFilterType; searchQuery: string }
  onFiltersChange: (filters: Partial<{ sortBy: PlatformSortBy; filterType: PlatformFilterType; searchQuery: string }>) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 mb-2">
      {/* Search input */}
      <div className="relative flex-1 min-w-[200px] max-w-sm">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="text"
          placeholder="Search platforms..."
          value={filters.searchQuery}
          onChange={(e) => onFiltersChange({ searchQuery: e.target.value })}
          className="pl-9 pr-8"
        />
        {filters.searchQuery && (
          <button
            onClick={() => onFiltersChange({ searchQuery: '' })}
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
        onValueChange={(value: PlatformSortBy) => onFiltersChange({ sortBy: value })}
      >
        <SelectTrigger className="w-[150px]">
          <SelectValue placeholder="Sort by" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="last_seen">Last seen</SelectItem>
          <SelectItem value="name">Name</SelectItem>
          <SelectItem value="workflow_count">Most used</SelectItem>
        </SelectContent>
      </Select>

      {/* Type filter */}
      <Select
        value={filters.filterType}
        onValueChange={(value: PlatformFilterType) => onFiltersChange({ filterType: value })}
      >
        <SelectTrigger className="w-[130px]">
          <SelectValue placeholder="Type" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All types</SelectItem>
          <SelectItem value="app">Apps</SelectItem>
          <SelectItem value="website">Websites</SelectItem>
          <SelectItem value="both">Both</SelectItem>
        </SelectContent>
      </Select>
    </div>
  )
}

// =============================================================================
// Platform Card
// =============================================================================

function PlatformCard({ platform }: { platform: Platform }) {
  const [isExpanded, setIsExpanded] = useState(false)
  const identifiers = platform.identifiers as { domains?: string[]; bundleIds?: string[] }
  const hasKnowledge = platform.knowledge && platform.knowledge.trim().length > 0
  const hasDomains = identifiers?.domains && identifiers.domains.length > 0
  const hasBundleIds = identifiers?.bundleIds && identifiers.bundleIds.length > 0

  return (
    <Collapsible open={isExpanded} onOpenChange={setIsExpanded}>
      <Card className="overflow-hidden">
        <CollapsibleTrigger className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-accent/30 transition-colors">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            {platform.type === 'app' ? (
              <Monitor className="h-4 w-4 text-muted-foreground shrink-0" />
            ) : (
              <Globe className="h-4 w-4 text-muted-foreground shrink-0" />
            )}
            <span className="text-sm font-medium truncate">{platform.name}</span>
          </div>
          <div className="flex items-center gap-3 shrink-0 ml-2">
            {platform.workflow_count > 0 && (
              <span className="text-xs text-muted-foreground">
                {platform.workflow_count} session{platform.workflow_count !== 1 ? 's' : ''}
              </span>
            )}
            <motion.div
              animate={{ rotate: isExpanded ? 180 : 0 }}
              transition={transitions.snappy}
            >
              <ChevronDown className="h-4 w-4 text-muted-foreground" />
            </motion.div>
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
                <div className="px-4 pb-4 space-y-3 border-t border-border/50 pt-3">
                  {/* Identifiers */}
                  {(hasDomains || hasBundleIds) && (
                    <div className="space-y-1">
                      {hasDomains && (
                        <div className="flex flex-wrap gap-1.5">
                          {identifiers.domains!.map((domain) => (
                            <Badge key={domain} variant="secondary" className="text-xs font-mono">
                              {domain}
                            </Badge>
                          ))}
                        </div>
                      )}
                      {hasBundleIds && (
                        <div className="flex flex-wrap gap-1.5">
                          {identifiers.bundleIds!.map((bundleId) => (
                            <Badge key={bundleId} variant="secondary" className="text-xs font-mono">
                              {bundleId}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Knowledge */}
                  {hasKnowledge && (
                    <div className="rounded bg-muted/40 p-2.5">
                      <div className="flex items-center gap-1.5 mb-1.5">
                        <Lightbulb className="h-3 w-3 text-primary" />
                        <span className="text-xs font-medium text-muted-foreground">Knowledge</span>
                      </div>
                      <MarkdownContent
                        content={platform.knowledge}
                        className="space-y-1 text-muted-foreground"
                      />
                    </div>
                  )}

                  {/* No knowledge placeholder */}
                  {!hasKnowledge && (
                    <div className="rounded bg-muted/20 p-3 text-center">
                      <p className="text-xs text-muted-foreground">
                        No knowledge accumulated yet. Record more sessions using this platform.
                      </p>
                    </div>
                  )}
                </div>
              </motion.div>
            </CollapsibleContent>
          )}
        </AnimatePresence>
      </Card>
    </Collapsible>
  )
}
