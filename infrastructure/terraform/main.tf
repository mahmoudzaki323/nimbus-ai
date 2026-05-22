# ==============================================================================
# Nimbus Infrastructure - Main Configuration
# ==============================================================================

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = merge(var.tags, {
      Project     = var.project_name
      Environment = var.environment
      ManagedBy   = "terraform"
    })
  }
}

# Get current AWS account ID
data "aws_caller_identity" "current" {}

# Get current region
data "aws_region" "current" {}

# Random suffix for unique resource names
resource "random_id" "suffix" {
  byte_length = 4
}

locals {
  name_prefix = "${var.project_name}-${var.environment}"
  account_id  = data.aws_caller_identity.current.account_id
  region      = data.aws_region.current.name

  common_tags = {
    Project     = var.project_name
    Environment = var.environment
  }
}

# ==============================================================================
# VPC Module
# ==============================================================================

module "vpc" {
  source = "./modules/vpc"

  name_prefix        = local.name_prefix
  vpc_cidr           = var.vpc_cidr
  availability_zones = var.availability_zones
  environment        = var.environment

  tags = local.common_tags
}

# ==============================================================================
# S3 Module - Screenshot Storage
# ==============================================================================

module "s3" {
  source = "./modules/s3"

  name_prefix                = local.name_prefix
  account_id                 = local.account_id
  environment                = var.environment
  screenshot_retention_days  = var.screenshot_retention_days
  screenshot_expiration_days = var.screenshot_expiration_days

  tags = local.common_tags
}

# ==============================================================================
# RDS Module - PostgreSQL Database
# ==============================================================================

module "rds" {
  source = "./modules/rds"

  name_prefix              = local.name_prefix
  environment              = var.environment
  vpc_id                   = module.vpc.vpc_id
  database_subnet_ids      = module.vpc.database_subnet_ids
  db_instance_class        = var.db_instance_class
  db_name                  = var.db_name
  db_username              = var.db_username
  db_allocated_storage     = var.db_allocated_storage
  db_max_allocated_storage = var.db_max_allocated_storage

  tags = local.common_tags
}

# ==============================================================================
# SQS Module - Processing Queues
# ==============================================================================

module "sqs" {
  source = "./modules/sqs"

  name_prefix          = local.name_prefix
  environment          = var.environment
  visibility_timeout   = var.sqs_visibility_timeout
  message_retention    = var.sqs_message_retention

  tags = local.common_tags
}

# ==============================================================================
# Lambda Module - Execution Role
# ==============================================================================

module "lambda" {
  source = "./modules/lambda"

  name_prefix         = local.name_prefix
  environment         = var.environment
  s3_bucket_arn       = module.s3.captures_bucket_arn
  sqs_queue_arns      = module.sqs.queue_arns
  rds_secret_arn      = module.rds.secret_arn
  secrets_manager_arn = module.secrets_manager.api_keys_secret_arn
  lambda_runtime      = var.lambda_runtime
  lambda_memory_size  = var.lambda_memory_size
  lambda_timeout      = var.lambda_timeout

  tags = local.common_tags
}

# ==============================================================================
# API Gateway Module
# ==============================================================================

module "api_gateway" {
  source = "./modules/api-gateway"

  name_prefix           = local.name_prefix
  environment           = var.environment
  cognito_user_pool_arn = module.cognito.user_pool_arn

  tags = local.common_tags
}

# ==============================================================================
# CloudFront Module - CDN for Screenshots
# ==============================================================================

module "cloudfront" {
  source = "./modules/cloudfront"

  name_prefix                 = local.name_prefix
  environment                 = var.environment
  s3_bucket_domain_name       = module.s3.captures_bucket_regional_domain_name
  s3_bucket_arn               = module.s3.captures_bucket_arn
  s3_bucket_id                = module.s3.captures_bucket_id

  tags = local.common_tags
}

# ==============================================================================
# Cognito Module - User Authentication
# ==============================================================================

module "cognito" {
  source = "./modules/cognito"

  name_prefix          = local.name_prefix
  environment          = var.environment
  password_min_length  = var.cognito_password_min_length

  tags = local.common_tags
}

# ==============================================================================
# Secrets Manager Module
# ==============================================================================

module "secrets_manager" {
  source = "./modules/secrets-manager"

  name_prefix = local.name_prefix
  environment = var.environment

  tags = local.common_tags
}
