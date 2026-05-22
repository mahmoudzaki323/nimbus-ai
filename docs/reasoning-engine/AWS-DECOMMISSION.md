# AWS Resources to Decommission

**Context**: As part of the reasoning engine refactor (Task 4), all cloud-side processing infrastructure was removed from the codebase. The following AWS resources are no longer referenced by any code and should be manually decommissioned.

**Important**: This document lists resources for manual cleanup. The code that used these resources has been deleted, but the AWS resources themselves still exist and may incur costs.

---

## SQS Queues

| Queue | SSM Parameter | Notes |
|-------|--------------|-------|
| `nimbus-{stage}-processing` | `/nimbus/{stage}/sqs-processing-queue-url` | Main capture processing queue. Was used by `backend/src/lib/sqs.ts` to queue captures for OCR/AI processing. Three priority levels (high, standard, low) were routed via message attributes. |

**Action**: Delete the SQS queue and remove the SSM parameter `/nimbus/{stage}/sqs-processing-queue-url` for each stage (dev, staging, prod).

---

## Worker Lambda Functions

The `backend/src/workers/handler.ts` was deployed as one or more Lambda functions that consumed from the SQS queue. These Lambda functions are no longer defined in `serverless.yml` and should be deleted.

| Function | Purpose |
|----------|---------|
| Processing worker | SQS consumer: OCR, context extraction, task detection, sequence building, AI understanding |

**Action**: Delete the worker Lambda function(s) and any associated CloudWatch log groups.

---

## AWS Textract

| Resource | Notes |
|----------|-------|
| Textract permissions/IAM policies | Workers used Textract for OCR text extraction from screenshots. No code references Textract anymore. |

**Action**: Remove any IAM policies granting Textract access to Lambda roles.

---

## Grok API Key (Lambda Environment)

| Resource | Notes |
|----------|-------|
| Grok API key in Lambda env vars | Was stored as an environment variable or in AWS Secrets Manager for the worker Lambda. Desktop clients now fetch the key via `GET /config/ai-key` instead. |

**Action**: Verify the key provisioning path. The Grok API key is still needed (served by the `config.ts` handler), but any copies stored specifically for Lambda workers can be removed.

---

## Potentially Unused npm Dependencies

The following packages in `backend/package.json` were primarily used by the deleted workers. They should NOT be removed yet (they may be used elsewhere or by other code not yet written), but should be reviewed for cleanup later:

| Package | Version | Used By (deleted) |
|---------|---------|-------------------|
| `@aws-sdk/client-sqs` | ^3.750.0 | `backend/src/lib/sqs.ts` |
| `@aws-sdk/client-textract` | ^3.983.0 | `backend/src/workers/ocr.ts` |

**Action**: Review in a future cleanup pass. Do not remove yet.

---

## Cleanup Checklist

- [ ] Delete SQS queue `nimbus-dev-processing`
- [ ] Delete SQS queue `nimbus-staging-processing`
- [ ] Delete SQS queue `nimbus-prod-processing`
- [ ] Remove SSM parameter `/nimbus/{stage}/sqs-processing-queue-url` (all stages)
- [ ] Delete worker Lambda function(s) (all stages)
- [ ] Delete associated CloudWatch log groups
- [ ] Remove Textract IAM permissions from Lambda execution roles
- [ ] Review and remove Grok API key from worker Lambda environment (if separate from config handler key)
- [ ] Review `@aws-sdk/client-sqs` and `@aws-sdk/client-textract` dependencies in a future cleanup
