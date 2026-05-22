# Order: 1
# Depends on: None
# Parallel group: 01-create-readme
# COMPLETED

## Summary
Create a SECURITY.md file at the project root following industry-standard responsible disclosure practices.

## Why This Matters
No SECURITY.md exists. Without one, security researchers have no way to report vulnerabilities privately. They may default to filing public GitHub issues, exposing vulnerabilities before they are patched. This is especially critical for an Electron app that captures screenshots, handles API keys via `safeStorage`, and syncs data to cloud services. Electron apps are a known target for security researchers due to their large attack surface (Node.js + Chromium + native modules).

## Current State

**Missing:**
- No `/SECURITY.md` exists anywhere in the project.
- No documented vulnerability reporting process.

**Security-sensitive areas in the codebase:**
- API key storage via Electron `safeStorage` (`src/main/ai/api-key-service.ts`)
- Supabase Auth tokens (`src/main/auth/`)
- Screenshot data in transit and at rest (S3, local SQLite)
- MCP API key generation and hashing (`backend/src/handlers/api-keys/`)
- Privacy filter logic (`src/main/capture/privacy-filter.ts`)
- JWT token handling (`backend/src/lib/auth.ts`)
- CORS configuration (`backend/serverless.yml`)

**Reference examples:**
- Electron's own SECURITY.md: `https://github.com/electron/electron/blob/main/SECURITY.md`
- GitHub's recommended format: `https://docs.github.com/en/code-security/getting-started/adding-a-security-policy-to-your-repository`

## Steps

1. **Create `/Users/mahmoudabouzeid/Desktop/Nimbus/SECURITY.md`** with the following sections:

2. **Supported Versions** table:
   - List the current version (0.1.0) and its support status.
   - State that only the latest release receives security patches.
   - Format as a markdown table:
     ```
     | Version | Supported |
     |---------|-----------|
     | 0.1.x   | Yes       |
     ```

3. **Reporting a Vulnerability** section:
   - Provide a dedicated email: `security@nimbusai.cloud` (must be set up -- coordinate with CT-01-verify-support-email).
   - Explicitly state: "Do NOT open a public GitHub issue for security vulnerabilities."
   - Describe what to include in the report: description, reproduction steps, impact assessment, affected components.
   - Expected response timeline: acknowledge within 48 hours, triage within 7 days, fix timeline depends on severity.

4. **Scope** section -- what counts as a vulnerability:
   - Authentication or authorization bypass
   - Data exposure (screenshots, API keys, tokens leaking)
   - Privacy filter bypass (capturing blocked apps/URLs)
   - Remote code execution via the Electron app
   - MCP API abuse beyond rate limits
   - Cross-site scripting or injection in the renderer process

5. **Out of Scope** section:
   - Denial of service against the cloud API (rate-limited by design)
   - Social engineering
   - Issues requiring physical access to an unlocked machine
   - Vulnerabilities in third-party dependencies (report upstream, notify us)

6. **PGP Key** section (optional):
   - If a PGP key is available, include the public key or a link to it.
   - If not, state: "Encrypted reports are not currently supported. We plan to add PGP support in the future."

7. **Disclosure Policy** section:
   - State the coordinated disclosure timeline: 90 days from report to public disclosure.
   - Credit reporters in release notes (with their permission).

8. **Add `security@nimbusai.cloud` to the email setup task** (coordinate with `UX & Polish/CT-01-verify-support-email.md`).

## Verification
1. `/Users/mahmoudabouzeid/Desktop/Nimbus/SECURITY.md` exists and renders correctly.
2. The email address `security@nimbusai.cloud` is referenced (actual mailbox setup is a separate task).
3. GitHub recognizes the file (it should appear in the repository's "Security" tab under "Security policy").
4. The scope section covers all security-sensitive areas listed in "Current State".

## Estimated Effort
30-45 minutes.
