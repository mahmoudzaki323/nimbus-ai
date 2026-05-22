# Handoff: Backend Lambda Deployment Is Broken

## The Problem

Deleting workflows from the Electron desktop app fails with "Internal server error". But the real issue is that **ALL backend Lambda functions are broken** — not just the delete endpoint. Every Lambda crashes on initialization.

## What We Know

### Error Timeline

1. **Original error (pre-fix attempt)**: `Cannot find package 'zod' imported from /var/task/dist/lib/validation.js`
   - The `serverless.yml` had `!node_modules/**` in its package patterns, excluding all runtime dependencies from the Lambda zip
   - Lambda functions had zero dependencies packaged — no zod, no jose, no prisma, nothing

2. **After switching to Serverless Framework v4 built-in esbuild bundling**: `Dynamic require of "node:path" is not supported`
   - esbuild bundles the Prisma generated client (which is CJS with `require()` calls) into an ESM output format
   - The Prisma runtime (`client.js`) does `require("node:path")` which becomes a `__require2()` shim in ESM that fails at runtime
   - Stack trace: `../src/generated/prisma/runtime/client.js` → `../src/generated/prisma/index.js` → `/src/lib/db.ts:1`

### Current `serverless.yml` Config

```yaml
build:
  esbuild:
    bundle: true
    minify: false
    sourcemap: true
    target: node20
    platform: node
    format: esm
```

Handlers point to `src/` (e.g., `src/handlers/workflows/delete.handler`), and the Serverless v4 built-in esbuild compiles TypeScript directly.

Functions deploy successfully (4.5-13MB each) but crash at runtime due to the Prisma CJS/ESM conflict.

### The Prisma Import Chain

- `backend/src/lib/db.ts` imports from `'../../../src/generated/prisma/index.js'` (relative path to root project's generated client)
- Two other files also import Prisma types: `backend/src/handlers/analyses/batch.ts` and `backend/src/handlers/tasks/batch.ts`
- The generated Prisma client at `/Users/mahmoudabouzeid/Desktop/Nimbus/src/generated/prisma/` is CJS (`Object.defineProperty(exports, "__esModule", { value: true })`)
- Its `runtime/client.js` uses `require("node:path")`, `require("node:fs")`, etc.

### What Needs to Happen

The core problem: **Prisma's generated client is CJS and uses dynamic `require()` calls for Node built-ins. When esbuild bundles it into ESM format, these `require()` calls get wrapped in a shim that fails at runtime on Lambda.**

Possible solutions (not yet attempted):

1. **Mark Prisma as external in esbuild and package it separately**: Add Prisma to `external` list in esbuild config so it's not bundled, then include it in the Lambda zip via package patterns. This is the standard approach for Prisma + Lambda.
   ```yaml
   build:
     esbuild:
       external:
         - '@prisma/client'
         - '../../../src/generated/prisma'  # or however the external pattern works
   ```
   But the tricky part is the import uses a **relative path** (`../../../src/generated/prisma/index.js`), not a package name.

2. **Change Prisma output to default location**: Modify `prisma/schema.prisma` generator output to default (`node_modules/@prisma/client`), change the 3 backend imports to `import { PrismaClient } from '@prisma/client'`, then mark `@prisma/client` as external in esbuild. This is the cleanest solution but affects the desktop app too (which also imports from the custom path).

3. **Use CJS output format instead of ESM**: Change esbuild format from `esm` to `cjs`. But the backend source uses ESM (`"type": "module"` in package.json, `.js` extension imports).

4. **Use esbuild `banner` to add a `require` shim**: Add a banner that creates a `require` function in ESM context:
   ```yaml
   build:
     esbuild:
       banner:
         js: "import { createRequire } from 'module'; const require = createRequire(import.meta.url);"
   ```
   This should fix the `Dynamic require of "node:path" is not supported` error by making `require()` available in the ESM bundle.

5. **Go back to tsc + include node_modules selectively**: Revert to `tsc` build, but only include necessary `node_modules` subdirectories instead of excluding everything.

### Files Modified So Far

| File | Change | Status |
|------|--------|--------|
| `prisma/schema.prisma` line 367 | Added `onDelete: SetNull` to `ApiUsage.workflow` relation | Applied to DB via `prisma db push` |
| `backend/serverless.yml` | Replaced tsc+raw packaging with Serverless v4 esbuild bundling; handlers `dist/` → `src/` | Deployed but Lambda crashes |
| `backend/package.json` | Added `serverless-esbuild` to devDependencies (no longer used — using built-in) | Deployed |

### Database Fix (Already Applied)

`prisma db push` was run and the `api_usage` table's FK constraint on `workflow_id` was changed from `RESTRICT` (default) to `SET NULL`. This is correct and already live in the database. Even after the Lambda deployment is fixed, this DB fix was necessary to prevent FK violations when deleting workflows that have API usage records.

### Key File Locations

- **Prisma schema**: `/Users/mahmoudabouzeid/Desktop/Nimbus/prisma/schema.prisma`
- **Prisma generated client**: `/Users/mahmoudabouzeid/Desktop/Nimbus/src/generated/prisma/`
- **Backend serverless config**: `/Users/mahmoudabouzeid/Desktop/Nimbus/backend/serverless.yml`
- **Backend DB client (Prisma import)**: `/Users/mahmoudabouzeid/Desktop/Nimbus/backend/src/lib/db.ts`
- **Backend package.json**: `/Users/mahmoudabouzeid/Desktop/Nimbus/backend/package.json`
- **Backend tsconfig**: `/Users/mahmoudabouzeid/Desktop/Nimbus/backend/tsconfig.json`
- **Root .env (has DATABASE_URL etc.)**: `/Users/mahmoudabouzeid/Desktop/Nimbus/.env`
- **Root prisma config**: `/Users/mahmoudabouzeid/Desktop/Nimbus/prisma.config.ts`

### How to Deploy

```bash
cd /Users/mahmoudabouzeid/Desktop/Nimbus/backend
set -a && source /Users/mahmoudabouzeid/Desktop/Nimbus/.env && set +a
npx serverless deploy --stage dev
```

### How to Check Logs

```bash
cd /Users/mahmoudabouzeid/Desktop/Nimbus/backend
aws logs tail /aws/lambda/nimbus-api-dev-deleteWorkflow --since 5m --format short
```

### Key Constraints

- The desktop app also imports from the same generated Prisma client (`src/generated/prisma/`)  — don't break that
- Backend `tsconfig.json` has `strict: false` and `noImplicitAny: false` — `tsc` build uses `tsc || true` to ignore errors
- Backend is `"type": "module"` (ESM)
- Lambda runtime is `nodejs20.x` on `arm64`
- The `serverless-esbuild` plugin is in devDependencies but is NOT used — Serverless v4 has built-in esbuild
- There's an existing broken migration (`20260206120000_drop_deprecated_sequence_models`) that prevents `prisma migrate dev` from working — use `prisma db push` instead

### Recommended Next Step

Option 4 (the `banner` approach) is likely the quickest fix. Add the `createRequire` banner to the esbuild config so the bundled ESM code can still use `require()` for Node built-ins that Prisma needs. Test locally first:

```bash
cd /Users/mahmoudabouzeid/Desktop/Nimbus/backend
npx esbuild src/handlers/workflows/delete.ts \
  --bundle --platform=node --target=node20 --format=esm \
  --banner:js="import { createRequire } from 'module'; const require = createRequire(import.meta.url);" \
  --outfile=/tmp/test.mjs
node /tmp/test.mjs  # Should not crash with "Dynamic require" error
```

If that works, add to `serverless.yml`:
```yaml
build:
  esbuild:
    bundle: true
    minify: false
    sourcemap: true
    target: node20
    platform: node
    format: esm
    banner:
      js: "import { createRequire } from 'module'; const require = createRequire(import.meta.url);"
```

Then redeploy and test.
