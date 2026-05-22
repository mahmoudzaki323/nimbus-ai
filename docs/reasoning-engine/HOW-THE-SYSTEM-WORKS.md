# How Nimbus Captures, Processes, and Understands Your Screen Activity

This document explains, step by step, exactly what happens from the moment you press "Record" to the final stored data. No jargon. Every detail is specific and traced to the actual code.

---

## Part 1: What Gets Captured (The Raw Data)

When you press Record, Nimbus starts watching for 5 types of events. Each event triggers a screenshot plus some surrounding context.

### The 5 Triggers

| Trigger | What causes it | How often |
|---|---|---|
| **Periodic** | A timer fires every few seconds (default: every 5 seconds, you can change it to 1-10 seconds in Settings) | Continuously, unless you've been idle for 2+ minutes |
| **Click** | You click anywhere on screen. Your mouse X,Y position is saved with this one | At most once every 100 milliseconds (rapid clicks are ignored) |
| **Keypress** | You press a "meaningful" key: any letter, number, punctuation, Enter, Space, Delete, Backspace, Tab. Modifier-only keys (Shift, Cmd, Ctrl, Alt alone) do NOT trigger a capture | At most once every 500 milliseconds |
| **App Switch** | You switch from one app to another (detected by checking the active window every 500ms) | Every time the active app's bundle ID changes |
| **URL Change** | The browser URL changes (detected by asking Safari/Chrome/Firefox/Arc/Brave/Edge/Opera for the current tab URL via AppleScript, checked every 1 second) | Every time the URL changes |

### What Exactly Is Collected For Each Capture

Every single capture bundles these pieces of information together:

1. **Screenshot** - A PNG image of your primary display, captured at full Retina resolution using Electron's built-in screen capture. This is the raw pixel data of what's on your screen.

2. **Timestamp** - The exact time (in milliseconds) when the capture happened.

3. **Trigger type** - Which of the 5 triggers caused this capture: `click`, `keypress`, `app_switch`, `url_change`, `periodic`, or `manual`.

4. **Active app info** - Three pieces:
   - The app's **bundle ID** (e.g., `com.google.Chrome`, `com.apple.Safari`, `com.microsoft.VSCode`). This is the macOS-level identifier for the app.
   - The app's **display name** (e.g., "Google Chrome", "Safari", "Visual Studio Code")
   - The **window title** (e.g., "Nimbus - Google Docs", "index.ts - Visual Studio Code")
   - The app is identified using a library called `active-win`. If that fails (permissions issue), it falls back to AppleScript asking System Events for the frontmost app.

5. **Browser URL** (only if the active app is a browser) - The full URL of the current tab. This is extracted via AppleScript:
   - For Safari: asks Safari for the `URL of current tab of window 1`, and also checks if private browsing is on
   - For Chrome/Brave/Edge/Opera: asks the app for the `URL of active tab of window 1`, and checks if the window mode is "incognito"
   - For Firefox: URL tracking is not supported (AppleScript doesn't work well with Firefox)
   - For Arc: asks Arc for the `URL of active tab` of the front window
   - URL results are cached for 500ms to avoid spamming AppleScript

6. **Mouse position** - The X,Y coordinates of the mouse. Only meaningful for click-triggered captures (it tells you where the user clicked). For other triggers, the position is still tracked but isn't as meaningful.

7. **Modifier keys** - Which modifier keys were held down at capture time: Shift, Control, Alt (Option), Meta (Command). These are tracked continuously by listening to all key-up and key-down events.

8. **Screen dimensions** - Width, height, and scale factor (e.g., 2 for Retina displays) of the primary display.

### What Gets Blocked Before Capture

Two filters run before any capture is saved:

**Privacy Filter** - Blocks captures entirely if any of these are true:
- The active app is a **password manager**: 1Password, LastPass, Bitwarden, Dashlane, Keeper, KeePass, Enpass, RoboForm, NordPass, or macOS Keychain Access. Detection is by checking if the app's bundle ID contains any of these names.
- The active app is **System Preferences** or **Apple Passwords**
- The browser is in **private/incognito mode** (Safari private browsing or Chrome incognito)
- The URL matches a **sensitive pattern**: anything with `bank`, `banking`, `coinbase.com`, `binance.com`, `kraken.com`, `myhealth`, `patient portal`, `epic.com`, `mint.com`, `personalcapital.com`, `wealthfront.com`, or `betterment.com`
- The user has manually blocked the app or URL in Settings
- The window title contains sensitive keywords like "password", "bank login", "2FA", "authenticator", "credit card", "social security", "SSN", "incognito", "private browsing"

**Duplicate Filter** - Skips captures that look identical to recent ones:
- An MD5 hash is calculated for each screenshot
- The hash is compared against the last 10 hashes (only from the last 10 seconds)
- If there's an exact match, the capture is skipped
- This prevents saving the same static screen over and over

### Inactivity Detection

If you haven't pressed any key or clicked for 2 minutes, periodic captures stop. They resume as soon as you interact again. This is tracked by recording the timestamp of every keyboard and mouse event.

---

## Part 2: Local Storage (What Happens on Your Computer)

After a capture passes the filters, it goes through these steps on your machine:

### Step 1: Compress the Screenshot

The raw PNG from Electron is large (often several MB for a Retina display). It gets compressed using the Sharp image library:
- **Format**: Converted from PNG to WebP
- **Quality**: 80 out of 100 (good balance of quality vs file size)
- **Max width**: Resized to 1920px wide if wider (height scales proportionally, never stretches)
- **Result**: Typically 3-5x smaller than the original PNG

### Step 2: Save to Disk

The compressed screenshot is saved as a file in the app's data directory: `~/Library/Application Support/nimbus/captures/YYYY/MM/DD/timestamp-uuid.webp`

### Step 3: Save Metadata to Local Database

A SQLite database (`nimbus.db` in the same directory) stores a row for each capture with:
- A unique ID
- The timestamp
- The path to the screenshot file on disk
- The active app info (as a JSON string)
- The active URL
- The trigger type
- The mouse position (as a JSON string)
- A sync status (starts as `pending`)
- A sync attempt counter (starts at 0)

### Step 4: Add to Sync Queue

The capture is added to a sync queue with a priority level (`immediate`, `standard`, or `background`). Most captures use `standard` priority. The queue is ordered by priority first, then by time.

### Background Housekeeping

- **Backup**: The database is backed up every 24 hours (configurable)
- **Auto-cleanup**: Every 6 hours, synced captures older than 30 days (configurable) are deleted from the local disk
- **Storage limit**: If local storage exceeds 10 GB (configurable), the oldest synced captures are deleted first

---

## Part 3: Cloud Upload (Getting Data to the Server)

When your computer is online, the app syncs captures to the cloud in two steps:

1. **Request upload URLs**: The app asks the backend `POST /captures/prepare-upload` for temporary, pre-signed S3 URLs. These URLs let the app upload directly to Amazon S3 without the data going through the backend server.

2. **Upload screenshots directly to S3**: The app uploads the compressed WebP screenshots straight to S3 using the pre-signed URLs.

3. **Confirm with metadata**: The app calls `POST /captures/batch` with all the metadata (timestamp, app info, URL, trigger type, mouse position, keyboard modifiers, screen dimensions, and the S3 URL where the screenshot was stored).

4. **Database record created**: The backend stores all this metadata in the PostgreSQL database. The screenshot URL is now a CloudFront CDN URL pointing to the S3 file.

5. **Processing message sent**: A message is placed on an SQS queue (Amazon's message queue) telling a background worker "this capture needs to be processed."

---

## Part 4: Cloud Processing - No AI (Automated Analysis)

A background worker (running as an AWS Lambda function) picks up each capture from the queue and does the following, all without any AI:

### Step 1: Read the Text on Screen (OCR)

**Tool**: AWS Textract (Amazon's text-reading service)

**Input**: The screenshot sitting in S3

**Output**:
- **Full text**: All the text visible on the screenshot, line by line, joined into a single string
- **Text blocks**: Each chunk of text (each line, each word) with:
  - The text content
  - Whether it's a LINE or WORD
  - A confidence score (0-100, how sure Textract is)
  - Bounding box coordinates (where on the screen this text appears: top, left, width, height as percentages)
- **Language**: A guess at the language based on character patterns (checks for Arabic, Chinese, Japanese, Korean, Cyrillic, Hebrew characters; defaults to English)
- **Average confidence**: The average of all text block confidence scores

### Step 2: Figure Out What Kind of Screen This Is

**Method**: Keyword matching against the OCR text (no AI involved)

The system checks the text for specific words and classifies the screen as one of these states:

| Screen State | How it's detected (looks for these words in the text) |
|---|---|
| **loading** | "loading", "please wait", "processing", "fetching", "connecting", "synchronizing", "spinner", "progress" |
| **error** | "error", "failed", "unable to", "could not", "something went wrong", "try again", "oops", "not found", "404", "500", "403", "access denied" |
| **confirmation** | "success", "confirmed", "complete", "done", "submitted", "saved", "created", "thank you", "congratulations", "approved" |
| **login** | "sign in", "login", "sign up", "register", "create account", "username", "password", "forgot password", "verification" |
| **modal** | "close", "confirm", "are you sure", "warning", "alert", "dialog", "popup" |
| **form** | "submit", "save", "cancel", "required", "enter your", "fill in", "upload" (AND input fields are detected) |
| **list** | "showing", "results", "items", "sort by", "filter", "search results", "page", "next", "previous", "load more" |
| **navigation** | "home", "menu", "navigate", "dashboard", "overview", "settings", "profile", "account" |
| **detail** | More than 200 characters of text, but none of the above patterns matched |
| **unknown** | Less than 200 characters and no patterns matched |

The checks happen in the order listed above. The first match wins. So if the text contains both "loading" and "submit", it's classified as "loading" because that check comes first.

### Step 3: Categorize the App

**Method**: Bundle ID lookup table, then name pattern matching

First, the system checks the app's bundle ID against a known list:

| Bundle ID | Category |
|---|---|
| `com.apple.Safari`, `com.google.Chrome`, `org.mozilla.firefox`, `com.brave.Browser`, `company.thebrowser.Browser` (Arc), etc. | **browser** |
| `com.microsoft.VSCode`, `com.sublimetext.4`, `com.apple.dt.Xcode`, `com.cursor.cursor`, `dev.zed.Zed`, etc. | **editor** |
| `com.apple.Terminal`, `com.googlecode.iterm2`, `net.kovidgoyal.kitty`, etc. | **terminal** |
| `com.tinyspeck.slackmacgap` (Slack), `com.microsoft.teams`, `us.zoom.xos`, `com.hnc.Discord`, etc. | **communication** |
| `com.apple.Notes`, `md.obsidian`, `com.notion.Notion`, `com.microsoft.Word`, etc. | **productivity** |
| `com.spotify.client`, `com.adobe.Photoshop`, `com.figma.Desktop`, etc. | **media** |
| `com.apple.finder`, `com.apple.systempreferences`, etc. | **system** |
| `com.docker.docker`, `com.postmanlabs.mac`, etc. | **development** |

If the bundle ID isn't in the list, it falls back to checking the app name and window title against patterns (regex). For example, any app name containing "code", "vim", "emacs", "sublime", "cursor", or "editor" gets classified as `editor`.

If nothing matches, it's categorized as `other`.

### Step 4: Detect Buttons, Links, and Input Fields

**Method**: Pattern matching on the OCR text blocks (no AI)

The system looks at each text block from the OCR output and tries to classify it:

- **Buttons**: Text that exactly matches common button labels like "Submit", "Save", "Cancel", "OK", "Confirm", "Continue", "Next", "Back", "Close", "Done", "Delete", "Add", "Create", "Update", "Edit", "Search", "Sign In", "Log In", "Sign Up", "Sign Out", "Get Started", "Learn More", "View All", etc. Confidence: 0.7
- **Links**: Text that matches "Click here", "Read more", "View details", "Download", "Upload", or contains "://". Confidence: 0.6
- **Text labels**: Short text (under 30 characters) ending with a colon (like "Email:" or "Name:"). Confidence: 0.5
- **Input fields**: Text matching common input labels like "email", "password", "username", "name", "phone", "address", "search". Confidence: 0.5

Each detected element gets its bounding box (position on screen) from the OCR data.

### Step 5: Extract Keywords for Search

**Method**: Word frequency analysis

- All the OCR text is lowercased
- Special characters are removed
- Common English stop words are removed ("the", "a", "an", "and", "or", "is", "are", "was", "have", "do", "it", "this", "that", "my", "your", etc.)
- Words shorter than 3 characters are removed
- Remaining words are counted by frequency
- The top 20 most frequent words are kept as keywords

### Step 6: Detect URL Parts

If there's a URL, it's broken into parts:
- **Domain**: e.g., `github.com`
- **Path**: e.g., `/settings/profile`
- **Section**: The first path segment, e.g., `settings`
- **Query parameters**: Any URL parameters

The page section is also guessed from the URL path or from keywords in the text (e.g., text containing "dashboard" -> section is "dashboard").

### Step 7: Save All Processed Data

All of the above results are written back to the capture's database record:
- `ocrText`: the full extracted text
- `screenState`: the classification (e.g., "form", "loading", "error")
- `appCategory`: the app type (e.g., "browser", "editor")
- `uiElements`: the detected buttons, links, inputs with positions
- `processedAt`: the current time (marks this capture as "done processing")

---

## Part 5: Task Boundary Detection (Grouping Captures Into Tasks)

After captures are processed, the system groups them into "tasks" - logical units of work. This is rule-based, not AI-powered:

### Rules for Starting a New Task

| Rule | Condition | Confidence |
|---|---|---|
| **Time gap** | More than 2 minutes between consecutive captures | 0.9 |
| **First capture** | Very first capture for this user ever | 1.0 |
| **Task too long** | Current task has been running for more than 4 hours | 0.7 |
| **App switch with gap** | User switched apps AND more than 30 seconds passed | 0.7 |

Quick app switches (under 30 seconds) are NOT treated as new tasks - they could be copy-paste or quick reference lookups.

URL changes within the same app are NOT treated as new tasks.

A task needs at least 2 captures to be created. Single captures sitting alone don't get their own task yet.

### What a Task Record Contains

- **Name**: Auto-generated from the app and context. Examples: "Google Chrome - github.com", "VS Code - Code editing", "Safari - dashboard". The format is typically "App Name - First URL path segment" or "App Name - Category description".
- **App contexts**: List of all app bundle IDs used during this task
- **URL patterns**: List of all website domains visited during this task
- **First and last occurrence**: Timestamps
- **Occurrence count**: How many times this task has been detected
- **Confidence**: How confident the system is that this is actually a distinct task (0 to 1)
- **User verified**: Whether you've manually confirmed this task grouping (starts as false)

---

## Part 6: Sequence Building (Ordering Steps Within Tasks)

After captures are assigned to tasks, they're organized into **sequences**. A sequence is one continuous execution of a task (like one time you did the task from start to finish).

### How Sequences Are Split

Even within the same task, captures are split into separate sequences if there's a gap of more than 5 minutes between consecutive captures. This means you might have done the same task twice, and each time is its own sequence.

Each capture in a sequence gets a **position number** (1, 2, 3...) indicating its order.

---

## Part 7: AI Understanding (The Grok Prompts)

After sequences are built, the AI understanding layer kicks in. This is where Grok (xAI's AI model) analyzes the captures to understand what you were doing and why.

**AI Model**: `grok-4-1-fast` (xAI's fast model, accessed through OpenAI-compatible API)
**API URL**: `https://api.x.ai/v1`
**Cost**: $0.20 per million input tokens, $0.50 per million output tokens
**Rate limit**: 480 requests per minute, 4 million tokens per minute
**Retry logic**: Up to 3 retries with exponential backoff (waits 1 second, then 2 seconds, then 4 seconds, max 10 seconds)
**Cost control**: AI processing is skipped if a sequence has more than 20 captures (heuristic fallbacks are used instead)

### The System Prompt (Sent With Every AI Request)

Every single request to Grok starts with this system message:

```
You are an expert workflow analyst for Nimbus, a system that captures how users
interact with their computers. Your role is to analyze screenshots and context
to understand:
1. WHAT action the user took
2. WHY they took that action (their intent)
3. HOW this fits into larger workflows

Key principles:
- Be precise and specific in your analysis
- Focus on user goals, not just mechanics
- Consider the broader context of what the user is trying to accomplish
- Output valid JSON as specified in each prompt

You have deep knowledge of common applications, websites, and user workflows
across productivity tools, browsers, communication apps, and development
environments.
```

### AI Prompt 1: What Were You Trying to Do? (Intent Inference)

**When**: For every capture in a sequence
**Temperature**: 0.2 (very low = factual, not creative)
**Max response**: 500 tokens

**What goes into the prompt**:
- The app name (e.g., "Google Chrome")
- The window title (e.g., "Final Exam - Canvas")
- The URL (if in a browser)
- What you did right before this (e.g., "Submit homework assignment (click)")
- The trigger type (click, keypress, etc.)
- The first 1000 characters of the text visible on screen (cleaned up: extra whitespace removed, special characters stripped)

**The exact prompt template** (with placeholders filled in):

```
Analyze this screen capture and determine the user's intent.

## Context
- **App**: Google Chrome
- **Window Title**: Final Exam - Canvas
- **URL**: https://canvas.university.edu/courses/101/assignments/50
- **Previous Action**: Navigate to course page (url_change)
- **Trigger**: click
- **Visible Text (excerpt)**: [first 1000 chars of OCR text]

## Task
Determine what the user is trying to accomplish at this moment.

## Output Format
Return a JSON object with:
{
  "intent": "A concise description of the immediate goal",
  "broader_goal": "The larger task this contributes to",
  "reasoning": "Why this interpretation makes sense given the context",
  "confidence": 0.0 to 1.0
}

## Examples
[Two examples: Canvas assignment submission, VS Code debugging]

Now analyze the given context:
```

**What comes back from Grok** (example):
```json
{
  "intent": "Submit homework assignment",
  "broader_goal": "Complete CS101 coursework",
  "reasoning": "User is on Canvas assignment submission page with 'Submit Assignment' button visible",
  "confidence": 0.92
}
```

**Fallback if AI is unavailable**: A rule-based system checks the app name and URL to guess intent. For example, if the app is Chrome and the URL contains "github.com", the intent defaults to "Working with code repository" with confidence 0.6.

### AI Prompt 2: What Action Did You Take? (Action Detection)

**When**: For every pair of consecutive captures (comparing "before" and "after")
**Temperature**: 0.2
**Max response**: 400 tokens

**What goes into the prompt**:
- The first 800 characters of text visible on the PREVIOUS screenshot
- The first 800 characters of text visible on the CURRENT screenshot
- What triggered this capture (click, keypress, etc.)
- The mouse position (if it was a click)
- The app name and window title

**The exact prompt template**:

```
Determine what action was taken between two consecutive screenshots.

## Before State
[first 800 chars of previous screenshot's OCR text]

## After State
[first 800 chars of current screenshot's OCR text]

## Event Info
- **Trigger**: click
- **Mouse Position**: (523, 412)
- **App**: Google Chrome
- **Window**: Final Exam - Canvas

## Task
Identify the specific action that caused the state change.

## Output Format
Return a JSON object:
{
  "action_type": "click" | "type" | "navigate" | "scroll" | "select" | "wait" | "drag" | "keyboard_shortcut",
  "target": "What element was interacted with",
  "value": "Value if applicable or null",
  "result": "What changed as a result",
  "confidence": 0.0 to 1.0
}

## Examples
[Three examples: clicking a submit button, typing in a search field, navigating to a new URL]

Now analyze the state change:
```

**What comes back from Grok** (example):
```json
{
  "action_type": "click",
  "target": "Submit Assignment button",
  "value": null,
  "result": "Assignment submitted, confirmation page displayed",
  "confidence": 0.95
}
```

**Fallback if AI is unavailable**: The trigger type is mapped directly: click -> "click", keypress -> "type", url_change -> "navigate", app_switch -> "navigate", periodic -> "wait".

### AI Prompt 3: Why Was This Step Necessary? (Step Reasoning)

**When**: For every capture in a sequence
**Temperature**: 0.3
**Max response**: 600 tokens

**What goes into the prompt**:
- The step number and total steps (e.g., "Step 5 of 12")
- The detected action (from Prompt 2, e.g., `click on "Submit Assignment button"`)
- The detected intent (from Prompt 1, e.g., "Submit homework assignment")
- The app name
- The last 3 steps' actions and intents (for context)
- The first 500 characters of text from the previous screenshot
- The first 500 characters of text from the current screenshot

**The exact prompt template**:

```
Generate detailed reasoning for why this step was taken in a workflow.

## Current Step
- **Step 5 of 12**
- **Action**: click on "Submit Assignment button"
- **Detected Intent**: Submit homework assignment
- **App**: Google Chrome

## Previous Steps (for context)
  2. navigate - Navigate to Canvas course page
  3. click - Select assignment from list
  4. type - Enter assignment text

## Screen States
**Before this step:**
[first 500 chars of previous screenshot's OCR text]

**After this step:**
[first 500 chars of current screenshot's OCR text]

## Task
Explain why this step is necessary and what alternatives exist.

## Output Format
Return a JSON object:
{
  "reasoning": "Detailed explanation of why this step was taken",
  "expected_before": "Description of expected screen state before",
  "expected_after": "Description of expected screen state after",
  "alternative_approaches": ["Alternative way 1", "Alternative way 2"],
  "skip_conditions": ["Condition when this step could be skipped"],
  "critical": true or false
}

## Example
[Example of submitting an assignment with reasoning, expected states, alternatives, and skip conditions]

Now analyze this step:
```

**What comes back from Grok** (example):
```json
{
  "reasoning": "User clicked the Submit button to finalize the assignment submission. This is the final step after entering the assignment text.",
  "expected_before": "Assignment page with text entered, Submit button enabled",
  "expected_after": "Confirmation page showing 'Assignment Submitted Successfully'",
  "alternative_approaches": ["Press Enter key after selecting submit", "Use keyboard shortcut Cmd+Enter"],
  "skip_conditions": ["Assignment already submitted", "Submission deadline passed"],
  "critical": true
}
```

### AI Prompt 4: What Tasks Are In This Sequence? (Task Detection)

**When**: After all individual steps have been analyzed, if the sequence has 2-50 captures
**Temperature**: 0.3
**Max response**: 1000 tokens
**Skipped for sequences over 50 captures** (uses rule-based detection instead, for cost control)

**What goes into the prompt**:
- A numbered list of all steps, each showing: the app name, the detected action + target, and the first 100 characters of OCR text

**The exact prompt template**:

```
Analyze this sequence of 12 steps and identify task boundaries.

## Steps
1. [Google Chrome] click - "Canvas Learning Management System Dashboard Courses..."
2. [Google Chrome] navigate on Course page link - "CS101 Introduction to Programming..."
3. [Google Chrome] click on Assignments tab - "Assignments Module 1 Module 2..."
...

## Task
Identify:
1. Where one task ends and another begins
2. Meaningful names for each task segment
3. Subtasks within larger tasks
4. Reusable patterns that appear across different tasks

## Output Format
Return a JSON object:
{
  "tasks": [
    {
      "name": "Human-readable task name",
      "start_step": 1,
      "end_step": 8,
      "intent": "What the user was trying to accomplish",
      "subtasks": [{"name": "Subtask name", "steps": [1, 2, 3]}],
      "confidence": 0.0 to 1.0
    }
  ],
  "reusable_patterns": [
    {
      "name": "Pattern name",
      "step_ranges": [[1, 3]],
      "description": "What this pattern accomplishes"
    }
  ]
}

## Examples of Task Boundaries
[Guidelines about time gaps, app switches, completion signals, context discontinuity]

## Example Output
[Example showing "Submit CS101 Homework" task with subtasks]

Now analyze the sequence:
```

### AI Prompt 5: What Are the Sub-Steps? (Subtask Identification)

**When**: For each detected task from Prompt 4, if it has at least 2 steps
**Temperature**: 0.3
**Max response**: 800 tokens
**Skipped for tasks over 30 steps** (uses rule-based grouping instead)

**What goes into the prompt**:
- The task name and intent
- Each step's position, action, intent, and app name
- Any previously identified patterns from other tasks (so it can recognize "you did this same thing before")

**The exact prompt template**:

```
Identify subtasks and reusable patterns within this task.

## Task
- **Name**: Submit CS101 Homework
- **Intent**: Submit completed programming assignment to Canvas

## Steps
1. [Google Chrome] click on Dashboard link - Navigate to Canvas
2. [Google Chrome] navigate on Course page - Go to course page
3. [Google Chrome] click on Assignments tab - Find assignment
...

## Known Patterns (from other tasks)
- "Canvas Navigation": Navigate to a specific course on Canvas LMS

## Task
1. Break down the task into logical subtasks
2. Identify steps that form reusable patterns
3. Match any steps to existing patterns from other tasks
4. Name subtasks clearly and concisely

## Output Format
{
  "subtasks": [
    {
      "name": "Clear, action-oriented name",
      "steps": [1, 2, 3],
      "intent": "What this subtask accomplishes",
      "is_reusable": true or false,
      "matches_pattern": "Name of existing pattern" or null
    }
  ],
  "new_patterns": [
    {
      "name": "Pattern name",
      "steps": [1, 2, 3],
      "description": "What this pattern does",
      "apps_involved": ["Safari", "Finder"]
    }
  ]
}

## Guidelines
- Subtasks should be 2-5 steps
- Common patterns: login, navigation, file upload, form filling, search
- Names should use action verbs (Navigate, Upload, Submit, Search)

Now identify subtasks:
```

### AI Prompt 6: Batch Analysis (Alternative Mode)

There's also a batch prompt that can analyze multiple captures at once instead of one at a time. It's used for efficiency when processing many captures together.

**What goes into it**: A list of captures, each with:
- Timestamp
- App name, window title, URL
- Trigger type
- First 300 characters of OCR text

It asks Grok to identify the action, intent, and reasoning for each capture and to name the overall task the captures belong to.

---

## Part 8: The Processing Pipeline Order

Here's the exact order everything happens in the cloud, as orchestrated by the main worker handler:

```
For each capture in the SQS message:
  1. Run OCR (Textract reads text from the screenshot)
  2. Fetch the capture's app info and URL from the database
  3. Extract context (screen state, app category, UI elements, keywords)
  4. Save processed data back to the capture record

After ALL captures in the batch are processed:
  For each unique user in the batch:
    5. Run task boundary detection (rule-based, groups captures into tasks)
    6. Build sequences (order captures within tasks, split by 5-min gaps)

    If understanding layer is enabled AND new sequences were created:
      For each new sequence (max 5 per batch, for cost control):
        7. AI Step 1: Detect actions (compare before/after OCR text)
        8. AI Step 2: Infer intents (what was the user trying to do)
        9. AI Step 3: Generate reasoning (why this step, alternatives, skip conditions)
        10. AI Step 4: Detect task boundaries within the sequence
        11. AI Step 5: Identify subtasks and reusable patterns
        12. Save all AI results to SequenceStep records in the database
```

---

## Part 9: What Is Stored at the End

### In the PostgreSQL Database

**Capture** (one row per screenshot):
| Field | What it contains |
|---|---|
| `id` | Unique identifier |
| `userId` | Which user this belongs to |
| `timestamp` | When it was taken (milliseconds) |
| `screenshotUrl` | CloudFront URL to the image in S3 |
| `screenshotHash` | SHA-256 hash for deduplication |
| `activeApp` | JSON: `{bundle_id, name, window_title}` |
| `activeUrl` | Full browser URL |
| `triggerType` | click, keypress, app_switch, url_change, periodic, manual |
| `mousePosition` | JSON: `{x, y}` |
| `keyboardModifiers` | JSON: list of modifier keys held |
| `screenDimensions` | JSON: `{width, height, scale}` |
| `ocrText` | All the text extracted from the screenshot |
| `uiElements` | JSON: array of detected buttons, links, inputs with positions |
| `screenState` | form, list, detail, loading, error, confirmation, login, modal, navigation, unknown |
| `appCategory` | browser, editor, terminal, communication, productivity, media, finance, development, system, other |
| `processedAt` | When OCR/context processing finished |
| `taskId` | Which task this capture belongs to |
| `sequenceId` | Which sequence this capture is part of |
| `positionInSequence` | Order number within the sequence (1, 2, 3...) |

**Task** (one row per identified workflow):
| Field | What it contains |
|---|---|
| `id` | Unique identifier |
| `userId` | Which user |
| `name` | Auto-generated name like "Google Chrome - github.com" |
| `description` | Optional text description |
| `parentTaskId` | For subtask hierarchy (a task can have a parent) |
| `intent` | AI-generated: WHY this task exists |
| `appContexts` | JSON: list of app bundle IDs used in this task |
| `urlPatterns` | JSON: list of website domains visited |
| `firstOccurrence` | When this task was first detected |
| `lastOccurrence` | When this task was last detected |
| `occurrenceCount` | How many times it has happened |
| `isReusablePattern` | Whether AI identified this as a repeatable pattern |
| `confidence` | 0-1 detection confidence |
| `userVerified` | Whether the user confirmed this task grouping |

**Sequence** (one row per execution of a task):
| Field | What it contains |
|---|---|
| `id` | Unique identifier |
| `taskId` | Which task this is an execution of |
| `userId` | Which user |
| `startedAt` | When this execution started |
| `endedAt` | When this execution ended |
| `stepCount` | Number of captures/steps |

**SequenceStep** (one row per step, filled by AI):
| Field | What it contains |
|---|---|
| `id` | Unique identifier |
| `sequenceId` | Which sequence |
| `captureId` | Which capture this step corresponds to |
| `position` | Order in the sequence (1, 2, 3...) |
| `action` | JSON: `{type: "click"/"type"/"navigate"/..., target: "Submit button", value: "typed text"}` |
| `intent` | AI answer: what the user was trying to do at this moment |
| `reasoning` | AI answer: why this step was necessary |
| `expectedBefore` | AI answer: what the screen should look like before this step |
| `expectedAfter` | AI answer: what the screen should look like after this step |
| `alternativeTargets` | AI answer: JSON array of other ways to accomplish this step |
| `skipConditions` | AI answer: JSON array of conditions when this step can be skipped |

**Question** (AI clarification questions to the user):
| Field | What it contains |
|---|---|
| `questionType` | "task_id", "intent", or "context" |
| `questionText` | The actual question |
| `suggestedAnswers` | JSON array of possible answers |
| `status` | pending, answered, expired, dismissed |
| `answer` | The user's response |

**ApiUsage** (cost tracking):
| Field | What it contains |
|---|---|
| `service` | "grok" |
| `operation` | "intent_inference", "action_detection", "step_reasoning", "task_detection", "subtask_identification" |
| `model` | "grok-4-1-fast" |
| `inputTokens` | How many tokens were sent to the AI |
| `outputTokens` | How many tokens the AI returned |
| `costCents` | Cost in US cents |
| `latencyMs` | How long the AI call took |
| `success` | Whether it worked |

### In Amazon S3

Compressed WebP screenshots, stored at paths like:
`userId/captures/2024/01/15/1705312345000-abc123.webp`

Accessible via CloudFront CDN URLs.

### In PostgreSQL (pgvector Semantic Search)

Tasks and platforms are indexed with OpenAI `text-embedding-3-small` embeddings (512-dim) stored in pgvector columns for cosine similarity search. This enables semantic search across:
- Task names and descriptions
- Platform names and knowledge
- Falls back to PostgreSQL `ILIKE` when embeddings are unavailable

---

## Part 10: How the Data Is Consumed

The MCP API (Model Context Protocol) endpoints let AI agents query this data:

- **search-workflows**: Search across all captured workflows by keyword, app, time range, etc.
- **get-task-details**: Get the step-by-step breakdown of a specific task, including the AI-generated intent, reasoning, and alternatives for each step.

Authentication is via user-generated API keys (stored as SHA-256 hashes in the `api_keys` table).

This is how an AI agent can ask "how does this user submit homework on Canvas?" and get back a detailed, ordered sequence of steps with explanations for each one.
