# Nimbus Launch Tasks — Master Index

> **55 tasks** across **10 categories**. Tasks prefixed with **CT-** require manual action by the owner (cannot be done by a coding agent).

## Execution Order

Tasks are organized by **Order level** — all tasks at the same order can be done **in parallel**. Higher orders depend on lower ones completing first.

---

## Order 1 — No Dependencies (Start Immediately)

These 39 tasks can ALL run in parallel:

### Security
| # | Task | Agent/CT | File |
|---|------|----------|------|
| 1 | Fix CORS wildcard defaults | Agent | [01-fix-cors-configuration.md](Security/01-fix-cors-configuration.md) |
| 2 | Remove hardcoded fallback URLs | Agent | [01-remove-hardcoded-fallback-urls.md](Security/01-remove-hardcoded-fallback-urls.md) |
| 3 | Harden token storage (safeStorage fallback) | Agent | [01-harden-token-storage.md](Security/01-harden-token-storage.md) |
| 4 | Add API key expiration/TTL | Agent | [01-add-api-key-expiration.md](Security/01-add-api-key-expiration.md) |
| 5 | Add audit logging to API handlers | Agent | [01-add-audit-logging.md](Security/01-add-audit-logging.md) |

### Build & Distribution
| # | Task | Agent/CT | File |
|---|------|----------|------|
| 6 | Fix hardcoded version "0.1.0" | Agent | [01-fix-version-management.md](Build%20%26%20Distribution/01-fix-version-management.md) |
| 7 | **Set up Apple Developer Account** | **CT** | [CT-01-setup-apple-developer-account.md](Build%20%26%20Distribution/CT-01-setup-apple-developer-account.md) |
| 8 | **Design app icon + DMG background** | **CT** | [CT-01-app-icon-and-dmg-design.md](Build%20%26%20Distribution/CT-01-app-icon-and-dmg-design.md) |

### Testing
| # | Task | Agent/CT | File |
|---|------|----------|------|
| 9 | Write backend handler unit tests | Agent | [01-backend-handler-tests.md](Testing/01-backend-handler-tests.md) |
| 10 | Set up + write desktop main process tests | Agent | [01-desktop-main-process-tests.md](Testing/01-desktop-main-process-tests.md) |
| 11 | Set up + write React component tests | Agent | [01-renderer-component-tests.md](Testing/01-renderer-component-tests.md) |

### Code Fixes
| # | Task | Agent/CT | File |
|---|------|----------|------|
| 12 | Replace mock screen selection with real Electron API | Agent | [01-fix-mock-screen-selection.md](Code%20Fixes/01-fix-mock-screen-selection.md) |
| 13 | Implement task executions backend endpoint | Agent | [01-implement-task-executions-endpoint.md](Code%20Fixes/01-implement-task-executions-endpoint.md) |
| 14 | Fix or remove task merge/split stubs | Agent | [01-fix-task-merge-split-stubs.md](Code%20Fixes/01-fix-task-merge-split-stubs.md) |
| 15 | Implement question auto-inference on expiry | Agent | [01-fix-question-auto-inference.md](Code%20Fixes/01-fix-question-auto-inference.md) |
| 16 | Fix support email link (does nothing on click) | Agent | [01-fix-support-email-link.md](Code%20Fixes/01-fix-support-email-link.md) |
| 17 | Clean up 22+ debug console.log statements | Agent | [01-cleanup-console-logs.md](Code%20Fixes/01-cleanup-console-logs.md) |
| 18 | Remove subscription placeholder text | Agent | [01-remove-subscription-placeholder.md](Code%20Fixes/01-remove-subscription-placeholder.md) |

### Legal & Compliance
| # | Task | Agent/CT | File |
|---|------|----------|------|
| 19 | **Create Privacy Policy** | **CT** | [CT-01-create-privacy-policy.md](Legal%20%26%20Compliance/CT-01-create-privacy-policy.md) |
| 20 | **Create Terms of Service** | **CT** | [CT-01-create-terms-of-service.md](Legal%20%26%20Compliance/CT-01-create-terms-of-service.md) |
| 21 | **Choose and add license** | **CT** | [CT-01-choose-and-add-license.md](Legal%20%26%20Compliance/CT-01-choose-and-add-license.md) |
| 22 | **GDPR/CCPA compliance review** | **CT** | [CT-01-gdpr-ccpa-compliance.md](Legal%20%26%20Compliance/CT-01-gdpr-ccpa-compliance.md) |
| 23 | **AI data processing disclosure** | **CT** | [CT-01-data-processing-disclosure.md](Legal%20%26%20Compliance/CT-01-data-processing-disclosure.md) |
| 24 | **Third-party data processor audit** | **CT** | [CT-01-third-party-data-processors.md](Legal%20%26%20Compliance/CT-01-third-party-data-processors.md) |

### Observability
| # | Task | Agent/CT | File |
|---|------|----------|------|
| 25 | Add crash reporting (Sentry) | Agent | [01-add-crash-reporting.md](Observability/01-add-crash-reporting.md) |
| 26 | Add structured logging (desktop + backend) | Agent | [01-add-structured-logging.md](Observability/01-add-structured-logging.md) |
| 27 | Add health check endpoint | Agent | [01-add-health-check-endpoint.md](Observability/01-add-health-check-endpoint.md) |
| 28 | Add sync failure UI indicator | Agent | [01-add-sync-failure-ui-indicator.md](Observability/01-add-sync-failure-ui-indicator.md) |

### Infrastructure
| # | Task | Agent/CT | File |
|---|------|----------|------|
| 29 | Verify all Lambda deployments work | Agent | [01-verify-lambda-deployments.md](Infrastructure/01-verify-lambda-deployments.md) |
| 30 | Fix backend build strictness (`tsc || true`) | Agent | [01-fix-backend-build-strictness.md](Infrastructure/01-fix-backend-build-strictness.md) |
| 31 | **Set up database backups** | **CT** | [CT-01-setup-database-backups.md](Infrastructure/CT-01-setup-database-backups.md) |
| 32 | **Set up production environment** | **CT** | [CT-01-setup-production-environment.md](Infrastructure/CT-01-setup-production-environment.md) |
| 55 | **Set up Google OAuth** | **CT** | [CT-01-setup-google-oauth.md](Infrastructure/CT-01-setup-google-oauth.md) |

### Documentation
| # | Task | Agent/CT | File |
|---|------|----------|------|
| 33 | Create README.md | Agent | [01-create-readme.md](Documentation/01-create-readme.md) |
| 34 | Create SECURITY.md | Agent | [01-create-security-md.md](Documentation/01-create-security-md.md) |

### UX & Polish
| # | Task | Agent/CT | File |
|---|------|----------|------|
| 35 | Verify onboarding + permissions flow | Agent | [01-verify-onboarding-permissions-flow.md](UX%20%26%20Polish/01-verify-onboarding-permissions-flow.md) |
| 36 | Audit loading/empty states across all pages | Agent | [01-loading-empty-states-audit.md](UX%20%26%20Polish/01-loading-empty-states-audit.md) |
| 37 | Add keyboard shortcut hints to UI | Agent | [01-keyboard-shortcut-discoverability.md](UX%20%26%20Polish/01-keyboard-shortcut-discoverability.md) |
| 38 | Add password strength indicator | Agent | [01-password-strength-indicator.md](UX%20%26%20Polish/01-password-strength-indicator.md) |
| 39 | **Verify support@nimbusai.cloud works** | **CT** | [CT-01-verify-support-email.md](UX%20%26%20Polish/CT-01-verify-support-email.md) |

---

## Order 2 — Depends on Order 1

These 8 tasks depend on specific Order 1 items:

| # | Task | Agent/CT | Depends On | File |
|---|------|----------|------------|------|
| 40 | Move Grok key to Secrets Manager | **CT** | AWS access configured | [CT-02-move-grok-key-to-secrets-manager.md](Security/CT-02-move-grok-key-to-secrets-manager.md) |
| 41 | Configure electron-builder | Agent | Apple Developer Account (#7) | [02-configure-electron-builder.md](Build%20%26%20Distribution/02-configure-electron-builder.md) |
| 42 | Set up code signing | Agent | Apple Developer Account (#7) + electron-builder (#41) | [02-setup-code-signing.md](Build%20%26%20Distribution/02-setup-code-signing.md) |
| 43 | Integration tests | Agent | Unit tests (#9-11) | [02-integration-tests.md](Testing/02-integration-tests.md) |
| 44 | Analytics/telemetry (opt-in) | Agent | Privacy policy (#19) | [02-add-analytics-telemetry.md](Observability/02-add-analytics-telemetry.md) |
| 45 | Configure CloudFront CDN | Agent | Production environment (#32) | [02-configure-cloudfront-cdn.md](Infrastructure/02-configure-cloudfront-cdn.md) |
| 46 | Lambda cold start optimization | Agent | Production deployment (#32) | [02-lambda-cold-start-optimization.md](Infrastructure/02-lambda-cold-start-optimization.md) |
| 47 | MCP setup documentation | Agent | MCP server built | [02-mcp-setup-documentation.md](Documentation/02-mcp-setup-documentation.md) |

---

## Order 2 — Documentation (also depends on Order 1)

| # | Task | Agent/CT | Depends On | File |
|---|------|----------|------------|------|
| 48 | User setup guide | Agent | Build/distribution configured | [02-user-setup-guide.md](Documentation/02-user-setup-guide.md) |
| 49 | Troubleshooting guide | Agent | Testing reveals common issues | [02-troubleshooting-guide.md](Documentation/02-troubleshooting-guide.md) |

---

## Order 3 — Depends on Order 2

| # | Task | Agent/CT | Depends On | File |
|---|------|----------|------------|------|
| 50 | Set up notarization | Agent | Code signing (#42) | [03-setup-notarization.md](Build%20%26%20Distribution/03-setup-notarization.md) |
| 51 | Set up auto-update | Agent | electron-builder (#41) + release hosting | [03-setup-auto-update.md](Build%20%26%20Distribution/03-setup-auto-update.md) |
| 52 | Pre-launch smoke tests | Agent | Integration tests (#43) | [03-pre-launch-smoke-tests.md](Testing/03-pre-launch-smoke-tests.md) |

---

## Order 4 — Depends on Order 3

| # | Task | Agent/CT | Depends On | File |
|---|------|----------|------------|------|
| 53 | Set up CI/CD pipeline | Agent | Tests + signing + notarization (#50, #52) | [04-setup-ci-cd-pipeline.md](Build%20%26%20Distribution/04-setup-ci-cd-pipeline.md) |

---

## Order 5 — Final Gate

| # | Task | Agent/CT | Depends On | File |
|---|------|----------|------------|------|
| 54 | **Pre-launch QA checklist** | Agent | ALL other tasks completed | [05-pre-launch-qa-checklist.md](QA/05-pre-launch-qa-checklist.md) |

---

## Summary by Category

| Category | Total | Agent | CT (Manual) |
|----------|-------|-------|-------------|
| Security | 6 | 5 | 1 |
| Build & Distribution | 8 | 5 | 3 |
| Testing | 5 | 5 | 0 |
| Code Fixes | 7 | 7 | 0 |
| Legal & Compliance | 6 | 0 | 6 |
| Observability | 5 | 5 | 0 |
| Infrastructure | 7 | 4 | 3 |
| Documentation | 5 | 5 | 0 |
| UX & Polish | 5 | 4 | 1 |
| QA | 1 | 1 | 0 |
| **Total** | **55** | **41** | **14** |

## Quick Stats
- **41 tasks** can be done by coding agents
- **14 tasks** require your manual action (CT-prefixed)
- **40 tasks** can start immediately (Order 1)
- **Critical path**: Apple Developer Account → electron-builder → code signing → notarization → CI/CD → QA
