# Performance Optimization Suggestions

Nimbus does a lot of work in the background while recording: taking screenshots, shrinking them, checking which app is open, sending images to AI, and syncing everything to the cloud. This document lists concrete changes we can make to reduce CPU usage (and heat/fan noise) without seriously affecting what Nimbus delivers.

Each section is ordered by how much CPU it uses — biggest offenders first.

---

## 1. Image Compression

**What it does now:** Every time Nimbus takes a screenshot, it shrinks the image down to fit within 1920 pixels wide, then converts it from a raw format into a compressed format called WebP at quality level 80 (out of 100). This conversion is the single most CPU-heavy thing Nimbus does — it happens on every single capture, and at the default 3-second interval, that's about 1,200 times per hour.

### A. Lower the image quality from 80 to 60

**What changes:** The compressed image will be slightly lower fidelity — think of it like saving a photo at "good" instead of "great" quality.

**Why it helps:** Lower quality means the encoder does less work to squeeze the image down. It doesn't have to try as hard to preserve fine detail, so it finishes faster.

**How much it saves:** Roughly 30–40% faster per image. Over an hour of recording, this saves around 30–50 seconds of pure computation.

**What you'd notice:** For screenshots of apps, text, and UIs — basically nothing. WebP at quality 60 still looks sharp for flat colors, text, and UI elements. You'd only see a difference if you zoomed into a photograph or a gradient, which is rare in workflow screenshots. The file sizes would also be smaller, which means faster uploads and less storage used.

### B. Tell the encoder to work faster (lower "effort")

**What changes:** The image encoder has a speed dial — currently it's at the middle setting. We'd turn it toward the "fast" end.

**Why it helps:** At a lower effort setting, the encoder takes shortcuts when compressing. The result is a slightly larger file, but the encoding finishes significantly faster. Think of it like packing a suitcase: you can either carefully fold everything to fit perfectly (slow) or just toss things in (fast). Both get the job done.

**How much it saves:** Roughly 20–30% faster per image. Over an hour, about 20–35 seconds of CPU saved.

**What you'd notice:** Nothing visible. The screenshots look identical. The files are about 5–10% larger, but we're talking about going from ~150KB to ~160KB per screenshot — negligible for storage and upload speed.

---

## 2. Screen Capture

**What it does now:** Every 3 seconds (plus on clicks, key presses, and app switches), Nimbus asks the operating system for a screenshot. It receives a raw image, converts it into a standard image format (PNG), then checks whether this frame looks the same as recent frames (to avoid storing duplicates). The PNG conversion and duplicate check happen on every capture.

### D. Use JPEG instead of PNG as the intermediate format

**What changes:** Right now, the raw screenshot is converted to PNG (a lossless format — perfect quality, but slow to create). We'd switch to JPEG (slightly lossy, but much faster to create). This is just the *intermediate* step — the final stored image is still WebP either way.

**Why it helps:** Creating a PNG from a raw screenshot takes significant CPU time because PNG uses lossless compression (it tries to preserve every single pixel perfectly). JPEG is faster because it's allowed to approximate. Since we're going to compress it to WebP immediately after anyway, the intermediate format doesn't need to be perfect.

**How much it saves:** Roughly 40–60% faster for this specific step. Over an hour, about 15–30 seconds of CPU saved.

**What you'd notice:** Nothing — the final output is WebP either way. The intermediate JPEG is just a temporary step that gets thrown away. There's a small risk that the duplicate-detection check (which compares frames to avoid storing the same screenshot twice) might behave slightly differently with JPEG artifacts, but this would need testing to confirm.

### E. Move capture and compression to a background thread

**What changes:** Right now, the screenshot capture and image compression happen on the same thread that runs the rest of the app (managing windows, responding to clicks, etc.). We'd move this heavy work to a separate background thread.

**Why it helps:** This doesn't reduce the total amount of CPU work — your computer does the same amount of computation. But it spreads the work across CPU cores instead of piling everything onto one core. The main benefit: the Nimbus app itself stays responsive during recording instead of briefly stuttering every time a screenshot is processed.

**How much it saves:** No reduction in total CPU usage. But it reduces the *peak* load on the main core, which can reduce thermal throttling (when one core gets very hot, the system slows it down, which makes everything feel sluggish). In practice, this could make the fan spin slightly less aggressively because the heat is distributed.

**What you'd notice:** The app would feel smoother during recording — less micro-stuttering. The overall CPU usage on your machine would be about the same, but it would be spread more evenly.

---

## 3. Window Polling (which app is in the foreground?)

**What it does now:** Every 500 milliseconds (twice per second), Nimbus checks which app is currently in the foreground. It does this by asking macOS "what's the active window right now?" This is individually cheap (~5–15ms per check), but it runs 7,200 times per hour, adding up to 36–108 seconds of CPU per hour.

### F. Check every 1.5 seconds instead of every 0.5 seconds

**What changes:** Instead of checking the active app twice per second, check once every 1.5 seconds.

**Why it helps:** Cuts the number of checks by two-thirds. Instead of 7,200 checks per hour, it's 2,400.

**How much it saves:** About 24–72 seconds of CPU per hour eliminated.

**What you'd notice:** If you switch apps very quickly (e.g., Command-Tab back and forth in under a second), Nimbus might not catch the intermediate app. But in practice, people don't meaningfully work in an app for less than 1.5 seconds. For the purpose of tracking workflows ("user was in Chrome, then switched to Figma"), this resolution is more than enough. The current 0.5-second check was likely set conservatively and is overkill for what the system needs.

---

## 4. AI Analysis Calls

**What it does now:** After the first 30 seconds of recording, every 5 screenshots Nimbus sends a batch of images to the Gemini AI to analyze what the user is doing. At the default 3-second capture interval, that's a batch sent every 15 seconds — about 240 AI calls per hour. Each call involves preparing 5 screenshots: loading them from disk, converting them to a text format the AI can read (this is the CPU-heavy part), then sending them over the network.

### H. Shrink screenshots before sending them to AI (1920px → 800px)

**What changes:** Before sending screenshots to the AI, resize them to 800 pixels wide. Currently, the full 1920px images are sent.

**Why it helps:** Two big wins. First, converting a smaller image to the text format the AI reads is much faster (less data to process). Second, the AI receives a smaller input, which means faster responses and lower API costs (AI services charge based on how much data you send them).

**How much it saves:** About 50–60% less CPU spent on preparing images for AI. Plus noticeably faster AI responses and lower token costs. Over an hour, roughly 30–40 seconds of CPU saved.

**What you'd notice:** Nothing. AI vision models are designed to understand images at much lower resolutions than 1920px. At 800px, the AI can still clearly see which app is open, what buttons are visible, what text is on screen, and what the user is doing. This is probably the single best "free" optimization — it saves CPU, saves money on AI costs, and the AI's output quality stays the same.


## 5. URL Polling (what website is open?)

**What it does now:** When a browser is the active app, Nimbus runs a small script every 1 second to ask the browser "what URL is in the address bar?" This works by launching a tiny helper program (AppleScript) each time, which is relatively slow to start up — the script itself runs fast, but the overhead of launching it is the bottleneck. Results are cached for 900ms to avoid redundant checks.

### J. Check every 3 seconds instead of every 1 second

**What changes:** Poll the browser URL every 3 seconds instead of every 1 second.

**Why it helps:** Two-thirds fewer helper program launches. Each launch has startup overhead regardless of how simple the script is.

**How much it saves:** Small in absolute terms — about 4–7 seconds of CPU per hour. URL polling is already a minor contributor.

**What you'd notice:** If you navigate to a new page, it might take up to 3 seconds for Nimbus to notice the URL changed. For workflow tracking ("user went from Gmail to Google Docs"), this delay is irrelevant. The current 1-second poll was set aggressively and isn't needed for the level of detail Nimbus captures.

---

## Summary: Easiest wins ranked by effort vs. impact

| # | Change | Lines of code | CPU saved per hour | Risk |
|---|--------|--------------|-------------------|------|
| 1 | **H.** Shrink images to 800px before AI | ~5 lines | ~35s + API cost savings | None |
| 2 | **F.** Window poll 500ms → 1500ms | 1 line | ~48s | None |
| 3 | **G.** AI calls every 10 captures instead of 5 | 1 line | ~60s | Slightly slower understanding updates |
| 4 | **A.** WebP quality 80 → 60 | 1 line | ~40s | None for UI screenshots |
| 5 | **B.** WebP encoder effort: fast mode | 1 line | ~28s | None (slightly larger files) |
| 6 | **J.** URL poll 1s → 3s | 1 line | ~5s | None |
| 7 | **D.** JPEG intermediate instead of PNG | ~10 lines | ~22s | Needs testing with duplicate detection |
| 8 | **E.** Background thread for capture | ~50-100 lines | 0 (smoother app) | Code complexity |
| 9 | **I.** 3 screenshots per AI call instead of 5 | 1 line | ~24s | Less visual context; don't combine with G |

Doing items 1–5 alone would cut roughly **210 seconds of CPU work per hour** — over 3 minutes of computation eliminated from every hour of recording.
