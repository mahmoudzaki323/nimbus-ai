/**
 * Fuzzy Search Utility
 * Wraps Fuse.js for task and platform search with weighted fields and index caching.
 */

import Fuse, { type IFuseOptions } from 'fuse.js'
import type { Task, Platform } from '../../shared/types'

// --- Fuse options ---

const taskFuseOptions: IFuseOptions<Task> = {
  keys: [
    { name: 'name', weight: 3 },
    { name: 'description', weight: 1 },
    { name: 'platforms', weight: 0.5 },
  ],
  threshold: 0.4,
  ignoreLocation: true,
  includeScore: true,
  minMatchCharLength: 2,
}

const platformFuseOptions: IFuseOptions<Platform> = {
  keys: [
    { name: 'name', weight: 3 },
    { name: 'knowledge', weight: 1 },
    { name: 'identifiers.domains', weight: 0.7 },
    { name: 'identifiers.bundleIds', weight: 0.5 },
  ],
  threshold: 0.4,
  ignoreLocation: true,
  includeScore: true,
  minMatchCharLength: 2,
}

// --- Index caching ---
// Cache Fuse instances by data array reference — rebuilds only when data changes,
// reuses across keystrokes.

let taskFuseCache: { data: Task[]; fuse: Fuse<Task> } | null = null
let platformFuseCache: { data: Platform[]; fuse: Fuse<Platform> } | null = null

function getTaskFuse(tasks: Task[]): Fuse<Task> {
  if (taskFuseCache && taskFuseCache.data === tasks) {
    return taskFuseCache.fuse
  }
  const fuse = new Fuse(tasks, taskFuseOptions)
  taskFuseCache = { data: tasks, fuse }
  return fuse
}

function getPlatformFuse(platforms: Platform[]): Fuse<Platform> {
  if (platformFuseCache && platformFuseCache.data === platforms) {
    return platformFuseCache.fuse
  }
  const fuse = new Fuse(platforms, platformFuseOptions)
  platformFuseCache = { data: platforms, fuse }
  return fuse
}

// --- Public API ---

/**
 * Fuzzy search tasks. Returns matched tasks ordered by relevance (best first).
 * For empty queries, returns all tasks (unfiltered).
 */
export function fuzzySearchTasks(tasks: Task[], query: string): Task[] {
  if (!query.trim()) return tasks
  const fuse = getTaskFuse(tasks)
  return fuse.search(query).map((result) => result.item)
}

/**
 * Fuzzy search platforms. Returns matched platforms ordered by relevance (best first).
 * For empty queries, returns all platforms (unfiltered).
 */
export function fuzzySearchPlatforms(platforms: Platform[], query: string): Platform[] {
  if (!query.trim()) return platforms
  const fuse = getPlatformFuse(platforms)
  return fuse.search(query).map((result) => result.item)
}

/** Reset caches (for testing) */
export function _resetFuseCache(): void {
  taskFuseCache = null
  platformFuseCache = null
}
