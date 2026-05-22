# Security Policy

## Supported Versions

Only the latest release receives security patches.

| Version | Supported |
|---------|-----------|
| 0.1.x   | Yes       |

## Reporting a Vulnerability

**Do NOT open a public GitHub issue for security vulnerabilities.**

Please report security vulnerabilities via email to **security@nimbusai.cloud**.

### What to Include

- A description of the vulnerability
- Step-by-step reproduction instructions
- Impact assessment (what an attacker could achieve)
- Affected components (e.g., Electron main process, backend API, MCP server)
- Any proof-of-concept code or screenshots

### Response Timeline

- **Acknowledgement**: Within 48 hours of your report
- **Triage**: Within 7 days we will assess severity and confirm the issue
- **Fix timeline**: Depends on severity — critical issues are prioritized for immediate patching

## Scope

The following are considered in-scope vulnerabilities:

- Authentication or authorization bypass (Supabase Auth, JWT tokens, API keys)
- Data exposure — screenshots, API keys, or auth tokens leaking to unauthorized parties
- Privacy filter bypass — capturing blocked apps, blocked URLs, or private browsing sessions
- Remote code execution via the Electron app
- MCP API abuse beyond rate limits or unauthorized data access
- Cross-site scripting or injection in the renderer process
- Insecure storage of sensitive data (API keys, tokens, credentials)

## Out of Scope

The following are considered out of scope:

- Denial of service against the cloud API (rate-limited by design)
- Social engineering attacks
- Issues requiring physical access to an unlocked machine
- Vulnerabilities in third-party dependencies (please report upstream and notify us)

## PGP Key

Encrypted reports are not currently supported. We plan to add PGP support in the future.

## Disclosure Policy

We follow a **coordinated disclosure** process:

- Reporters are given **90 days** from the initial report before public disclosure is permitted.
- We will work with reporters to agree on a disclosure date once a fix is available.
- Reporters will be credited in release notes with their permission.
- If a fix cannot be completed within 90 days, we will negotiate an extended timeline with the reporter.
