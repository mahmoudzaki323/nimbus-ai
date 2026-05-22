/**
 * Integration Tests: Prompt B Post-Processing
 *
 * Tests the Prompt B response parsing, task matching rules, platform matching
 * rules, and knowledge merge fallback logic. Since the matching logic lives
 * in private methods of SessionAIService (which depends on Electron and SQLite),
 * the matching functions are reimplemented here to verify the rules independently.
 */

import { describe, it, expect, vi } from 'vitest'

// ============================================================================
// Mocks — must appear before any source imports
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

import { parsePromptBResponse } from '@/main/ai/prompts'
import {
  createPromptBResponse,
  createPromptBTask,
  createPromptBResponseJson,
} from './setup'

// ============================================================================
// Reimplemented Matching Functions (mirrors SessionAIService private methods)
// ============================================================================

/**
 * Normalize a domain for comparison.
 * Strips `www.` prefix, trailing `/`, and lowercases.
 */
function normalizeDomain(domain: string): string {
  return domain.toLowerCase().replace(/^www\./, '').replace(/\/$/, '')
}

/**
 * Find a matching task by name similarity.
 * Returns the index of the matching task, or -1 if no match.
 *
 * Matching order:
 *   1. Exact name match (case-insensitive)
 *   2. Fuzzy match: one name contains the other (substring)
 */
function findMatchingTask(
  existingTasks: Array<{ name: string }>,
  newName: string
): number {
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

/**
 * Find a matching platform from existing platforms.
 * Returns the index of the matching platform, or -1 if no match.
 *
 * Matching order:
 *   1. Bundle ID exact match
 *   2. Domain match (normalized)
 *   3. Name match: exact (case-insensitive), then substring
 */
function findMatchingPlatform(
  existingPlatforms: Array<{
    name: string
    identifiers: { bundleIds?: string[]; bundle_ids?: string[]; domains?: string[] }
  }>,
  incoming: {
    name: string
    identifiers: { bundleIds?: string[]; bundle_ids?: string[]; domains?: string[] }
  }
): number {
  const incomingBundleIds = incoming.identifiers.bundleIds || incoming.identifiers.bundle_ids || []
  const incomingDomains = incoming.identifiers.domains || []

  // 1. Match by bundle ID (exact)
  if (incomingBundleIds.length > 0) {
    for (let i = 0; i < existingPlatforms.length; i++) {
      const existingBundleIds =
        existingPlatforms[i].identifiers.bundleIds ||
        existingPlatforms[i].identifiers.bundle_ids ||
        []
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

// ============================================================================
// Helpers — build snake_case JSON the way the AI actually responds
// ============================================================================

/**
 * Build a raw Prompt B JSON string using snake_case keys, matching
 * the format that the AI model produces. This exercises the parser's
 * snake_case-to-camelCase mapping.
 */
function buildSnakeCasePromptBJson(overrides: Record<string, unknown> = {}): string {
  const base = {
    summary: 'User performed code review on GitHub and deployed changes.',
    tasks: [
      {
        name: 'Code Review',
        description: 'Reviewing pull request changes on GitHub',
        confidence: 0.9,
        start_position: 1,
        end_position: 10,
        context: {
          specific_goal: 'Review and approve PR #42',
          inputs: ['PR notification email'],
          outcome: 'PR approved and merged',
        },
        steps: [
          { position: 1, capture_position: 1, description: 'Opened GitHub PR page' },
          { position: 2, capture_position: 3, description: 'Reviewed diff in Files tab' },
          { position: 3, capture_position: 8, description: 'Left approval comment' },
        ],
        platforms: [
          {
            name: 'GitHub',
            type: 'web',
            identifiers: { domains: ['github.com'] },
            knowledge_update:
              'PR review workflow: Files tab shows diff, Review button in top-right.',
          },
        ],
      },
    ],
    ...overrides,
  }
  return JSON.stringify(base)
}

// ============================================================================
// Test Suites
// ============================================================================

describe('Prompt B Response Parsing', () => {
  it('parses a valid full response with summary and tasks array', () => {
    const raw = buildSnakeCasePromptBJson()
    const result = parsePromptBResponse(raw)

    expect(result.summary).toBe(
      'User performed code review on GitHub and deployed changes.'
    )
    expect(result.tasks).toHaveLength(1)

    const task = result.tasks[0]
    expect(task.name).toBe('Code Review')
    expect(task.description).toBe('Reviewing pull request changes on GitHub')
    expect(task.confidence).toBe(0.9)
    expect(task.startPosition).toBe(1)
    expect(task.endPosition).toBe(10)

    // Context
    expect(task.context.specificGoal).toBe('Review and approve PR #42')
    expect(task.context.inputs).toEqual(['PR notification email'])
    expect(task.context.outcome).toBe('PR approved and merged')

    // Steps
    expect(task.steps).toHaveLength(3)
    expect(task.steps[0]).toEqual({
      position: 1,
      capturePosition: 1,
      description: 'Opened GitHub PR page',
    })
    expect(task.steps[2].capturePosition).toBe(8)

    // Platforms
    expect(task.platforms).toHaveLength(1)
    expect(task.platforms[0].name).toBe('GitHub')
    expect(task.platforms[0].type).toBe('web')
    expect(task.platforms[0].identifiers).toEqual({ domains: ['github.com'] })
    expect(task.platforms[0].knowledgeUpdate).toBe(
      'PR review workflow: Files tab shows diff, Review button in top-right.'
    )
  })

  it('returns empty fallback for invalid JSON', () => {
    const result = parsePromptBResponse('this is not valid json {{{')

    expect(result.summary).toBe('')
    expect(result.tasks).toEqual([])
  })

  it('returns summary with empty tasks when tasks field is missing', () => {
    const raw = JSON.stringify({ summary: 'Session completed' })
    const result = parsePromptBResponse(raw)

    expect(result.summary).toBe('Session completed')
    expect(result.tasks).toEqual([])
  })

  it('parses tasks with all nested fields including multiple steps and platforms', () => {
    const raw = buildSnakeCasePromptBJson({
      tasks: [
        {
          name: 'Deploy to Production',
          description: 'Full deployment pipeline from staging to production',
          confidence: 0.95,
          start_position: 11,
          end_position: 25,
          context: {
            specific_goal: 'Deploy v2.1.0 to production',
            inputs: ['staging-verified tag', 'changelog'],
            outcome: 'Successful prod deployment',
          },
          steps: [
            { position: 1, capture_position: 11, description: 'Opened terminal' },
            { position: 2, capture_position: 15, description: 'Ran deploy script' },
            { position: 3, capture_position: 20, description: 'Verified health checks' },
            { position: 4, capture_position: 25, description: 'Confirmed deployment' },
          ],
          platforms: [
            {
              name: 'Terminal',
              type: 'app',
              identifiers: { bundleIds: ['com.apple.Terminal'] },
              knowledge_update: 'Uses zsh with custom deploy aliases.',
            },
            {
              name: 'AWS Console',
              type: 'web',
              identifiers: { domains: ['console.aws.amazon.com'] },
              knowledge_update: 'ECS cluster view for production services.',
            },
          ],
        },
      ],
    })

    const result = parsePromptBResponse(raw)
    const task = result.tasks[0]

    expect(task.name).toBe('Deploy to Production')
    expect(task.confidence).toBe(0.95)
    expect(task.startPosition).toBe(11)
    expect(task.endPosition).toBe(25)
    expect(task.context.inputs).toEqual(['staging-verified tag', 'changelog'])
    expect(task.steps).toHaveLength(4)
    expect(task.platforms).toHaveLength(2)
    expect(task.platforms[1].name).toBe('AWS Console')
  })

  it('handles JSON wrapped in markdown code blocks', () => {
    const json = buildSnakeCasePromptBJson({ summary: 'Markdown wrapped' })
    const raw = '```json\n' + json + '\n```'
    const result = parsePromptBResponse(raw)

    expect(result.summary).toBe('Markdown wrapped')
    expect(result.tasks).toHaveLength(1)
  })

  it('uses factory helpers (createPromptBResponseJson) correctly', () => {
    const raw = createPromptBResponseJson()
    const result = parsePromptBResponse(raw)

    // The factory uses camelCase keys, but the parser handles both
    expect(result.summary).toBe(
      'User performed code review on GitHub, then deployed changes via terminal.'
    )
    expect(result.tasks).toHaveLength(1)
    expect(result.tasks[0].name).toBe('Code Review')
  })

  it('clamps confidence to [0, 1] range', () => {
    const raw = JSON.stringify({
      summary: 'test',
      tasks: [
        {
          name: 'Over-confident task',
          description: 'desc',
          confidence: 1.5,
          start_position: 1,
          end_position: 5,
          context: {},
          steps: [],
          platforms: [],
        },
      ],
    })
    const result = parsePromptBResponse(raw)
    expect(result.tasks[0].confidence).toBe(1)
  })

  it('defaults missing fields to safe values', () => {
    const raw = JSON.stringify({
      summary: 'minimal',
      tasks: [{}],
    })
    const result = parsePromptBResponse(raw)
    const task = result.tasks[0]

    expect(task.name).toBe('')
    expect(task.description).toBe('')
    expect(task.confidence).toBe(0)
    expect(task.startPosition).toBe(0)
    expect(task.endPosition).toBe(0)
    expect(task.context).toEqual({ specificGoal: '', inputs: [], outcome: '' })
    expect(task.steps).toEqual([])
    expect(task.platforms).toEqual([])
  })
})

// ============================================================================
// Task Matching Rules
// ============================================================================

describe('Task Matching Rules', () => {
  const existingTasks = [
    { name: 'Code Review' },
    { name: 'Deploy to Staging' },
    { name: 'Write Unit Tests' },
  ]

  it('matches by exact name (case-insensitive)', () => {
    const idx = findMatchingTask(existingTasks, 'code review')
    expect(idx).toBe(0)
  })

  it('matches by exact name regardless of casing', () => {
    expect(findMatchingTask(existingTasks, 'CODE REVIEW')).toBe(0)
    expect(findMatchingTask(existingTasks, 'Code Review')).toBe(0)
    expect(findMatchingTask(existingTasks, 'deploy to staging')).toBe(1)
    expect(findMatchingTask(existingTasks, 'WRITE UNIT TESTS')).toBe(2)
  })

  it('fuzzy matches when new name contains existing name', () => {
    // "Code Review on GitHub" contains "Code Review"
    const idx = findMatchingTask(existingTasks, 'Code Review on GitHub')
    expect(idx).toBe(0)
  })

  it('fuzzy matches when existing name contains new name', () => {
    // "Review" is contained in "Code Review" (the existing task name)
    // The existing task "Code Review" lowercased is "code review", which includes "review"
    const idx = findMatchingTask(existingTasks, 'Review')
    expect(idx).toBe(0)
  })

  it('returns -1 when no match is found (creates new task)', () => {
    const idx = findMatchingTask(existingTasks, 'Deploy to Production')
    // "Deploy to Production" does NOT contain "Deploy to Staging" and vice versa
    // Check: "deploy to staging".includes("deploy to production") => false
    // Check: "deploy to production".includes("deploy to staging") => false
    expect(idx).toBe(-1)
  })

  it('simulates occurrence count increment on match', () => {
    // Simulate the matching logic from SessionAIService.processPromptBResults:
    // - Match found => increment occurrence_count
    const tasks = [
      { name: 'Code Review', occurrenceCount: 3 },
      { name: 'Deployment', occurrenceCount: 1 },
    ]

    const newTaskName = 'code review'
    const matchIdx = findMatchingTask(tasks, newTaskName)

    expect(matchIdx).toBe(0)

    // Simulate the DB update: occurrence_count + 1
    if (matchIdx >= 0) {
      tasks[matchIdx].occurrenceCount += 1
    }

    expect(tasks[0].occurrenceCount).toBe(4)
  })

  it('prefers exact match over substring match', () => {
    // If there is both an exact and a substring match, exact wins because
    // the exact check runs first in the function.
    const platforms = [
      { name: 'Review' },       // substring match for "Code Review"
      { name: 'Code Review' },  // exact match for "Code Review"
    ]
    // Exact match for "Code Review" is at index 1
    const idx = findMatchingTask(platforms, 'Code Review')
    expect(idx).toBe(1)
  })
})

// ============================================================================
// Platform Matching Rules
// ============================================================================

describe('Platform Matching Rules', () => {
  const existingPlatforms = [
    {
      name: 'Google Chrome',
      identifiers: { bundleIds: ['com.google.Chrome'], domains: [] },
    },
    {
      name: 'GitHub',
      identifiers: { bundleIds: [], domains: ['github.com'] },
    },
    {
      name: 'VS Code',
      identifiers: { bundleIds: ['com.microsoft.VSCode'], domains: [] },
    },
  ]

  it('matches by bundle ID (exact)', () => {
    const idx = findMatchingPlatform(existingPlatforms, {
      name: 'Chrome Browser',
      identifiers: { bundleIds: ['com.google.Chrome'], domains: [] },
    })
    expect(idx).toBe(0)
  })

  it('matches by domain with normalization (strips www. and trailing /)', () => {
    const idx = findMatchingPlatform(existingPlatforms, {
      name: 'GitHub Website',
      identifiers: { bundleIds: [], domains: ['www.github.com/'] },
    })
    expect(idx).toBe(1)
  })

  it('normalizeDomain strips www. prefix and trailing slash and lowercases', () => {
    expect(normalizeDomain('www.example.com/')).toBe('example.com')
    expect(normalizeDomain('WWW.GITHUB.COM/')).toBe('github.com')
    expect(normalizeDomain('example.com')).toBe('example.com')
    expect(normalizeDomain('www.sub.domain.com/')).toBe('sub.domain.com')
  })

  it('matches by name (case-insensitive exact)', () => {
    const idx = findMatchingPlatform(existingPlatforms, {
      name: 'github',
      identifiers: { bundleIds: [], domains: [] },
    })
    expect(idx).toBe(1)
  })

  it('matches by name (substring): incoming contains existing', () => {
    // "GitHub Desktop" contains "GitHub"
    const idx = findMatchingPlatform(existingPlatforms, {
      name: 'GitHub Desktop',
      identifiers: { bundleIds: [], domains: [] },
    })
    expect(idx).toBe(1)
  })

  it('returns -1 when no match is found (creates new platform)', () => {
    const idx = findMatchingPlatform(existingPlatforms, {
      name: 'Jira',
      identifiers: { bundleIds: ['com.atlassian.jira'], domains: ['jira.atlassian.com'] },
    })
    expect(idx).toBe(-1)
  })

  it('prioritizes bundle ID match over domain match', () => {
    // Platform has both a bundle ID and a domain. An existing platform matches
    // on bundle ID at index 0 and a different one matches on domain at index 1.
    // Bundle ID match should win because it is checked first.
    const platforms = [
      {
        name: 'App A',
        identifiers: { bundleIds: ['com.example.app'], domains: ['other.com'] },
      },
      {
        name: 'App B',
        identifiers: { bundleIds: ['com.other.app'], domains: ['example.com'] },
      },
    ]

    const idx = findMatchingPlatform(platforms, {
      name: 'Example App',
      identifiers: { bundleIds: ['com.example.app'], domains: ['example.com'] },
    })
    // Should match on bundle ID first (index 0), not domain (index 1)
    expect(idx).toBe(0)
  })

  it('prioritizes domain match over name match', () => {
    const platforms = [
      {
        name: 'Slack',
        identifiers: { bundleIds: [], domains: [] },
      },
      {
        name: 'Other App',
        identifiers: { bundleIds: [], domains: ['slack.com'] },
      },
    ]

    const idx = findMatchingPlatform(platforms, {
      name: 'Slack',
      identifiers: { bundleIds: [], domains: ['slack.com'] },
    })
    // Should match on domain first (index 1), not name (index 0)
    expect(idx).toBe(1)
  })

  it('handles bundle_ids key (snake_case alternative)', () => {
    const platforms = [
      {
        name: 'Terminal',
        identifiers: { bundle_ids: ['com.apple.Terminal'], domains: [] },
      },
    ]

    const idx = findMatchingPlatform(platforms, {
      name: 'Terminal App',
      identifiers: { bundle_ids: ['com.apple.Terminal'], domains: [] },
    })
    expect(idx).toBe(0)
  })
})

// ============================================================================
// Platform Knowledge Merge Fallback
// ============================================================================

describe('Platform Knowledge Merge', () => {
  it('concatenation fallback joins existing and new knowledge with double newline', () => {
    // When the AI merge call fails, the fallback is:
    //   existingKnowledge + '\n\n' + newKnowledge
    const existingKnowledge = 'PR review workflow: Files tab shows diff.'
    const newKnowledge = 'Review button is in the top-right corner.'

    // Simulate the fallback from processPromptBPlatform
    const combined = existingKnowledge + '\n\n' + newKnowledge

    expect(combined).toBe(
      'PR review workflow: Files tab shows diff.\n\nReview button is in the top-right corner.'
    )
    expect(combined).toContain(existingKnowledge)
    expect(combined).toContain(newKnowledge)
  })

  it('fallback preserves multi-line existing knowledge', () => {
    const existingKnowledge = 'Line 1\nLine 2\nLine 3'
    const newKnowledge = 'New observation'

    const combined = existingKnowledge + '\n\n' + newKnowledge

    expect(combined).toBe('Line 1\nLine 2\nLine 3\n\nNew observation')
    // The separator is exactly two newlines between old and new
    expect(combined.split('\n\n')).toHaveLength(2)
  })

  it('when existing knowledge is empty, new knowledge is used directly', () => {
    // From processPromptBPlatform: if no existing knowledge, the platform
    // update just sets knowledge = knowledgeUpdate
    const existingKnowledge = ''
    const newKnowledge = 'First observation about this platform.'

    // This mirrors the else-branch in processPromptBPlatform:
    //   const knowledge = platform.knowledgeUpdate || existingKnowledge
    const knowledge = newKnowledge || existingKnowledge

    expect(knowledge).toBe('First observation about this platform.')
  })
})

// ============================================================================
// End-to-End: Parse + Match Combined
// ============================================================================

describe('Parse then Match (end-to-end flow)', () => {
  it('parsed Prompt B tasks can be matched against existing task list', () => {
    const raw = buildSnakeCasePromptBJson()
    const parsed = parsePromptBResponse(raw)

    const existingTasks = [
      { name: 'code review', occurrenceCount: 2 },
      { name: 'Deployment', occurrenceCount: 1 },
    ]

    for (const task of parsed.tasks) {
      const matchIdx = findMatchingTask(existingTasks, task.name)
      if (matchIdx >= 0) {
        existingTasks[matchIdx].occurrenceCount += 1
      }
    }

    // "Code Review" should match "code review" (case-insensitive exact)
    expect(existingTasks[0].occurrenceCount).toBe(3)
    // "Deployment" should remain unchanged
    expect(existingTasks[1].occurrenceCount).toBe(1)
  })

  it('parsed Prompt B platforms can be matched against existing platform list', () => {
    const raw = buildSnakeCasePromptBJson()
    const parsed = parsePromptBResponse(raw)

    const existingPlatforms = [
      {
        name: 'GitHub',
        identifiers: { bundleIds: [] as string[], domains: ['github.com'] },
        knowledge: 'Existing knowledge about GitHub.',
      },
    ]

    for (const task of parsed.tasks) {
      for (const platform of task.platforms) {
        const matchIdx = findMatchingPlatform(existingPlatforms, {
          name: platform.name,
          identifiers: platform.identifiers as {
            bundleIds?: string[]
            domains?: string[]
          },
        })

        if (matchIdx >= 0 && platform.knowledgeUpdate) {
          // Simulate merge fallback
          existingPlatforms[matchIdx].knowledge =
            existingPlatforms[matchIdx].knowledge + '\n\n' + platform.knowledgeUpdate
        }
      }
    }

    expect(existingPlatforms[0].knowledge).toContain('Existing knowledge about GitHub.')
    expect(existingPlatforms[0].knowledge).toContain(
      'PR review workflow: Files tab shows diff, Review button in top-right.'
    )
  })
})
