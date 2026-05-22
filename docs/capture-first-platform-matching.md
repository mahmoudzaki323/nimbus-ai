# Capture-First Platform Matching

## Context

Platform fragmentation is the biggest data quality problem. The current flow uses AI-generated identifiers from Prompt B as the primary matching signal. Two things are broken:

1. **`findMatchingPlatform()` gets unreliable identifiers**: Prompt B guesses bundleIds and domains from analysis text. It might hallucinate a wrong bundleId or omit one entirely. Meanwhile, every capture has the real bundleId and URL from the OS.

2. **`deduplicatePlatforms()` enrichment is broken for web apps**: It matches captures to platforms by `capture.activeApp.name == platform.name`. For web platforms (platform="Salesforce", capture app="Google Chrome"), this never matches — web platforms never get enriched with real domains.

**Goal**: Use one AI call to resolve which real capture identifiers (bundleIds, domains) belong to which Prompt B platforms, then enrich identifiers before matching. Fix dedup enrichment to use identifiers instead of names.

## How It Works

1. Prompt B returns tasks with platforms (unchanged)
2. **NEW**: Scan all session captures → extract native apps (bundleId + name) and web domains (from browser URLs)
3. **NEW**: One AI call — send all Prompt B platform names + all capture identifiers → AI maps each platform to its real bundleIds/domains
4. **NEW**: Enrich each Prompt B platform's identifiers with AI-matched real data
5. Existing `findMatchingPlatform()` runs with real identifiers → tiers 1-2 (bundleId/domain) match reliably
6. Dedup enrichment fixed to use identifier-based matching instead of broken name matching

**If AI enrichment call fails**: fall back to string-based heuristics (platform name substring in domain, fuzzy app name match). Still better than nothing, and degrades to current behavior at worst.

## Why AI-Based Matching

String heuristics can't handle:
- "Google Docs" → `docs.google.com` (without also matching `sheets.google.com`)
- "Jira" → `mycompany.atlassian.net` ("jira" doesn't appear in the domain)
- "AWS Console" → `console.aws.amazon.com`
- "VS Code" → `com.microsoft.VSCode` (fuzzy name match fails: "VS Code" ⊄ "Visual Studio Code")

The AI knows product-domain relationships trivially. One small call per session, tiny payload (a few names and domains), negligible token cost vs Prompt A/B.

## Files to Modify

| File | Change |
|------|--------|
| `src/main/ai/session-ai.ts` | New `buildCaptureContext`, `enrichPlatformsFromCaptures` (AI call + fallback), modify `processPromptBResults`, fix `deduplicatePlatforms` |
| `src/main/ai/prompts.ts` | New `buildPlatformEnrichmentMessage` prompt template |
| `src/main/ai/session-ai.test.ts` | New tests for enrichment, updated dedup tests |
| `tests/integration/task-platform-matching.test.ts` | Add web platform enrichment test cases |
| `docs/SYSTEM-OVERVIEW.md` | Document enrichment step |

## Implementation

### Step 1: Import `isBrowser`

In `session-ai.ts`, add:
```typescript
import { isBrowser } from '../capture/active-window'
```

### Step 2: Add `buildCaptureContext()` method

New private method on `SessionAIService`. Scans ALL session captures once, extracts:
- `nativeApps`: `Map<bundleId, appName>` — non-browser apps
- `webDomains`: `Set<string>` — normalized domains from browser capture URLs

Logic per capture:
- No bundleId → skip
- `isBrowser(bundleId)` + has `activeUrl` → extract domain → add to `webDomains`
- `isBrowser(bundleId)` + no URL → skip
- Not browser → add to `nativeApps`

Reuses existing `isBrowser()` from `src/main/capture/active-window.ts:381` and `extractDomain()` (session-ai.ts line 1759).

### Step 3: Add prompt template in `prompts.ts`

New function `buildPlatformEnrichmentMessage()`. Takes:
- Array of platform names (from Prompt B)
- Map of native apps (bundleId → appName)
- Set of web domains

Returns a prompt asking the AI to match each platform to its real identifiers. Expected output format:
```json
{
  "matches": [
    { "platform": "Google Docs", "bundleIds": [], "domains": ["docs.google.com"] },
    { "platform": "VS Code", "bundleIds": ["com.microsoft.VSCode"], "domains": [] }
  ]
}
```

Prompt instructs: only match when confident the platform and identifier refer to the same product. Leave unmatched if uncertain.

### Step 4: Add `enrichPlatformsFromCaptures()` method

New private async method on `SessionAIService`. Orchestrates the enrichment:

1. Call `buildCaptureContext()` for entire session
2. If context is empty (no bundleIds, no domains) → return early
3. Collect all unique platform names across all Prompt B tasks
4. Call AI with `buildPlatformEnrichmentMessage()`
5. Parse response → map of platform name → `{ bundleIds, domains }`
6. For each task's platforms, merge AI-matched identifiers into `platform.identifiers`

**Fallback on AI failure**: Use string-based heuristics as degraded path:
- Native apps: fuzzy name match (case-insensitive, substring) between platform name and capture app names → add real bundleId
- Web domains: check if platform name (or any 3+ char word in it) appears in capture domain → add real domain
- If no match at all → no-op, existing flow handles it

### Step 5: Modify `processPromptBResults()`

Add enrichment call at the top, before task matching begins. Current flow at session-ai.ts:911-989:

```
ensurePromptBTables()
task matching (passes 1, 1.5, 2)
deduplicatePlatforms()
```

New flow:
```
ensurePromptBTables()
await enrichPlatformsFromCaptures(tasks, state.captures)  ← NEW
task matching (passes 1, 1.5, 2) — unchanged
deduplicatePlatforms() — fixed enrichment
```

No changes to `processTaskRecord()` or `processPromptBPlatform()` — they receive platforms with already-enriched identifiers.

### Step 6: Fix `deduplicatePlatforms()` enrichment

Replace name-based capture matching (session-ai.ts:1781-1821) with identifier-based matching. For each platform, match captures by:

1. **BundleId match**: capture's bundleId is in platform's `identifiers.bundleIds` → enrich with capture's URL domain
2. **Domain match**: capture's URL domain matches (or is contained by / contains) a platform's `identifiers.domains` → enrich with additional domains
3. **Name match** (fallback): existing behavior, kept as safety net

This fixes the web platform enrichment gap: once a platform has a real domain from Step 4 enrichment, dedup can find its captures by that domain and add any additional subdomains.

### Step 7: Tests

**New unit tests** in `session-ai.test.ts`:

1. `buildCaptureContext` — browser+URL → webDomains; non-browser → nativeApps; no bundleId → skip; browser without URL → skip
2. `enrichPlatformsFromCaptures` — AI correctly maps "Google Docs" to `docs.google.com` and NOT `sheets.google.com`
3. `enrichPlatformsFromCaptures` — AI maps "Jira" to `mycompany.atlassian.net`
4. `enrichPlatformsFromCaptures` — AI maps native app "VS Code" to `com.microsoft.VSCode`
5. `enrichPlatformsFromCaptures` — AI failure falls back to string heuristics
6. `enrichPlatformsFromCaptures` — empty capture context → no AI call, no-op
7. End-to-end: enriched platform matches existing DB record by real domain instead of falling through to name matching
8. Dedup: platform with enriched domain picks up additional subdomains from captures

**Updated integration tests** in `task-platform-matching.test.ts`:
- Add web platform enrichment test case

### Step 8: Update docs/SYSTEM-OVERVIEW.md

Add enrichment step to platform matching documentation.

## Edge Cases

| Case | Handling |
|------|----------|
| Google Docs vs Google Sheets | AI correctly maps `docs.google.com` to "Google Docs" and `sheets.google.com` to "Google Sheets" |
| Jira on atlassian.net | AI knows Jira lives on Atlassian — maps correctly |
| Platform not in captures | AI returns no match → existing name-only matching (tiers 3-4) |
| Captures not in any Prompt B platform | Ignored — Prompt B's semantic judgment on task association is kept |
| AI enrichment call fails | String heuristic fallback → degrades to current behavior at worst |
| No captures have bundleId or URL | No context to enrich → no AI call → existing flow unchanged |
| Same platform across multiple tasks | One enrichment call per session handles all tasks |
| Browser with no URL (Firefox) | Skipped in capture context — no domain extracted |

## Verification

1. **Unit tests**: `npx vitest run --project main src/main/ai/session-ai.test.ts`
2. **Integration tests**: `npm run test:integration`
3. **Full main tests**: `npx vitest run --project main`
4. **Manual smoke test**: Record session using Chrome (visit 2-3 sites) + native app → check platforms in SQLite have real bundleIds/domains in identifiers
