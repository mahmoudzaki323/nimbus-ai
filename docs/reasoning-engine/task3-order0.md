# Task 3: Desktop Grok Client & Prompt Templates

## Order
0

## Dependencies
None

## Description

Create the desktop-side Grok API client and prompt template system. These are standalone modules with no dependencies on other new code — they just need the OpenAI SDK and string templating.

### File 1: `src/main/ai/grok.ts` — Grok API Client

Adapt from the existing `backend/src/lib/grok.ts` for the Electron main process.

**Configuration (all hardcoded):**
- API endpoint: `https://api.x.ai/v1`
- Model: `grok-4-1-fast`
- Temperature: 0.3
- Max retries: 3
- Retry delays: 1s → 2s → 4s (exponential backoff)
- Rate limit: 480 requests/min (xAI limit)

**Interface:**
```typescript
interface GrokClient {
  analyze(params: {
    systemPrompt: string;
    messages: ChatMessage[];
    images?: { base64: string; mediaType: 'image/webp' }[];
    responseFormat?: 'text' | 'json';
  }): Promise<{
    content: string;
    usage: { inputTokens: number; outputTokens: number; totalTokens: number };
    latencyMs: number;
  }>;
}
```

**Key behaviors:**
- Uses OpenAI SDK pointed at xAI endpoint (same pattern as backend)
- Screenshots sent as base64-encoded WebP images in message content array
- API key is passed at construction time (not hardcoded — fetched separately)
- Retry logic: exponential backoff on 429 (rate limit) and 5xx errors
- No retry on 401/403 (auth errors) — throw immediately
- Tracks latency (start-to-finish of each call)
- Returns token usage from the API response
- Cost calculation: input tokens × $0.20/1M + output tokens × $0.50/1M

**Error types to export:**
```typescript
class GrokApiError extends Error { statusCode: number; }
class GrokRateLimitError extends GrokApiError { retryAfterMs: number; }
class GrokAuthError extends GrokApiError { }
```

### File 2: `src/main/ai/prompts.ts` — Prompt Templates

Contains the exact prompt text from spec Section 6 and functions to build complete messages.

**Exports:**

```typescript
// Question mode instruction lines
function getQuestionModeLine(mode: 'silent' | 'curious' | 'interactive' | 'off'): string;

// Build Prompt A system prompt (constant per session)
function buildPromptASystem(questionMode: string): string;

// Build Prompt A user message for first call (20s into session)
function buildPromptAFirstCall(params: {
  captures: CaptureWithScreenshot[];  // All captures so far, with base64 images
}): { messages: ChatMessage[]; images: ImageAttachment[] };

// Build Prompt A user message for subsequent calls
function buildPromptASubsequentCall(params: {
  recentCaptures: CaptureWithScreenshot[];  // Last 5 captures with images
  priorAnalyses: AnalysisRecord[];          // ALL prior analyses from this session
  answeredQuestions?: AnsweredQuestion[];    // Questions answered since last call
  sessionElapsed: string;                   // e.g., "2m30s"
}): { messages: ChatMessage[]; images: ImageAttachment[] };

// Build Prompt B system prompt
function buildPromptBSystem(questionMode: string): string;

// Build Prompt B user message (session end)
function buildPromptBMessage(params: {
  analyses: AnalysisRecord[];               // All analyses from session
  answeredQuestions: AnsweredQuestion[];     // All Q&A from session
  duration: string;                         // e.g., "15m30s"
  captureCount: number;
}): { messages: ChatMessage[] };

// Build Platform Knowledge Update prompt
function buildPlatformUpdateMessage(params: {
  platformName: string;
  existingKnowledge: string;
  newObservations: string;
}): { systemPrompt: string; messages: ChatMessage[] };

// Parse Prompt A response JSON
function parsePromptAResponse(raw: string): {
  understanding: string;
  confidence: number;
  understandingChanged: boolean;
  question: { text: string; suggestedAnswers: string[] } | null;
};

// Parse Prompt B response JSON
function parsePromptBResponse(raw: string): {
  summary: string;
  tasks: Array<{
    name: string;
    description: string;
    confidence: number;
    startPosition: number;
    endPosition: number;
    context: { specificGoal: string; inputs: string[]; outcome: string };
    steps: Array<{ position: number; capturePosition: number; description: string }>;
    platforms: Array<{ name: string; type: string; identifiers: object; knowledgeUpdate: string }>;
    subtasks: Array<{ name: string; description: string; startPosition: number; endPosition: number }>;
  }>;
};
```

**Prompt text:** Use the exact prompt text from spec Sections 6.1, 6.2, and 6.3. The question mode lines are:
- `silent`: "Do not ask the user any questions. Observe and infer silently. Only ask if you have absolutely no idea what is happening after many screenshots."
- `curious`: "You may ask the user a question if you are genuinely confused about what they are doing, but try to figure it out on your own first. Wait at least several screenshots before asking."
- `interactive`: "You may ask the user questions when you are unsure about what they are doing or why. Be conversational but not excessive."
- `off`: "Do not ask the user any questions under any circumstances. Always infer on your own."

**Message construction:**
- Screenshots are embedded as base64 images in the content array alongside text
- Each capture's metadata is formatted as a text block (app, URL, trigger, mouse position, screen dimensions)
- Prior analyses are included as numbered text blocks with timestamps
- Answered questions are formatted as Q&A pairs

**Response parsing:**
- Parse JSON responses from Grok, handle malformed JSON gracefully
- Return typed objects matching the interfaces above
- Log parsing errors but don't crash — return partial results where possible

## Acceptance Criteria

- [ ] `src/main/ai/grok.ts` exists with the `GrokClient` class
- [ ] Grok client accepts an API key at construction, uses OpenAI SDK
- [ ] Retry logic: 3 attempts, exponential backoff (1s, 2s, 4s), only on 429/5xx
- [ ] Custom error classes exported: `GrokApiError`, `GrokRateLimitError`, `GrokAuthError`
- [ ] `src/main/ai/prompts.ts` exists with all exported functions
- [ ] Prompt A system prompt matches spec Section 6.1 exactly
- [ ] Prompt B system prompt matches spec Section 6.2 exactly
- [ ] Platform knowledge update prompt matches spec Section 6.3
- [ ] Question mode lines match spec exactly for all 4 modes
- [ ] Message builders correctly format capture metadata, prior analyses, and answered questions
- [ ] Response parsers handle valid JSON and gracefully handle malformed responses
- [ ] Both files have no dependencies on other new code (only OpenAI SDK and standard libs)

## Technical Notes

- The existing backend Grok client is at `backend/src/lib/grok.ts` — use it as reference but adapt for Electron (no Lambda-specific code)
- Use the `openai` npm package (already a dependency) pointed at `https://api.x.ai/v1`
- Image content in OpenAI-compatible format: `{ type: 'image_url', image_url: { url: 'data:image/webp;base64,...' } }`
- Token budget estimate per subsequent call: ~11,000 input tokens (see spec Section 5.1)
- The Grok client is instantiated with a key; the key provisioning flow (fetching from backend, storing in safeStorage) is handled by a different task
- For response parsing, use try/catch around `JSON.parse` — Grok may occasionally return non-JSON or malformed JSON

## Execution Log

### Completed 2026-02-05

1. Created `src/main/ai/` directory.

2. Created `src/main/ai/grok.ts` — Grok API Client:
   - `GrokClient` class that accepts an API key at construction and uses OpenAI SDK pointed at `https://api.x.ai/v1`
   - Model: `grok-4-1-fast`, temperature: 0.3
   - `analyze()` method matching the spec interface (systemPrompt, messages, images, responseFormat)
   - Returns `{ content, usage: { inputTokens, outputTokens, totalTokens }, latencyMs }`
   - Retry logic: 3 attempts with exponential backoff (1s, 2s, 4s) on 429 and 5xx errors
   - Immediate throw on 401/403 auth errors (no retry)
   - Custom error classes: `GrokApiError`, `GrokRateLimitError`, `GrokAuthError`
   - In-memory rate limiter (480 req/min)
   - `calculateCost()` and `calculateCostCents()` utility functions
   - Images sent as base64 data URLs in OpenAI content array format
   - Only dependency: `openai` npm package (already installed)

3. Created `src/main/ai/prompts.ts` — Prompt Templates:
   - `getQuestionModeLine()` — returns the exact question mode instruction text for all 4 modes
   - `buildPromptASystem()` — builds Prompt A system prompt (matches spec Section 6.1 exactly)
   - `buildPromptAFirstCall()` — builds first Prompt A user message with all captures so far
   - `buildPromptASubsequentCall()` — builds subsequent Prompt A messages with last 5 screenshots + all prior analyses + answered questions
   - `buildPromptBSystem()` — builds Prompt B system prompt (matches spec Section 6.2 exactly)
   - `buildPromptBMessage()` — builds Prompt B user message with all analyses, Q&A, duration
   - `buildPlatformUpdateMessage()` — builds platform knowledge update prompt (matches spec Section 6.3)
   - `parsePromptAResponse()` — parses Prompt A JSON response with graceful malformed JSON handling
   - `parsePromptBResponse()` — parses Prompt B JSON response with graceful malformed JSON handling
   - All response parsers handle both snake_case and camelCase field names from AI
   - `safeJsonParse()` handles raw JSON and markdown-wrapped JSON
   - Only dependency: type imports from sibling `./grok` module

4. Verified no dependencies on other new code — `grok.ts` imports only `openai`, `prompts.ts` imports only types from `./grok`.

5. TypeScript typecheck passes with zero errors in both new files.

## Status
- [x] Complete
