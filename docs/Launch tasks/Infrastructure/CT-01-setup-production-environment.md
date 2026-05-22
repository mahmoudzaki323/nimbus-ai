# Setup Production Environment

## What this is

Right now your API lives at an ugly AWS URL like `https://abc123.execute-api.us-east-2.amazonaws.com/dev`. This guide connects your `nimbusai.cloud` domain so the API lives at `https://api.nimbusai.cloud` instead.

## What's already done

- [x] S3 bucket exists
- [x] Backend is deployed and working
- [x] `serverless-domain-manager` plugin added to `serverless.yml`
- [x] Desktop app defaults to `https://api.nimbusai.cloud`
- [x] `.env.production` template created
- [x] `.gitignore` updated

## What you need to do

### Step 1: Get an SSL certificate from AWS

**What this is:** An SSL certificate is what makes `https://` work. Without it, browsers and apps will refuse to connect. AWS gives these out for free through a service called ACM (AWS Certificate Manager).

**Where:** AWS Console > Certificate Manager (make sure you're in **us-east-2** region)

1. Go to https://console.aws.amazon.com/acm/home?region=us-east-2
2. Click **"Request a certificate"**
3. Choose **"Request a public certificate"**, click Next
4. For domain name, type: `api.nimbusai.cloud`
5. For validation method, choose **"DNS validation"**
6. Click **"Request"**

You'll see the certificate with status **"Pending validation"**. Don't close this page — you need info from it for the next step.

---

### Step 2: Prove you own the domain

**What this is:** AWS needs proof that you actually own `nimbusai.cloud` before giving you the certificate. You prove it by adding a special DNS record that only the domain owner can add.

**Where:** Your domain registrar (wherever you bought `nimbusai.cloud` — e.g. Namecheap, GoDaddy, Cloudflare, Google Domains)

1. On the ACM certificate page from Step 1, expand the domain row
2. You'll see a **CNAME name** and **CNAME value** — copy both
   - Name looks like: `_abc123.api.nimbusai.cloud`
   - Value looks like: `_def456.acm-validations.aws`
3. Go to your domain registrar's DNS settings for `nimbusai.cloud`
4. Add a new **CNAME** record:
   - **Name/Host:** paste the CNAME name (some registrars want just the `_abc123.api` part without `.nimbusai.cloud`)
   - **Value/Points to:** paste the CNAME value
5. Save and wait. It can take **5 minutes to 1 hour** for AWS to see the record and mark the certificate as **"Issued"**

**How to check:** Refresh the ACM page — the status will change from "Pending validation" to "Issued".

---

### Step 3: Connect your domain to API Gateway

**What this is:** This tells AWS "when someone visits `api.nimbusai.cloud`, send them to my Lambda functions." It creates a custom domain name inside API Gateway and links it to your certificate from Step 2.

**Where:** AWS Console > API Gateway

1. Go to https://console.aws.amazon.com/apigateway/main/publish/domain-names?region=us-east-2
2. Click **"Create domain name"**
3. Fill in:
   - **Domain name:** `api.nimbusai.cloud`
   - **API endpoint type:** Regional
   - **Certificate:** Select the certificate you created in Step 1 (it should appear in the dropdown)
4. Click **"Create domain name"**
5. After creation, you'll see an **"API Gateway domain name"** — it looks like `d-abc123.execute-api.us-east-2.amazonaws.com`. **Copy this** — you need it for Step 4.
6. Now click **"API mappings"** tab, then **"Configure API mappings"**
7. Add a mapping:
   - **API:** Select `nimbus-api`
   - **Stage:** `prod`
   - **Path:** leave empty
8. Click **"Save"**

---

### Step 4: Point your domain to API Gateway

**What this is:** This is the final DNS record that makes `api.nimbusai.cloud` actually go to your API. Without this, the domain points nowhere.

**Where:** Your domain registrar's DNS settings (same place as Step 2)

1. Add a new **CNAME** record:
   - **Name/Host:** `api`
   - **Value/Points to:** the API Gateway domain name you copied in Step 3 (e.g. `d-abc123.execute-api.us-east-2.amazonaws.com`)
2. Save

**How to check:** Wait 5-30 minutes, then run:
```bash
curl https://api.nimbusai.cloud/health
```
You should get a JSON response. If you get a DNS error, wait longer — DNS propagation can take up to an hour.

---

### Step 5: Fill in `.env.production` and deploy

**What this is:** Your production backend needs the same credentials as dev (Supabase, S3), but with the production S3 bucket name and a locked-down CORS origin. The `.env.production` file holds these.

**Where:** `.env.production` in the project root (already created, just needs your values)

1. Open `.env.production` and fill in your actual values:
   - `DATABASE_URL` — copy from your `.env` file (same Supabase project for now)
   - `SUPABASE_URL` — copy from your `.env` file
   - `SUPABASE_JWT_SECRET` — copy from your `.env` file
   - `S3_CAPTURES_BUCKET` — your production bucket name
   - `CLOUDFRONT_URL` — leave empty for now if you don't have a CloudFront distribution
   - `ALLOWED_ORIGIN` — already set to `https://nimbusai.cloud`

2. Deploy:
   ```bash
   cd backend
   export $(grep -v '^#' ../.env.production | grep -v '^$' | xargs)
   npm run deploy:prod
   ```

3. Verify it works:
   ```bash
   curl https://api.nimbusai.cloud/health
   ```

---

## Checklist

- [x] ACM certificate status is "Issued" in AWS Console
- [x] API Gateway custom domain `api.nimbusai.cloud` is created with API mapping to `nimbus-api` / `prod`
- [x] `curl https://api.nimbusai.cloud/health` returns a JSON response
- [x] `.env.production` is filled in with real values
- [x] Backend deployed to prod stage

## Estimated time

1-2 hours (most of that is waiting for DNS propagation).
