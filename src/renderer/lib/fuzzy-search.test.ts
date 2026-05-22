import { describe, it, expect, beforeEach } from 'vitest'
import {
  fuzzySearchTasks,
  fuzzySearchPlatforms,
  _resetFuseCache,
} from './fuzzy-search'
import type { Task, Platform } from '../../shared/types'

const mockTask = (overrides: Partial<Task> = {}): Task => ({
  id: 'task-1',
  user_id: 'user-1',
  name: 'Deploy Application',
  description: 'Deploy the application to production using CI/CD pipeline',
  first_seen_at: Date.now() - 86400000,
  last_seen_at: Date.now(),
  occurrence_count: 5,
  platforms: ['VS Code', 'Terminal', 'GitHub'],
  confidence: 0.9,
  user_verified: false,
  ...overrides,
})

const mockPlatform = (overrides: Partial<Platform> = {}): Platform => ({
  id: 'plat-1',
  user_id: 'user-1',
  name: 'GitHub',
  type: 'website',
  identifiers: { domains: ['github.com'], bundleIds: [] },
  knowledge: 'Repository hosting platform for version control.',
  first_seen_at: Date.now() - 86400000,
  last_seen_at: Date.now(),
  workflow_count: 10,
  ...overrides,
})

describe('fuzzySearchTasks', () => {
  beforeEach(() => _resetFuseCache())

  it('returns all tasks for empty query', () => {
    const tasks = [mockTask(), mockTask({ id: 'task-2', name: 'Code Review' })]
    expect(fuzzySearchTasks(tasks, '')).toHaveLength(2)
  })

  it('returns all tasks for whitespace-only query', () => {
    const tasks = [mockTask()]
    expect(fuzzySearchTasks(tasks, '   ')).toHaveLength(1)
  })

  it('matches by task name', () => {
    const tasks = [
      mockTask({ id: '1', name: 'Deploy Application' }),
      mockTask({ id: '2', name: 'Code Review' }),
    ]
    const results = fuzzySearchTasks(tasks, 'deploy')
    expect(results).toHaveLength(1)
    expect(results[0].id).toBe('1')
  })

  it('matches by description', () => {
    const tasks = [
      mockTask({ id: '1', name: 'Build App', description: 'Run the CI/CD pipeline' }),
      mockTask({ id: '2', name: 'Write Docs', description: 'Update README file' }),
    ]
    const results = fuzzySearchTasks(tasks, 'pipeline')
    expect(results).toHaveLength(1)
    expect(results[0].id).toBe('1')
  })

  it('matches by platform name', () => {
    const tasks = [
      mockTask({ id: '1', name: 'Build', platforms: ['Terminal', 'Docker'] }),
      mockTask({ id: '2', name: 'Design', platforms: ['Figma'] }),
    ]
    const results = fuzzySearchTasks(tasks, 'docker')
    expect(results).toHaveLength(1)
    expect(results[0].id).toBe('1')
  })

  it('handles typos via fuzzy matching', () => {
    const tasks = [mockTask({ id: '1', name: 'Deploy Application' })]
    const results = fuzzySearchTasks(tasks, 'deplyo')
    expect(results).toHaveLength(1)
    expect(results[0].id).toBe('1')
  })

  it('ranks name matches higher than description matches', () => {
    const tasks = [
      mockTask({ id: '1', name: 'Something Else', description: 'Deploy to production' }),
      mockTask({ id: '2', name: 'Deploy Application', description: 'Something else' }),
    ]
    const results = fuzzySearchTasks(tasks, 'deploy')
    expect(results[0].id).toBe('2')
  })

  it('returns empty array when nothing matches', () => {
    const tasks = [mockTask({ name: 'Deploy Application' })]
    const results = fuzzySearchTasks(tasks, 'zzzznothing')
    expect(results).toHaveLength(0)
  })
})

describe('fuzzySearchPlatforms', () => {
  beforeEach(() => _resetFuseCache())

  it('returns all platforms for empty query', () => {
    const platforms = [mockPlatform(), mockPlatform({ id: 'plat-2', name: 'VS Code' })]
    expect(fuzzySearchPlatforms(platforms, '')).toHaveLength(2)
  })

  it('matches by platform name', () => {
    const platforms = [
      mockPlatform({ id: '1', name: 'GitHub' }),
      mockPlatform({ id: '2', name: 'VS Code' }),
    ]
    const results = fuzzySearchPlatforms(platforms, 'github')
    expect(results).toHaveLength(1)
    expect(results[0].id).toBe('1')
  })

  it('matches by knowledge text', () => {
    const platforms = [
      mockPlatform({ id: '1', name: 'Slack', knowledge: 'Team messaging and communication' }),
      mockPlatform({ id: '2', name: 'GitHub', knowledge: 'Code repository hosting' }),
    ]
    const results = fuzzySearchPlatforms(platforms, 'messaging')
    expect(results).toHaveLength(1)
    expect(results[0].id).toBe('1')
  })

  it('matches by domain identifier', () => {
    const platforms = [
      mockPlatform({ id: '1', name: 'GitHub', identifiers: { domains: ['github.com'] } }),
      mockPlatform({ id: '2', name: 'Figma', identifiers: { domains: ['figma.com'] } }),
    ]
    const results = fuzzySearchPlatforms(platforms, 'figma.com')
    expect(results).toHaveLength(1)
    expect(results[0].id).toBe('2')
  })

  it('matches by bundle ID identifier', () => {
    const platforms = [
      mockPlatform({
        id: '1',
        name: 'VS Code',
        identifiers: { bundleIds: ['com.microsoft.VSCode'] },
      }),
      mockPlatform({
        id: '2',
        name: 'Slack',
        identifiers: { bundleIds: ['com.slack.Slack'] },
      }),
    ]
    const results = fuzzySearchPlatforms(platforms, 'com.microsoft')
    expect(results).toHaveLength(1)
    expect(results[0].id).toBe('1')
  })

  it('handles typos via fuzzy matching', () => {
    const platforms = [mockPlatform({ id: '1', name: 'GitHub' })]
    const results = fuzzySearchPlatforms(platforms, 'gihutb')
    expect(results).toHaveLength(1)
  })

  it('returns empty array when nothing matches', () => {
    const platforms = [mockPlatform({ name: 'GitHub' })]
    const results = fuzzySearchPlatforms(platforms, 'zzzznothing')
    expect(results).toHaveLength(0)
  })
})

describe('index caching', () => {
  beforeEach(() => _resetFuseCache())

  it('reuses cached Fuse instance for same data reference', () => {
    const tasks = [mockTask()]
    const r1 = fuzzySearchTasks(tasks, 'deploy')
    const r2 = fuzzySearchTasks(tasks, 'deploy')
    expect(r1).toEqual(r2)
  })

  it('rebuilds index when data reference changes', () => {
    const tasks1 = [mockTask({ id: '1', name: 'Deploy' })]
    const tasks2 = [mockTask({ id: '2', name: 'Review' })]

    const r1 = fuzzySearchTasks(tasks1, 'deploy')
    expect(r1).toHaveLength(1)
    expect(r1[0].id).toBe('1')

    const r2 = fuzzySearchTasks(tasks2, 'review')
    expect(r2).toHaveLength(1)
    expect(r2[0].id).toBe('2')
  })
})
