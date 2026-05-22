# Order: 1
# Depends on: None
# Parallel group: 01-verify-lambda-deployments, CT-01-setup-database-backups, CT-01-setup-production-environment

## Status

**COMPLETED**

## Changes Made

1. **`backend/package.json`**: Changed `"build": "tsc || true"` to `"build": "tsc"`. Removed the now-redundant `"build:strict": "tsc"` script since `build` itself enforces type checking.
2. **`CLAUDE.md`**: Updated the Backend commands section to show `npm run build` as "Compile TypeScript (fails on type errors)" and removed the `build:strict` line. Updated the "Important Notes" section to reflect that `npm run build` now runs `tsc` directly and blocks deploys on type errors.
3. **`docs/SYSTEM-OVERVIEW.md`**: No changes needed -- no references to `tsc || true` or `build:strict` existed.

No TypeScript errors needed fixing -- `tsc` already passed cleanly with exit code 0 under the existing loose tsconfig (`strict: false`, `noImplicitAny: false`).

## Summary

Fix all TypeScript errors in the backend and change the build script from `tsc || true` to `tsc` so that broken code can never be silently deployed.

## Why This Matters

The backend `package.json` defines the build script as `tsc || true`, which means TypeScript compilation **always succeeds** regardless of type errors. This is explicitly called out in `CLAUDE.md`: "Backend build uses `tsc || true` (ignores type errors)."

This means:
- **Broken code can be deployed to production.** A developer (or automated pipeline) runs `npm run deploy:prod`, which calls `npm run build && serverless deploy --stage prod`. The build step always passes, so even code with type errors gets bundled and deployed.
- **Type safety is theater.** The tsconfig already has `strict: false`, `noImplicitAny: false`, `noImplicitReturns: false`, and `noUnusedLocals: false`. Combined with `|| true`, there is effectively zero compile-time safety.
- **Regressions are invisible.** If a Prisma schema change makes a handler's types invalid, or a refactor breaks an import, the deployment succeeds and the error only surfaces at runtime (as a 500 error in production).

The `build:strict` script exists (`tsc` without `|| true`) but is not used by the deploy scripts.

## Current State

### Backend tsconfig.json (`backend/tsconfig.json`)

```json
{
  "compilerOptions": {
    "strict": false,
    "noImplicitAny": false,
    "noEmitOnError": false,
    "noUnusedLocals": false,
    "noUnusedParameters": false,
    "noImplicitReturns": false,
    "noFallthroughCasesInSwitch": true
  }
}
```

### Backend package.json (`backend/package.json`)

```json
{
  "scripts": {
    "build": "tsc || true",
    "build:strict": "tsc",
    "deploy:dev": "npm run build && serverless deploy --stage dev",
    "deploy:staging": "npm run build && serverless deploy --stage staging",
    "deploy:prod": "npm run build && serverless deploy --stage prod"
  }
}
```

Note: Serverless Framework v4 with `serverless-esbuild` (or the built-in esbuild integration) actually bundles the source TypeScript directly. The `tsc` step is a type-checking pass, not the actual bundler. esbuild strips types without checking them. This means even if `tsc` fails, esbuild may still produce working JavaScript -- but this is not guaranteed, especially for missing imports or structural type errors.

### Key files

| File | Relevance |
|------|-----------|
| `backend/package.json` | Build and deploy scripts |
| `backend/tsconfig.json` | TypeScript configuration |
| `backend/src/handlers/**/*.ts` | All Lambda handler files |
| `backend/src/lib/**/*.ts` | Shared utility files |

## Steps

1. **Run `build:strict` to identify all existing errors**
   ```bash
   cd backend
   npm run build:strict 2>&1 | tee /tmp/backend-type-errors.txt
   ```
   Review the output. Categorize errors into:
   - **Missing types / implicit any**: Add explicit types or type assertions.
   - **Unused variables/imports**: Remove them or prefix with `_`.
   - **Null/undefined safety**: Add null checks or use optional chaining.
   - **Import errors**: Fix import paths or missing dependencies.
   - **Prisma type mismatches**: Regenerate Prisma client (`npm run db:generate`) and update handler code.

2. **Fix all TypeScript errors**
   Work through the errors file by file. Common patterns to expect:
   - Handler parameters typed as `any` -- add `APIGatewayProxyEvent` and `Context` types.
   - Prisma query results used without null checks.
   - Error objects caught as `unknown` but accessed as `Error`.
   - Missing return types on handler functions.
   - Unused imports from refactoring.

   Do NOT enable `strict: true` in tsconfig yet. The goal is to make the current loose configuration pass cleanly first. Enabling strict mode is a separate, larger effort.

3. **Change the build script**
   In `backend/package.json`, change:
   ```json
   "build": "tsc || true"
   ```
   to:
   ```json
   "build": "tsc"
   ```
   This makes all three deploy scripts (`deploy:dev`, `deploy:staging`, `deploy:prod`) fail if there are type errors.

4. **Remove the `build:strict` script (now redundant)**
   Since `build` is now strict by default, `build:strict` is redundant. Either remove it or keep it as an alias:
   ```json
   "build": "tsc",
   "build:strict": "tsc"
   ```

5. **Verify the full deploy pipeline**
   ```bash
   cd backend
   export $(grep -v '^#' ../.env | grep -v '^$' | xargs)
   npm run deploy:dev
   ```
   Confirm:
   - `tsc` passes without errors.
   - Serverless deployment succeeds.
   - A quick curl test of 2-3 endpoints returns expected responses.

6. **Add a CI check (if CI exists)**
   If the project has a GitHub Actions or similar CI pipeline, ensure the backend build step runs `npm run build` (which now fails on errors). This prevents PRs with type errors from being merged.

7. **Update CLAUDE.md**
   Remove or update the note about `tsc || true` in the CLAUDE.md "Important Notes" and "Backend Deployment Gotchas" sections to reflect the new behavior.

## Verification

- [x] `cd backend && npm run build` exits with code 0 (no type errors).
- [x] `cd backend && npm run build` exits with non-zero code when a deliberate type error is introduced (test by adding `const x: string = 42` to any handler file, then revert).
- [x] `backend/package.json` build script reads `"build": "tsc"` (no `|| true`).
- [x] `npm run deploy:dev` succeeds end to end. (Verified via `01-verify-lambda-deployments.md` — all 31 functions deployed to dev)
- [x] At least 3 endpoints return expected responses after deployment. (Health=200, auth-required=401, CORS=verified — see `01-verify-lambda-deployments.md`)
- [x] `CLAUDE.md` is updated to reflect the new build behavior.

## Estimated Effort

2-6 hours depending on the number of type errors. If `npm run build:strict` currently passes cleanly (it did during the last check), this is a 30-minute task. If there are many errors, budget 4-6 hours for fixes.
