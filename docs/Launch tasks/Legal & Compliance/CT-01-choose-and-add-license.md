# Order: 1
# Depends on: None
# Parallel group: CT-01-create-privacy-policy, CT-01-create-terms-of-service, CT-01-gdpr-ccpa-compliance, CT-01-data-processing-disclosure, CT-01-third-party-data-processors

## Summary
Choose a software license for the Nimbus project, create a LICENSE file, and ensure all package manifests and source files are consistent.

## Why This Matters
Without a LICENSE file, the project is in a legally ambiguous state:
- Under copyright law, code without a license is "all rights reserved" by default -- no one can legally use, modify, or distribute it.
- The MCP server package (`packages/mcp-server/package.json`) references "MIT" as its license, but no actual LICENSE file exists. This is a false claim that could create legal confusion.
- Contributors (including AI coding tools) need clarity on what license their contributions fall under.
- If open-sourced, competitors could use the AI processing pipeline. If proprietary, community contributions are limited.
- App store distribution and enterprise adoption often require clear licensing.

## Current State
- **No LICENSE file** exists at the project root.
- **No LICENSE file** exists in `backend/` or `packages/mcp-server/`.
- Root `package.json`: No license field found or set to default.
- `packages/mcp-server/package.json`: Lists `"license": "MIT"` but with no corresponding LICENSE file.
- Source files contain no license headers.
- No Contributor License Agreement (CLA) exists.
- Third-party dependencies are used under various licenses (MIT, Apache-2.0, ISC, etc.) but no audit has been done.

## Steps

1. **Decide on the licensing model:**

   **Option A: Proprietary (closed source)**
   - All rights reserved by Nimbus / the company
   - Users get a license to use the software, not to modify or redistribute
   - Common for commercial desktop apps
   - Protects AI processing logic, prompt templates, and business logic

   **Option B: Open source (MIT or Apache-2.0)**
   - MIT: Maximum permissiveness, minimal restrictions
   - Apache-2.0: Similar to MIT but includes patent grant and contributor terms
   - Anyone can fork, modify, and redistribute (including commercially)
   - AI prompts, processing pipeline, and sync logic become public

   **Option C: Source-available / dual license**
   - Code is visible but usage is restricted (e.g., BSL, SSPL, or custom)
   - Common for developer tools (e.g., Sentry, Elastic, HashiCorp model)
   - Allows transparency without enabling direct competition
   - More complex legally

   **Option D: Split license**
   - MCP server: MIT or Apache-2.0 (encourages ecosystem adoption)
   - Desktop app + backend: Proprietary or source-available
   - Common pattern for products with open protocols

2. **Create the LICENSE file(s):**
   - Place the primary LICENSE file at the project root (`/LICENSE`)
   - If using split licensing, add a LICENSE file in `packages/mcp-server/` and `backend/`
   - Use the exact standard text for established licenses (MIT, Apache-2.0, etc.)
   - For proprietary, draft custom license text (legal counsel recommended)

3. **Update all package.json files:**
   - Root `package.json`: Set `"license"` field
   - `backend/package.json`: Set `"license"` field
   - `packages/mcp-server/package.json`: Update `"license"` field to match actual chosen license

4. **Add license headers to source files** (if required by chosen license):
   - Apache-2.0 requires a header in each source file
   - MIT and proprietary typically do not require headers but it is good practice
   - If adding headers, use an automated tool (e.g., `license-header-checker`)

5. **Audit third-party dependency licenses:**
   - Run `npx license-checker --summary` in root, backend, and mcp-server directories
   - Ensure no GPL-licensed dependencies if choosing proprietary (GPL is viral)
   - Document any copyleft dependencies that need attention

6. **Consider a Contributor License Agreement (CLA):**
   - If accepting external contributions, a CLA clarifies IP ownership
   - Tools like CLA Assistant (GitHub App) automate this
   - Not needed if the project stays internal / single-company

## Key Decisions Required
- Open source, proprietary, source-available, or split license?
- If open source: MIT or Apache-2.0? (MIT is simpler; Apache-2.0 provides patent protection.)
- If proprietary: Draft custom license or use a standard proprietary template?
- Should the MCP server be licensed separately to encourage ecosystem adoption?
- Is a CLA needed for external contributors?
- Are there any GPL-licensed dependencies that would force open-source licensing?
- Does the chosen license affect planned business model (SaaS, per-seat, free tier)?

## Verification
- [ ] LICENSE file exists at project root and contains the chosen license text
- [ ] Root `package.json` has correct `"license"` field
- [ ] `backend/package.json` has correct `"license"` field
- [ ] `packages/mcp-server/package.json` has correct `"license"` field (currently says MIT -- verify this is intentional)
- [ ] If split licensing: each sub-project has its own LICENSE file
- [ ] License headers added to source files if required by chosen license
- [ ] Third-party dependency license audit completed with no conflicts
- [ ] No GPL dependencies present if using proprietary license
- [ ] CLA decision made and documented (implemented if needed)

## Estimated Effort
1-2 days for open-source license selection and file creation. 1-2 weeks if proprietary or source-available (requires legal counsel for custom license text). Add 1 day for dependency audit.
