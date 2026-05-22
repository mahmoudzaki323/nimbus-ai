# Nimbus AWS Infrastructure

This directory contains Terraform configuration for deploying Nimbus cloud infrastructure.

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────────┐
│                            Nimbus Cloud Infrastructure                   │
├─────────────────────────────────────────────────────────────────────────┤
│                                                                         │
│  ┌─────────────┐    ┌─────────────┐    ┌─────────────┐                 │
│  │   Cognito   │    │ API Gateway │    │ CloudFront  │                 │
│  │  User Pool  │◄──►│  REST API   │    │    CDN      │                 │
│  └─────────────┘    └──────┬──────┘    └──────┬──────┘                 │
│                            │                   │                        │
│                            ▼                   ▼                        │
│  ┌─────────────────────────────────────────────────────────────────┐   │
│  │                        Lambda Functions                          │   │
│  │  ┌─────────┐  ┌─────────┐  ┌─────────┐  ┌─────────┐            │   │
│  │  │ Ingest  │  │ Process │  │   API   │  │   MCP   │            │   │
│  │  └────┬────┘  └────┬────┘  └────┬────┘  └────┬────┘            │   │
│  └───────┼────────────┼────────────┼────────────┼──────────────────┘   │
│          │            │            │            │                       │
│          ▼            ▼            ▼            ▼                       │
│  ┌───────────────────────────────────────────────────────────────────┐ │
│  │                        Data Layer                                  │ │
│  │  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────────┐   │ │
│  │  │   S3        │  │ PostgreSQL  │  │    Secrets Manager      │   │ │
│  │  │ (Captures)  │  │   (RDS)     │  │    (API Keys)           │   │ │
│  │  └─────────────┘  └─────────────┘  └─────────────────────────┘   │ │
│  │                                                                    │ │
│  │  ┌─────────────────────────────┐  ┌───────────────────────────┐  │ │
│  │  │   SQS Queues                │  │   VPC                      │  │ │
│  │  │ • capture-ingest            │  │ • Public/Private Subnets   │  │ │
│  │  │ • processing                │  │ • NAT Gateway              │  │ │
│  │  │ • DLQs                      │  │ • Security Groups          │  │ │
│  │  └─────────────────────────────┘  └───────────────────────────┘  │ │
│  └───────────────────────────────────────────────────────────────────┘ │
│                                                                         │
└─────────────────────────────────────────────────────────────────────────┘
```

## Directory Structure

```
infrastructure/terraform/
├── main.tf                    # Main configuration, module orchestration
├── variables.tf               # Input variables
├── outputs.tf                 # Output values
├── versions.tf                # Terraform and provider versions
├── README.md                  # This file
├── Makefile                   # Deployment commands
│
├── modules/
│   ├── vpc/                   # VPC, subnets, NAT gateway
│   ├── s3/                    # Screenshot storage bucket
│   ├── rds/                   # PostgreSQL database
│   ├── sqs/                   # Processing queues
│   ├── api-gateway/           # REST API scaffold
│   ├── lambda/                # Lambda execution role
│   ├── cloudfront/            # CDN distribution
│   ├── cognito/               # User authentication
│   └── secrets-manager/       # API keys and secrets
│
└── environments/
    ├── dev/
    │   └── terraform.tfvars   # Development config
    ├── staging/
    │   └── terraform.tfvars   # Staging config
    └── prod/
        └── terraform.tfvars   # Production config
```

## Prerequisites

1. **AWS CLI** configured with appropriate credentials
2. **Terraform** >= 1.5.0
3. **AWS Account** with permissions to create resources

## Quick Start

### 1. Initialize Terraform

```bash
cd infrastructure/terraform
terraform init
```

### 2. Select Environment

```bash
# For development
export TF_VAR_FILE="environments/dev/terraform.tfvars"

# For staging
export TF_VAR_FILE="environments/staging/terraform.tfvars"

# For production
export TF_VAR_FILE="environments/prod/terraform.tfvars"
```

### 3. Plan Changes

```bash
terraform plan -var-file=$TF_VAR_FILE
```

### 4. Apply Changes

```bash
terraform apply -var-file=$TF_VAR_FILE
```

## Using the Makefile

```bash
# Initialize
make init

# Plan for dev environment
make plan ENV=dev

# Apply dev environment
make apply ENV=dev

# Destroy dev environment (careful!)
make destroy ENV=dev

# Show outputs
make outputs ENV=dev

# Format code
make fmt

# Validate configuration
make validate
```

## Resources Created

### VPC
- VPC with DNS support
- 2-3 Availability Zones (env-dependent)
- Public, Private, and Database subnets
- Internet Gateway
- NAT Gateway (1 for dev, multiple for prod)
- VPC Endpoints for S3

### S3
- Captures bucket with:
  - Server-side encryption (AES-256)
  - Versioning enabled
  - Lifecycle rules (IA transition, Glacier, expiration)
  - CORS configuration

### RDS (PostgreSQL)
- PostgreSQL 16
- Encryption at rest
- Performance Insights
- Enhanced monitoring
- Multi-AZ (prod only)
- Automatic backups
- Credentials in Secrets Manager

### SQS
- `nimbus-{env}-capture-ingest` - incoming captures
- `nimbus-{env}-processing` - AI processing jobs
- Dead letter queues for both
- CloudWatch alarms for DLQ monitoring

### API Gateway
- REST API with resources:
  - `/captures`
  - `/tasks`
  - `/tasks/{taskId}`
  - `/sequences`
  - `/search`
  - `/mcp/v1`
  - `/health`
- Cognito authorizer
- CloudWatch logging
- Usage plans for MCP API

### Lambda
- Execution role with permissions for:
  - S3 read/write
  - SQS send/receive
  - Secrets Manager access
  - CloudWatch Logs
  - X-Ray tracing
- CloudWatch Log Groups

### CloudFront
- CDN distribution for S3
- Origin Access Control
- HTTPS enforcement
- Cache policies for screenshots

### Cognito
- User Pool with:
  - Email-based authentication
  - MFA support
  - Password policies
  - Advanced security (prod)
- App clients for desktop and API
- Resource server with OAuth scopes
- Identity Pool for AWS credentials

### Secrets Manager
- API keys secret (Grok, etc.)
- MCP tokens secret
- Encryption keys secret
- KMS key (prod only)

## Environment Differences

| Feature | Dev | Staging | Prod |
|---------|-----|---------|------|
| RDS Instance | db.t3.micro | db.t3.small | db.t3.medium |
| RDS Multi-AZ | No | No | Yes |
| NAT Gateways | 1 | 1 | Per-AZ |
| CloudFront Price Class | 100 | 100 | All |
| Cognito Security | Audit | Audit | Enforced |
| Deletion Protection | No | No | Yes |
| Screenshot Retention | 7 days | 14 days | 30 days |

## Outputs

After applying, important outputs include:

```bash
# Get all outputs
terraform output

# Get specific output
terraform output api_gateway_endpoint
terraform output cognito_user_pool_id
terraform output rds_endpoint

# Get app config for .env file
terraform output -json app_config
```

## Cost Optimization

- Uses S3 Intelligent-Tiering via lifecycle rules
- Glacier IR for long-term storage
- NAT Gateway sharing in non-prod environments
- Right-sized RDS instances per environment
- Regional CloudFront price class in non-prod

## Security Notes

1. **RDS credentials** are stored in Secrets Manager
2. **S3 bucket** has public access blocked
3. **CloudFront** uses Origin Access Control
4. **VPC** isolates database in private subnets
5. **API Gateway** uses Cognito authorization
6. **Lambda** has least-privilege IAM role

## Maintenance

### Update Provider Versions

```bash
terraform init -upgrade
```

### Rotate RDS Password

```bash
aws secretsmanager rotate-secret --secret-id nimbus-{env}/rds/credentials
```

### Check for Drift

```bash
terraform plan -var-file=environments/{env}/terraform.tfvars -detailed-exitcode
```

## Troubleshooting

### State Lock Issues

```bash
terraform force-unlock <LOCK_ID>
```

### Provider Authentication

```bash
aws sts get-caller-identity
```

### Resource Import

```bash
terraform import -var-file=environments/{env}/terraform.tfvars <resource_address> <resource_id>
```
