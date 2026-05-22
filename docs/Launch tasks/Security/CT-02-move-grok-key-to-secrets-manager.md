# COMPLETE
# Order: 2
# Depends on: None (code changes are already done)
# Parallel group: Can run in parallel with any other Order 2 tasks
# Status: CODE COMPLETE — only manual steps remain

## What is this?

Your API keys (Grok, Gemini, OpenAI) are currently stored as plain text in your `.env` file. This task moves them into AWS's secure vault (SSM Parameter Store) so they can't be accidentally leaked. All the code changes are already done — you just need to put the keys into the vault and deploy.

You will set up three environments:
- **dev** — your testing sandbox (already deployed)
- **staging** — dress rehearsal before going live
- **prod** — the real environment your users will connect to

## Before you start

Open **Terminal** on your Mac (Spotlight search → "Terminal").

Run this to make sure AWS is set up:

```bash
aws sts get-caller-identity
```

You should see your account info. If you get an error, run `aws configure` and enter your AWS access key, secret key, and set the region to `us-east-2`.

---

## Part 1: Deploy staging and prod backends

You already have `dev`. Now you need to deploy `staging` and `prod`.

### Step 1: Go to the backend folder and load your environment variables

```bash
cd ~/Desktop/Nimbus/backend
```

```bash
export $(grep -v '^#' ../.env | grep -v '^$' | xargs)
```

### Step 2: Deploy the staging backend

```bash
npm run deploy:staging
```

Wait for it to finish. You'll see a URL printed at the end — that's your staging API. This may take a few minutes the first time.

### Step 3: Deploy the prod backend

```bash
npm run deploy:prod
```

Wait for it to finish. Same thing — you'll see a URL at the end. This is the API your real users will use.

---

## Part 2: Find your API keys

Open your `.env` file (in the Nimbus project root folder). Find these three lines and keep them handy — you'll paste the values in the next steps:

- `GROK_API_KEY` (starts with `xai-`)
- `GEMINI_API_KEY`
- `OPENAI_EMBEDDINGS_API_KEY` (starts with `sk-`)

---

## Part 3: Store the keys in AWS

You'll run 9 commands total (3 keys x 3 environments). Copy each command, **replace the placeholder with your real key**, and press Enter.

### Grok key — dev

```bash
aws ssm put-parameter \
  --name "/nimbus/dev/grok-api-key" \
  --type "SecureString" \
  --value "xai-PASTE-YOUR-GROK-KEY-HERE" \
  --description "Grok (xAI) API key for Nimbus AI processing" \
  --region us-east-2
```

### Grok key — staging

```bash
aws ssm put-parameter \
  --name "/nimbus/staging/grok-api-key" \
  --type "SecureString" \
  --value "xai-PASTE-YOUR-GROK-KEY-HERE" \
  --description "Grok (xAI) API key for Nimbus AI processing" \
  --region us-east-2
```

### Grok key — prod

```bash
aws ssm put-parameter \
  --name "/nimbus/prod/grok-api-key" \
  --type "SecureString" \
  --value "xai-PASTE-YOUR-GROK-KEY-HERE" \
  --description "Grok (xAI) API key for Nimbus AI processing" \
  --region us-east-2
```

### Gemini key — dev

```bash
aws ssm put-parameter \
  --name "/nimbus/dev/gemini-api-key" \
  --type "SecureString" \
  --value "PASTE-YOUR-GEMINI-KEY-HERE" \
  --description "Gemini API key for Nimbus AI processing" \
  --region us-east-2
```

### Gemini key — staging

```bash
aws ssm put-parameter \
  --name "/nimbus/staging/gemini-api-key" \
  --type "SecureString" \
  --value "PASTE-YOUR-GEMINI-KEY-HERE" \
  --description "Gemini API key for Nimbus AI processing" \
  --region us-east-2
```

### Gemini key — prod

```bash
aws ssm put-parameter \
  --name "/nimbus/prod/gemini-api-key" \
  --type "SecureString" \
  --value "PASTE-YOUR-GEMINI-KEY-HERE" \
  --description "Gemini API key for Nimbus AI processing" \
  --region us-east-2
```

### OpenAI key — dev

```bash
aws ssm put-parameter \
  --name "/nimbus/dev/openai-embeddings-api-key" \
  --type "SecureString" \
  --value "PASTE-YOUR-OPENAI-KEY-HERE" \
  --description "OpenAI API key for embedding generation" \
  --region us-east-2
```

### OpenAI key — staging

```bash
aws ssm put-parameter \
  --name "/nimbus/staging/openai-embeddings-api-key" \
  --type "SecureString" \
  --value "PASTE-YOUR-OPENAI-KEY-HERE" \
  --description "OpenAI API key for embedding generation" \
  --region us-east-2
```

### OpenAI key — prod

```bash
aws ssm put-parameter \
  --name "/nimbus/prod/openai-embeddings-api-key" \
  --type "SecureString" \
  --value "PASTE-YOUR-OPENAI-KEY-HERE" \
  --description "OpenAI API key for embedding generation" \
  --region us-east-2
```

---

## Part 4: Verify the keys were saved

Run each command below. You should see your key in the output. If you see "ParameterNotFound", go back to Part 3 and re-run the command for that key.

### Dev

```bash
aws ssm get-parameter --name "/nimbus/dev/grok-api-key" --with-decryption --region us-east-2
```

```bash
aws ssm get-parameter --name "/nimbus/dev/gemini-api-key" --with-decryption --region us-east-2
```

```bash
aws ssm get-parameter --name "/nimbus/dev/openai-embeddings-api-key" --with-decryption --region us-east-2
```

### Staging

```bash
aws ssm get-parameter --name "/nimbus/staging/grok-api-key" --with-decryption --region us-east-2
```

```bash
aws ssm get-parameter --name "/nimbus/staging/gemini-api-key" --with-decryption --region us-east-2
```

```bash
aws ssm get-parameter --name "/nimbus/staging/openai-embeddings-api-key" --with-decryption --region us-east-2
```

### Prod

```bash
aws ssm get-parameter --name "/nimbus/prod/grok-api-key" --with-decryption --region us-east-2
```

```bash
aws ssm get-parameter --name "/nimbus/prod/gemini-api-key" --with-decryption --region us-east-2
```

```bash
aws ssm get-parameter --name "/nimbus/prod/openai-embeddings-api-key" --with-decryption --region us-east-2
```

---

## Part 5: Remove the keys from your `.env` file

Open your `.env` file and **delete** these three lines (or comment them out by adding `#` at the start):

```
GROK_API_KEY="YOUR_GROK_KEY_HERE"
GEMINI_API_KEY="..."
OPENAI_EMBEDDINGS_API_KEY="YOUR_OPENAI_KEY_HERE"
```

> **Note:** If you plan to run the backfill script (`backend/scripts/backfill-embeddings.ts`), keep `OPENAI_EMBEDDINGS_API_KEY` in `.env` for now — that script reads it directly since it doesn't run in AWS.

---

## Part 6: Redeploy all three backends

The backends need to be redeployed so they stop expecting the old plain-text keys and start reading from the vault.

```bash
cd ~/Desktop/Nimbus/backend
```

```bash
export $(grep -v '^#' ../.env | grep -v '^$' | xargs)
```

```bash
npm run deploy:dev
```

Wait for it to finish, then:

```bash
npm run deploy:staging
```

Wait for it to finish, then:

```bash
npm run deploy:prod
```

---

## Part 7: Test that it works

1. **Start the Nimbus desktop app** and try recording something. AI analysis should still work normally.
2. **Check AWS Console** (optional): Go to Lambda in the AWS Console, open any Nimbus function, and look at its environment variables. You should NOT see any plain-text API keys — only `*_SSM_PATH` variables pointing to the vault.

---

## Quick reference

| What's stored | Vault path | Used for |
|---|---|---|
| Grok (xAI) key | `/nimbus/{stage}/grok-api-key` | AI analysis on desktop |
| Gemini key | `/nimbus/{stage}/gemini-api-key` | AI analysis on desktop |
| OpenAI key | `/nimbus/{stage}/openai-embeddings-api-key` | Semantic search |

## What was already done (code changes — no action needed)

- Backend updated to read keys from SSM instead of environment variables
- `backend/src/lib/ssm.ts` created with secure key fetching + 5-minute cache
- IAM permissions added so Lambda can access SSM
- `@aws-sdk/client-ssm` package installed
- `.env.example` updated with instructions

## Estimated effort

45-60 minutes (mostly waiting for deployments)
