# Apple Developer Account Setup — Master Checklist

**CT- prefix** = you must do this manually.
No prefix = agent or script can handle it.

**Order** = dependency level. Higher orders depend on lower ones completing first.
Tasks at the **same order level** can be done **in parallel**.

---

## Dependency Graph

```
Order 00 (all parallel)
├── CT-Create Developer ID Certificate
├── CT-Record Team ID
└── CT-Create App-Specific Password

Order 01 (all parallel, depend on Order 00)
├── CT-Export .p12 for CI ──────────── depends on: CT-Certificate
└── Configure Code Signing ─────────── depends on: CT-Certificate

Order 02 (all parallel, depend on Order 01)
├── Setup Notarization ─────────────── depends on: Configure Code Signing
├── Test Local Signing ─────────────── depends on: Configure Code Signing
└── CT-Add GitHub Secrets ──────────── depends on: CT-Team ID, CT-App Password, CT-Export .p12

Order 03 (all parallel, depend on Order 02)
├── Update CI/CD Workflow ──────────── depends on: Setup Notarization
└── Test Notarization ──────────────── depends on: Setup Notarization, Test Local Signing

Order 04 (all parallel, depend on Order 03)
├── CT-Verify on Clean Mac ─────────── depends on: Test Notarization
└── Test CI Release Pipeline ───────── depends on: Update CI/CD Workflow, CT-Add GitHub Secrets
```

---

## Order 00 — No Dependencies (do all 3 in parallel)

| Task | Doc | Manual? |
|------|-----|---------|
| Create Developer ID Application certificate | [00-CT-create-developer-id-certificate.md](00-CT-create-developer-id-certificate.md) | CT |
| Record your Team ID | [00-CT-record-team-id.md](00-CT-record-team-id.md) | CT |
| Create App-Specific Password | [00-CT-create-app-specific-password.md](00-CT-create-app-specific-password.md) | CT |

## Order 01 — Depends on Order 00 (do both in parallel)

| Task | Doc | Manual? | Depends on |
|------|-----|---------|------------|
| Export .p12 certificate for CI | [01-CT-export-p12-for-ci.md](01-CT-export-p12-for-ci.md) | CT | CT-Certificate |
| ~~Configure code signing in electron-builder~~ | [01-configure-code-signing.md](01-configure-code-signing.md) | No | CT-Certificate (need identity string) | **DONE** |

## Order 02 — Depends on Order 01 (do all 3 in parallel)

| Task | Doc | Manual? | Depends on |
|------|-----|---------|------------|
| ~~Install & configure notarization~~ | [02-setup-notarization.md](02-setup-notarization.md) | No | Configure Code Signing | **DONE** |
| ~~Test local signed build~~ | [02-test-local-signing.md](02-test-local-signing.md) | No | Configure Code Signing | **DONE** |
| Add GitHub Secrets | [02-CT-add-github-secrets.md](02-CT-add-github-secrets.md) | CT | CT-Team ID, CT-App Password, CT-Export .p12 |

## Order 03 — Depends on Order 02 (do both in parallel)

| Task | Doc | Manual? | Depends on |
|------|-----|---------|------------|
| ~~Update CI/CD workflow~~ | [03-update-ci-cd-workflow.md](03-update-ci-cd-workflow.md) | No | Setup Notarization | **DONE** |
| Test notarized build locally | [03-test-notarization.md](03-test-notarization.md) | No | Setup Notarization, Test Local Signing |

## Order 04 — Depends on Order 03 (do both in parallel)

| Task | Doc | Manual? | Depends on |
|------|-----|---------|------------|
| Verify on a clean Mac | [04-CT-verify-on-clean-mac.md](04-CT-verify-on-clean-mac.md) | CT | Test Notarization |
| Test CI/CD release pipeline | [04-test-ci-release.md](04-test-ci-release.md) | No | Update CI/CD Workflow, CT-Add GitHub Secrets |

---

## Quick Reference

| Credential | Where to find it | Where it goes |
|------------|------------------|---------------|
| Signing identity string | Keychain Access > My Certificates | `electron-builder.yml` `identity` field |
| Team ID | [developer.apple.com/account](https://developer.apple.com/account) > Membership | `APPLE_TEAM_ID` GitHub Secret |
| App-Specific Password | [appleid.apple.com](https://appleid.apple.com) > App-Specific Passwords | `APPLE_APP_SPECIFIC_PASSWORD` GitHub Secret |
| .p12 base64 | Export from Keychain, then `base64 -i file.p12` | `CSC_LINK` GitHub Secret |
| .p12 password | You set this during export | `CSC_KEY_PASSWORD` GitHub Secret |
| Apple ID email | Your Apple account email | `APPLE_ID` GitHub Secret |

## Time Estimate

| Order | Tasks | Time |
|-------|-------|------|
| 00 | 3 parallel CT tasks | ~15 min |
| 01 | 2 parallel tasks | ~15 min |
| 02 | 3 parallel tasks | ~20 min |
| 03 | 2 parallel tasks | ~15 min (notarization wait) |
| 04 | 2 parallel tasks | ~30 min (CI build time) |
| **Total** | | **~1.5–2 hours** |
