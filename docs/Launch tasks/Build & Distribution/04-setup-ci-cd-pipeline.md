# Order: 4
# Status: COMPLETED
# Depends on: 02-configure-electron-builder, 03-setup-auto-update
# Parallel group: None (this is the final integration task in this track)

## Summary
Create GitHub Actions workflows for PR checks, desktop app build on release, and backend deployment on branch merge.

## Why This Matters
Without CI/CD, every release requires a developer to manually run the full build, sign, notarize, and upload pipeline on their local machine. This is error-prone, not reproducible, and blocks releases on a single person's availability. Automated pipelines also enforce quality gates (lint, typecheck, tests) on every PR, preventing regressions from reaching production.

## What Was Done

### Created 3 GitHub Actions workflows:

1. **`.github/workflows/pr-checks.yml`** — Runs on every PR to `main`/`staging`. Three parallel jobs:
   - **Desktop**: lint + typecheck + format check + tests (uses `npm ci --ignore-scripts` to skip `@electron/rebuild` on Linux CI)
   - **Backend**: typecheck + tests (installs root deps for Prisma generation, then backend deps)
   - **MCP Server**: typecheck

2. **`.github/workflows/desktop-release.yml`** — Triggered by `v*` tags. Builds macOS app on `macos-latest` with:
   - Build-time env vars baked in (API_BASE_URL, SUPABASE_URL, SUPABASE_ANON_KEY, Sentry, PostHog)
   - Sentry source map upload (when SENTRY_AUTH_TOKEN is set)
   - Uploads DMG + ZIP as artifacts and creates a draft GitHub Release
   - Code signing and notarization env vars are commented out (no Apple Developer account yet — enable post-launch)

3. **`.github/workflows/backend-deploy.yml`** — Triggered on push to `staging`/`main` when `backend/` or `prisma/` files change:
   - Runs tests before deploying
   - Deploys to staging or production based on branch
   - Passes all required env vars from serverless.yml (DATABASE_URL, SUPABASE_URL, SUPABASE_JWT_SECRET, S3_CAPTURES_BUCKET, CLOUDFRONT_URL, ALLOWED_ORIGIN, STRIPE_PRO_PRICE_ID)

### Added release convenience scripts to `package.json`:
- `npm run release` — bump patch, push + tag
- `npm run release:minor` — bump minor, push + tag
- `npm run release:major` — bump major, push + tag

### Improvements over original plan:
- **Fixed `npm ci` on Linux**: Root `postinstall` runs `@electron/rebuild --arch=arm64` which fails on Ubuntu CI. All Linux jobs use `npm ci --ignore-scripts`.
- **Added desktop tests**: The original plan noted "no desktop app tests" but 15+ test files exist. PR checks now run `npm run test`.
- **Complete backend env vars**: Original plan only listed DATABASE_URL, DIRECT_URL, SUPABASE_JWT_SECRET. Added SUPABASE_URL, S3_CAPTURES_BUCKET, CLOUDFRONT_URL, ALLOWED_ORIGIN, STRIPE_PRO_PRICE_ID (all required by `serverless.yml`).
- **Removed incorrect `XAI_API_KEY`**: API keys (Grok, Gemini) are stored in AWS SSM Parameter Store, not env vars.
- **Added desktop build-time env vars**: The packaged Electron app has no `.env` — `electron.vite.config.ts` bakes env vars at build time. Release workflow passes API_BASE_URL, SUPABASE_URL, SUPABASE_ANON_KEY, Sentry, and PostHog secrets.
- **Backend uses `working-directory`** instead of `cd backend &&` for deploy steps (cleaner).

## GitHub Secrets to Configure

Before the workflows can run, these secrets must be added in GitHub repository Settings > Secrets and variables > Actions:

### Code Signing & Notarization (post-launch — requires Apple Developer account)
| Secret | Description |
|--------|-------------|
| `CSC_LINK` | Base64-encoded .p12 certificate |
| `CSC_KEY_PASSWORD` | .p12 export password |
| `APPLE_ID` | Apple Developer account email |
| `APPLE_APP_SPECIFIC_PASSWORD` | App-specific password for notarization |
| `APPLE_TEAM_ID` | Apple Developer Team ID |

### Desktop Build-Time (baked into app)
| Secret | Description |
|--------|-------------|
| `PROD_API_BASE_URL` | Production API Gateway endpoint |
| `PROD_SUPABASE_URL` | Production Supabase project URL |
| `PROD_SUPABASE_ANON_KEY` | Production Supabase anon key |
| `SENTRY_DSN` | Sentry DSN for crash reporting |
| `SENTRY_AUTH_TOKEN` | Sentry auth token for source map upload |
| `SENTRY_ORG` | Sentry organization slug |
| `SENTRY_PROJECT` | Sentry project slug |
| `POSTHOG_API_KEY` | PostHog project API key |
| `POSTHOG_HOST` | PostHog ingest host |

### AWS (Backend Deployment)
| Secret | Description |
|--------|-------------|
| `AWS_ACCESS_KEY_ID` | AWS IAM access key for Serverless deploys |
| `AWS_SECRET_ACCESS_KEY` | AWS IAM secret key |

### Backend - Staging Environment
| Secret | Description |
|--------|-------------|
| `STAGING_DATABASE_URL` | Staging PostgreSQL connection string (pooler) |
| `STAGING_DIRECT_URL` | Staging direct DB URL (for migrations) |
| `STAGING_SUPABASE_URL` | Staging Supabase project URL |
| `STAGING_SUPABASE_JWT_SECRET` | Staging Supabase JWT secret |
| `STAGING_S3_CAPTURES_BUCKET` | Staging S3 bucket name |
| `STAGING_CLOUDFRONT_URL` | Staging CloudFront distribution URL |
| `STAGING_ALLOWED_ORIGIN` | Staging CORS allowed origin |
| `STAGING_STRIPE_PRO_PRICE_ID` | Staging Stripe Pro plan price ID |

### Backend - Production Environment
| Secret | Description |
|--------|-------------|
| `PROD_DATABASE_URL` | Production PostgreSQL connection string (pooler) |
| `PROD_DIRECT_URL` | Production direct DB URL |
| `PROD_SUPABASE_URL` | Production Supabase project URL |
| `PROD_SUPABASE_JWT_SECRET` | Production Supabase JWT secret |
| `PROD_S3_CAPTURES_BUCKET` | Production S3 bucket name |
| `PROD_CLOUDFRONT_URL` | Production CloudFront distribution URL |
| `PROD_ALLOWED_ORIGIN` | Production CORS allowed origin |
| `PROD_STRIPE_PRO_PRICE_ID` | Production Stripe Pro plan price ID |

## Release Flow

1. Developer runs `npm run release` (or `release:minor` / `release:major`)
2. `npm version` bumps version in `package.json`, commits, and creates a `v*` tag
3. `git push && git push --tags` pushes to GitHub
4. Tag push triggers **Desktop Release** workflow → builds and uploads to draft release (unsigned until Apple Developer account is set up)
5. Developer reviews the draft release on GitHub and publishes it
6. Published release makes the update available via `electron-updater`

## Verification
1. `.github/workflows/` contains `pr-checks.yml`, `desktop-release.yml`, and `backend-deploy.yml`.
2. Opening a PR triggers the PR Checks workflow and all 3 jobs pass (desktop, backend, mcp-server).
3. All required GitHub Secrets are configured in the repository settings.
4. Pushing a tag `v0.1.0` triggers the Desktop Release workflow which builds and creates a draft GitHub Release with DMG and ZIP attachments (unsigned until Apple Developer account is configured).
5. Merging to `staging` branch with changes in `backend/` triggers the Backend Deploy workflow and deploys to the staging environment.
6. Merging to `main` branch with changes in `backend/` triggers production deployment.
7. The draft release can be published manually after verification, making the update available to `electron-updater`.
