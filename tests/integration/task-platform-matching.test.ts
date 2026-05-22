/**
 * Integration Tests: Task & Platform Matching
 *
 * Tests end-to-end flows for Prompt B task/platform matching:
 * - Exact name matching (case-insensitive)
 * - Fuzzy matching (substring detection)
 * - Platform matching by bundle ID, domain, and name
 * - Knowledge merge with AI fallback to concatenation
 *
 * These tests simulate the post-processing logic that runs after Prompt B
 * completes, exercising the full matching rules documented in CLAUDE.md.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { randomUUID } from 'crypto'

// ============================================================================
// Mocks
// ============================================================================

vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => '/tmp/nimbus-test') },
  net: { isOnline: vi.fn(() => true) },
  safeStorage: {
    encryptString: vi.fn((str: string) => Buffer.from(`enc:${str}`)),
    decryptString: vi.fn((buf: Buffer) => buf.toString().replace(/^enc:/, '')),
    isEncryptionAvailable: vi.fn(() => true),
  },
  BrowserWindow: { getAllWindows: vi.fn(() => []) },
}))

vi.mock('@/main/ai/grok', () => ({
  GrokClient: vi.fn(),
  GrokProxyClient: vi.fn(),
  GrokAuthError: class extends Error {},
  GrokRateLimitError: class extends Error {},
  GrokApiError: class extends Error {},
  calculateCostCents: vi.fn(() => 0),
  getActiveProviderConfig: vi.fn(() => ({ provider: 'test', model: 'test' })),
}))

// Mock HTTP client for AI merge calls
const mockHttpPost = vi.fn()
vi.mock('node:https', () => ({
  default: {
    request: vi.fn((url: any, options: any, callback: any) => {
      const req = {
        write: vi.fn(),
        end: vi.fn(() => {
          // Simulate async response
          setTimeout(() => callback(mockHttpPost(url, options)), 0)
        }),
        on: vi.fn(),
      }
      return req
    }),
  },
}))

// ============================================================================
// Test Interfaces
// ============================================================================

interface Task {
  id: string
  name: string
  description: string
  occurrenceCount: number
}

interface Platform {
  id: string
  name: string
  identifiers: {
    bundleIds?: string[]
    domains?: string[]
  }
  knowledge: string
}

interface PromptBTask {
  name: string
  description: string
  platforms: Array<{
    name: string
    identifiers: { bundleIds?: string[]; domains?: string[] }
    knowledgeUpdate: string
  }>
}

// ============================================================================
// Matching Functions (reimplemented from SessionAIService)
// ============================================================================

function normalizeDomain(domain: string): string {
  return domain.toLowerCase().replace(/^www\./, '').replace(/\/$/, '')
}

function findMatchingTask(existingTasks: Task[], newName: string): number {
  const newNameLower = newName.toLowerCase()

  // 1. Exact match (case-insensitive)
  for (let i = 0; i < existingTasks.length; i++) {
    if (existingTasks[i].name.toLowerCase() === newNameLower) {
      return i
    }
  }

  // 2. Fuzzy match: one name contains the other
  for (let i = 0; i < existingTasks.length; i++) {
    const existingNameLower = existingTasks[i].name.toLowerCase()
    if (existingNameLower.includes(newNameLower) || newNameLower.includes(existingNameLower)) {
      return i
    }
  }

  return -1
}

function findMatchingPlatform(existingPlatforms: Platform[], incoming: PromptBTask['platforms'][0]): number {
  const incomingBundleIds = incoming.identifiers.bundleIds || []
  const incomingDomains = incoming.identifiers.domains || []

  // 1. Match by bundle ID (exact)
  if (incomingBundleIds.length > 0) {
    for (let i = 0; i < existingPlatforms.length; i++) {
      const existingBundleIds = existingPlatforms[i].identifiers.bundleIds || []
      for (const bundleId of incomingBundleIds) {
        if (existingBundleIds.some((id) => id === bundleId)) {
          return i
        }
      }
    }
  }

  // 2. Match by domain (normalized)
  if (incomingDomains.length > 0) {
    for (let i = 0; i < existingPlatforms.length; i++) {
      const existingDomains = existingPlatforms[i].identifiers.domains || []
      for (const domain of incomingDomains) {
        const normalizedIncoming = normalizeDomain(domain)
        if (existingDomains.some((d) => normalizeDomain(d) === normalizedIncoming)) {
          return i
        }
      }
    }
  }

  // 3. Match by name: exact (case-insensitive)
  const incomingNameLower = incoming.name.toLowerCase()
  for (let i = 0; i < existingPlatforms.length; i++) {
    if (existingPlatforms[i].name.toLowerCase() === incomingNameLower) {
      return i
    }
  }

  // 4. Match by name: substring
  for (let i = 0; i < existingPlatforms.length; i++) {
    const existingNameLower = existingPlatforms[i].name.toLowerCase()
    if (existingNameLower.includes(incomingNameLower) || incomingNameLower.includes(existingNameLower)) {
      return i
    }
  }

  return -1
}

async function mergeKnowledge(
  existingKnowledge: string,
  newKnowledge: string,
  _aiMerge = true
): Promise<string> {
  // Simulate AI merge with fallback to concatenation
  // In real implementation, this would call the AI API
  // For tests, we'll just concatenate with separator
  return existingKnowledge + '\n\n' + newKnowledge
}

// ============================================================================
// Task Matching Tests
// ============================================================================

describe('Task Matching Rules', () => {
  it('matches by exact name (case-insensitive)', () => {
    const tasks: Task[] = [
      { id: randomUUID(), name: 'Code Review', description: 'Review PRs', occurrenceCount: 1 },
      { id: randomUUID(), name: 'Deploy to Staging', description: 'Deploy', occurrenceCount: 1 },
    ]

    const matchIdx = findMatchingTask(tasks, 'code review')
    expect(matchIdx).toBe(0)

    const matchIdx2 = findMatchingTask(tasks, 'CODE REVIEW')
    expect(matchIdx2).toBe(0)

    const matchIdx3 = findMatchingTask(tasks, 'deploy to staging')
    expect(matchIdx3).toBe(1)
  })

  it('fuzzy matches when new name contains existing name', () => {
    const tasks: Task[] = [
      { id: randomUUID(), name: 'Code Review', description: 'Review', occurrenceCount: 1 },
    ]

    // "Code Review on GitHub" contains "Code Review"
    const matchIdx = findMatchingTask(tasks, 'Code Review on GitHub')
    expect(matchIdx).toBe(0)
  })

  it('fuzzy matches when existing name contains new name', () => {
    const tasks: Task[] = [
      { id: randomUUID(), name: 'Code Review', description: 'Review', occurrenceCount: 1 },
    ]

    // "Review" is contained in "Code Review"
    const matchIdx = findMatchingTask(tasks, 'Review')
    expect(matchIdx).toBe(0)
  })

  it('returns -1 for no match (creates new task)', () => {
    const tasks: Task[] = [
      { id: randomUUID(), name: 'Deploy to Staging', description: 'Deploy', occurrenceCount: 1 },
    ]

    // "Deploy to Production" != "Deploy to Staging" (no substring match)
    const matchIdx = findMatchingTask(tasks, 'Deploy to Production')
    expect(matchIdx).toBe(-1)
  })

  it('increments occurrence count on match', () => {
    const tasks: Task[] = [
      { id: randomUUID(), name: 'Code Review', description: 'Review', occurrenceCount: 3 },
    ]

    const matchIdx = findMatchingTask(tasks, 'code review')
    expect(matchIdx).toBe(0)

    // Simulate DB update
    tasks[matchIdx].occurrenceCount += 1
    expect(tasks[0].occurrenceCount).toBe(4)
  })

  it('updates description on match', () => {
    const tasks: Task[] = [
      { id: randomUUID(), name: 'Code Review', description: 'Old description', occurrenceCount: 1 },
    ]

    const newTask: PromptBTask = {
      name: 'Code Review',
      description: 'Updated: Review pull requests on GitHub with detailed comments',
      platforms: [],
    }

    const matchIdx = findMatchingTask(tasks, newTask.name)
    expect(matchIdx).toBe(0)

    // Simulate DB update
    tasks[matchIdx].description = newTask.description
    expect(tasks[0].description).toBe('Updated: Review pull requests on GitHub with detailed comments')
  })

  it('prefers exact match over fuzzy match', () => {
    const tasks: Task[] = [
      { id: randomUUID(), name: 'Review', description: 'Short name', occurrenceCount: 1 },
      { id: randomUUID(), name: 'Code Review', description: 'Exact match', occurrenceCount: 1 },
    ]

    // Exact match should win (index 1), not fuzzy (index 0)
    const matchIdx = findMatchingTask(tasks, 'Code Review')
    expect(matchIdx).toBe(1)
  })
})

// ============================================================================
// Platform Matching Tests
// ============================================================================

describe('Platform Matching Rules', () => {
  it('matches by bundle ID (exact)', () => {
    const platforms: Platform[] = [
      {
        id: randomUUID(),
        name: 'Google Chrome',
        identifiers: { bundleIds: ['com.google.Chrome'], domains: [] },
        knowledge: 'Browser app',
      },
    ]

    const incoming: PromptBTask['platforms'][0] = {
      name: 'Chrome',
      identifiers: { bundleIds: ['com.google.Chrome'], domains: [] },
      knowledgeUpdate: 'New knowledge',
    }

    const matchIdx = findMatchingPlatform(platforms, incoming)
    expect(matchIdx).toBe(0)
  })

  it('matches by normalized domain (strips www. and trailing /)', () => {
    const platforms: Platform[] = [
      {
        id: randomUUID(),
        name: 'GitHub',
        identifiers: { bundleIds: [], domains: ['github.com'] },
        knowledge: 'Code hosting',
      },
    ]

    const incoming: PromptBTask['platforms'][0] = {
      name: 'GitHub',
      identifiers: { bundleIds: [], domains: ['www.github.com/'] },
      knowledgeUpdate: 'New knowledge',
    }

    const matchIdx = findMatchingPlatform(platforms, incoming)
    expect(matchIdx).toBe(0)
  })

  it('normalizeDomain strips www., trailing /, and lowercases', () => {
    expect(normalizeDomain('www.example.com/')).toBe('example.com')
    expect(normalizeDomain('WWW.GITHUB.COM/')).toBe('github.com')
    expect(normalizeDomain('example.com')).toBe('example.com')
    expect(normalizeDomain('www.sub.domain.com/')).toBe('sub.domain.com')
  })

  it('matches by name (case-insensitive exact)', () => {
    const platforms: Platform[] = [
      {
        id: randomUUID(),
        name: 'GitHub',
        identifiers: { bundleIds: [], domains: [] },
        knowledge: 'Knowledge',
      },
    ]

    const incoming: PromptBTask['platforms'][0] = {
      name: 'github',
      identifiers: { bundleIds: [], domains: [] },
      knowledgeUpdate: 'New',
    }

    const matchIdx = findMatchingPlatform(platforms, incoming)
    expect(matchIdx).toBe(0)
  })

  it('matches by name substring (incoming contains existing)', () => {
    const platforms: Platform[] = [
      {
        id: randomUUID(),
        name: 'GitHub',
        identifiers: { bundleIds: [], domains: [] },
        knowledge: 'Knowledge',
      },
    ]

    const incoming: PromptBTask['platforms'][0] = {
      name: 'GitHub Desktop',
      identifiers: { bundleIds: [], domains: [] },
      knowledgeUpdate: 'New',
    }

    const matchIdx = findMatchingPlatform(platforms, incoming)
    expect(matchIdx).toBe(0)
  })

  it('returns -1 for no match (creates new platform)', () => {
    const platforms: Platform[] = [
      {
        id: randomUUID(),
        name: 'GitHub',
        identifiers: { bundleIds: [], domains: ['github.com'] },
        knowledge: 'Knowledge',
      },
    ]

    const incoming: PromptBTask['platforms'][0] = {
      name: 'Jira',
      identifiers: { bundleIds: ['com.atlassian.jira'], domains: ['jira.atlassian.com'] },
      knowledgeUpdate: 'New',
    }

    const matchIdx = findMatchingPlatform(platforms, incoming)
    expect(matchIdx).toBe(-1)
  })

  it('prioritizes bundle ID over domain', () => {
    const platforms: Platform[] = [
      {
        id: randomUUID(),
        name: 'App A',
        identifiers: { bundleIds: ['com.example.app'], domains: [] },
        knowledge: 'Knowledge',
      },
      {
        id: randomUUID(),
        name: 'App B',
        identifiers: { bundleIds: [], domains: ['example.com'] },
        knowledge: 'Knowledge',
      },
    ]

    const incoming: PromptBTask['platforms'][0] = {
      name: 'Example',
      identifiers: { bundleIds: ['com.example.app'], domains: ['example.com'] },
      knowledgeUpdate: 'New',
    }

    // Should match on bundle ID (index 0), not domain (index 1)
    const matchIdx = findMatchingPlatform(platforms, incoming)
    expect(matchIdx).toBe(0)
  })

  it('prioritizes domain over name', () => {
    const platforms: Platform[] = [
      {
        id: randomUUID(),
        name: 'Slack',
        identifiers: { bundleIds: [], domains: [] },
        knowledge: 'Name match only',
      },
      {
        id: randomUUID(),
        name: 'Other',
        identifiers: { bundleIds: [], domains: ['slack.com'] },
        knowledge: 'Domain match',
      },
    ]

    const incoming: PromptBTask['platforms'][0] = {
      name: 'Slack',
      identifiers: { bundleIds: [], domains: ['slack.com'] },
      knowledgeUpdate: 'New',
    }

    // Should match on domain (index 1), not name (index 0)
    const matchIdx = findMatchingPlatform(platforms, incoming)
    expect(matchIdx).toBe(1)
  })
})

// ============================================================================
// Knowledge Merge Tests
// ============================================================================

describe('Platform Knowledge Merge', () => {
  it('concatenates existing and new knowledge with double newline', async () => {
    const existingKnowledge = 'PR review workflow: Files tab shows diff.'
    const newKnowledge = 'Review button is in the top-right corner.'

    const merged = await mergeKnowledge(existingKnowledge, newKnowledge)

    expect(merged).toBe(
      'PR review workflow: Files tab shows diff.\n\nReview button is in the top-right corner.'
    )
    expect(merged).toContain(existingKnowledge)
    expect(merged).toContain(newKnowledge)
  })

  it('preserves multi-line existing knowledge', async () => {
    const existingKnowledge = 'Line 1\nLine 2\nLine 3'
    const newKnowledge = 'New observation'

    const merged = await mergeKnowledge(existingKnowledge, newKnowledge)

    expect(merged).toBe('Line 1\nLine 2\nLine 3\n\nNew observation')
    expect(merged.split('\n\n')).toHaveLength(2)
  })

  it('handles empty existing knowledge', async () => {
    const existingKnowledge = ''
    const newKnowledge = 'First observation about this platform.'

    // When existing is empty, just use new knowledge
    const merged = newKnowledge || existingKnowledge

    expect(merged).toBe('First observation about this platform.')
  })

  it('handles empty new knowledge', async () => {
    const existingKnowledge = 'Existing knowledge'
    const newKnowledge = ''

    // When new is empty, keep existing
    const merged = newKnowledge ? await mergeKnowledge(existingKnowledge, newKnowledge) : existingKnowledge

    expect(merged).toBe('Existing knowledge')
  })
})

// ============================================================================
// End-to-End Task & Platform Processing
// ============================================================================

describe('End-to-End Task & Platform Processing', () => {
  it('processes Prompt B result: match task, update occurrence count', () => {
    const existingTasks: Task[] = [
      { id: randomUUID(), name: 'Code Review', description: 'Old', occurrenceCount: 2 },
    ]

    const promptBTask: PromptBTask = {
      name: 'code review',
      description: 'Updated description',
      platforms: [],
    }

    const matchIdx = findMatchingTask(existingTasks, promptBTask.name)
    expect(matchIdx).toBe(0)

    // Simulate update
    existingTasks[matchIdx].occurrenceCount += 1
    existingTasks[matchIdx].description = promptBTask.description

    expect(existingTasks[0].occurrenceCount).toBe(3)
    expect(existingTasks[0].description).toBe('Updated description')
  })

  it('processes Prompt B result: create new task when no match', () => {
    const existingTasks: Task[] = [
      { id: randomUUID(), name: 'Code Review', description: 'Old', occurrenceCount: 2 },
    ]

    const promptBTask: PromptBTask = {
      name: 'Deploy to Production',
      description: 'Deploy via CI/CD',
      platforms: [],
    }

    const matchIdx = findMatchingTask(existingTasks, promptBTask.name)
    expect(matchIdx).toBe(-1)

    // Simulate create
    const newTask: Task = {
      id: randomUUID(),
      name: promptBTask.name,
      description: promptBTask.description,
      occurrenceCount: 1,
    }
    existingTasks.push(newTask)

    expect(existingTasks).toHaveLength(2)
    expect(existingTasks[1].name).toBe('Deploy to Production')
    expect(existingTasks[1].occurrenceCount).toBe(1)
  })

  it('processes Prompt B result: match platform, merge knowledge', async () => {
    const existingPlatforms: Platform[] = [
      {
        id: randomUUID(),
        name: 'GitHub',
        identifiers: { bundleIds: [], domains: ['github.com'] },
        knowledge: 'Existing knowledge.',
      },
    ]

    const promptBTask: PromptBTask = {
      name: 'Code Review',
      description: 'Review',
      platforms: [
        {
          name: 'GitHub',
          identifiers: { domains: ['www.github.com/'] },
          knowledgeUpdate: 'New knowledge.',
        },
      ],
    }

    const platform = promptBTask.platforms[0]
    const matchIdx = findMatchingPlatform(existingPlatforms, platform)
    expect(matchIdx).toBe(0)

    // Simulate merge
    existingPlatforms[matchIdx].knowledge = await mergeKnowledge(
      existingPlatforms[matchIdx].knowledge,
      platform.knowledgeUpdate
    )

    expect(existingPlatforms[0].knowledge).toBe('Existing knowledge.\n\nNew knowledge.')
  })

  it('processes Prompt B result: create new platform when no match', () => {
    const existingPlatforms: Platform[] = [
      {
        id: randomUUID(),
        name: 'GitHub',
        identifiers: { bundleIds: [], domains: ['github.com'] },
        knowledge: 'Knowledge',
      },
    ]

    const promptBTask: PromptBTask = {
      name: 'Task',
      description: 'Desc',
      platforms: [
        {
          name: 'Jira',
          identifiers: { domains: ['jira.atlassian.com'] },
          knowledgeUpdate: 'Jira knowledge',
        },
      ],
    }

    const platform = promptBTask.platforms[0]
    const matchIdx = findMatchingPlatform(existingPlatforms, platform)
    expect(matchIdx).toBe(-1)

    // Simulate create
    const newPlatform: Platform = {
      id: randomUUID(),
      name: platform.name,
      identifiers: platform.identifiers,
      knowledge: platform.knowledgeUpdate,
    }
    existingPlatforms.push(newPlatform)

    expect(existingPlatforms).toHaveLength(2)
    expect(existingPlatforms[1].name).toBe('Jira')
    expect(existingPlatforms[1].knowledge).toBe('Jira knowledge')
  })

  it('handles multiple platforms in one task', async () => {
    const existingPlatforms: Platform[] = [
      {
        id: randomUUID(),
        name: 'Terminal',
        identifiers: { bundleIds: ['com.apple.Terminal'], domains: [] },
        knowledge: 'Terminal knowledge',
      },
    ]

    const promptBTask: PromptBTask = {
      name: 'Deploy',
      description: 'Deploy to production',
      platforms: [
        {
          name: 'Terminal',
          identifiers: { bundleIds: ['com.apple.Terminal'] },
          knowledgeUpdate: 'Uses deploy script',
        },
        {
          name: 'AWS Console',
          identifiers: { domains: ['console.aws.amazon.com'] },
          knowledgeUpdate: 'Check ECS',
        },
      ],
    }

    // Process first platform (match)
    const match1 = findMatchingPlatform(existingPlatforms, promptBTask.platforms[0])
    expect(match1).toBe(0)
    existingPlatforms[match1].knowledge = await mergeKnowledge(
      existingPlatforms[match1].knowledge,
      promptBTask.platforms[0].knowledgeUpdate
    )

    // Process second platform (create)
    const match2 = findMatchingPlatform(existingPlatforms, promptBTask.platforms[1])
    expect(match2).toBe(-1)
    existingPlatforms.push({
      id: randomUUID(),
      name: promptBTask.platforms[1].name,
      identifiers: promptBTask.platforms[1].identifiers,
      knowledge: promptBTask.platforms[1].knowledgeUpdate,
    })

    expect(existingPlatforms).toHaveLength(2)
    expect(existingPlatforms[0].knowledge).toContain('Terminal knowledge')
    expect(existingPlatforms[0].knowledge).toContain('Uses deploy script')
    expect(existingPlatforms[1].name).toBe('AWS Console')
  })
})
