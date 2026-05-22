# ==============================================================================
# Nimbus Infrastructure Outputs
# All resource ARNs and endpoints for application configuration
# ==============================================================================

# ==============================================================================
# General
# ==============================================================================

output "aws_region" {
  description = "AWS region"
  value       = var.aws_region
}

output "environment" {
  description = "Environment name"
  value       = var.environment
}

output "account_id" {
  description = "AWS account ID"
  value       = local.account_id
}

# ==============================================================================
# VPC
# ==============================================================================

output "vpc_id" {
  description = "VPC ID"
  value       = module.vpc.vpc_id
}

output "vpc_cidr" {
  description = "VPC CIDR block"
  value       = module.vpc.vpc_cidr
}

output "public_subnet_ids" {
  description = "List of public subnet IDs"
  value       = module.vpc.public_subnet_ids
}

output "private_subnet_ids" {
  description = "List of private subnet IDs"
  value       = module.vpc.private_subnet_ids
}

output "database_subnet_ids" {
  description = "List of database subnet IDs"
  value       = module.vpc.database_subnet_ids
}

# ==============================================================================
# S3
# ==============================================================================

output "s3_captures_bucket_id" {
  description = "S3 captures bucket ID"
  value       = module.s3.captures_bucket_id
}

output "s3_captures_bucket_arn" {
  description = "S3 captures bucket ARN"
  value       = module.s3.captures_bucket_arn
}

output "s3_captures_bucket_domain" {
  description = "S3 captures bucket domain name"
  value       = module.s3.captures_bucket_domain_name
}

# ==============================================================================
# RDS
# ==============================================================================

output "rds_endpoint" {
  description = "RDS PostgreSQL endpoint"
  value       = module.rds.db_endpoint
}

output "rds_address" {
  description = "RDS PostgreSQL address (hostname)"
  value       = module.rds.db_address
}

output "rds_port" {
  description = "RDS PostgreSQL port"
  value       = module.rds.db_port
}

output "rds_database_name" {
  description = "RDS database name"
  value       = module.rds.db_name
}

output "rds_secret_arn" {
  description = "Secrets Manager ARN for RDS credentials"
  value       = module.rds.secret_arn
  sensitive   = true
}

# ==============================================================================
# SQS
# ==============================================================================

output "sqs_capture_ingest_queue_url" {
  description = "SQS capture ingest queue URL"
  value       = module.sqs.capture_ingest_queue_url
}

output "sqs_capture_ingest_queue_arn" {
  description = "SQS capture ingest queue ARN"
  value       = module.sqs.capture_ingest_queue_arn
}

output "sqs_processing_queue_url" {
  description = "SQS processing queue URL"
  value       = module.sqs.processing_queue_url
}

output "sqs_processing_queue_arn" {
  description = "SQS processing queue ARN"
  value       = module.sqs.processing_queue_arn
}

# ==============================================================================
# API Gateway
# ==============================================================================

output "api_gateway_id" {
  description = "API Gateway REST API ID"
  value       = module.api_gateway.api_id
}

output "api_gateway_endpoint" {
  description = "API Gateway invoke URL"
  value       = module.api_gateway.api_endpoint
}

output "api_gateway_execution_arn" {
  description = "API Gateway execution ARN for Lambda permissions"
  value       = module.api_gateway.api_execution_arn
}

# ==============================================================================
# Lambda
# ==============================================================================

output "lambda_execution_role_arn" {
  description = "Lambda execution role ARN"
  value       = module.lambda.execution_role_arn
}

output "lambda_shared_layer_arn" {
  description = "Lambda shared layer ARN"
  value       = module.lambda.shared_layer_arn
}

# ==============================================================================
# CloudFront
# ==============================================================================

output "cloudfront_distribution_id" {
  description = "CloudFront distribution ID"
  value       = module.cloudfront.distribution_id
}

output "cloudfront_distribution_arn" {
  description = "CloudFront distribution ARN"
  value       = module.cloudfront.distribution_arn
}

output "cloudfront_domain_name" {
  description = "CloudFront distribution domain name"
  value       = module.cloudfront.distribution_domain_name
}

output "cdn_url" {
  description = "Full CDN URL for screenshots"
  value       = "https://${module.cloudfront.distribution_domain_name}"
}

# ==============================================================================
# Cognito
# ==============================================================================

output "cognito_user_pool_id" {
  description = "Cognito User Pool ID"
  value       = module.cognito.user_pool_id
}

output "cognito_user_pool_arn" {
  description = "Cognito User Pool ARN"
  value       = module.cognito.user_pool_arn
}

output "cognito_user_pool_endpoint" {
  description = "Cognito User Pool endpoint"
  value       = module.cognito.user_pool_endpoint
}

output "cognito_user_pool_domain" {
  description = "Cognito User Pool domain"
  value       = module.cognito.user_pool_domain
}

output "cognito_desktop_client_id" {
  description = "Cognito desktop app client ID"
  value       = module.cognito.desktop_client_id
}

output "cognito_api_client_id" {
  description = "Cognito API client ID"
  value       = module.cognito.api_client_id
}

output "cognito_identity_pool_id" {
  description = "Cognito Identity Pool ID"
  value       = module.cognito.identity_pool_id
}

# ==============================================================================
# Secrets Manager
# ==============================================================================

output "secrets_api_keys_arn" {
  description = "Secrets Manager ARN for API keys"
  value       = module.secrets_manager.api_keys_secret_arn
  sensitive   = true
}

output "secrets_mcp_tokens_arn" {
  description = "Secrets Manager ARN for MCP tokens"
  value       = module.secrets_manager.mcp_tokens_secret_arn
  sensitive   = true
}

output "secrets_encryption_keys_arn" {
  description = "Secrets Manager ARN for encryption keys"
  value       = module.secrets_manager.encryption_keys_secret_arn
  sensitive   = true
}

# ==============================================================================
# Application Configuration Summary
# ==============================================================================

output "app_config" {
  description = "Application configuration summary for .env file generation"
  value = {
    # AWS Configuration
    AWS_REGION = var.aws_region

    # API Gateway
    API_GATEWAY_URL = module.api_gateway.api_endpoint

    # S3
    S3_CAPTURES_BUCKET = module.s3.captures_bucket_id

    # SQS
    SQS_CAPTURE_INGEST_QUEUE_URL = module.sqs.capture_ingest_queue_url
    SQS_PROCESSING_QUEUE_URL     = module.sqs.processing_queue_url

    # RDS
    DATABASE_HOST = module.rds.db_address
    DATABASE_PORT = module.rds.db_port
    DATABASE_NAME = module.rds.db_name

    # CloudFront
    CDN_URL = "https://${module.cloudfront.distribution_domain_name}"

    # Cognito
    COGNITO_USER_POOL_ID      = module.cognito.user_pool_id
    COGNITO_CLIENT_ID         = module.cognito.desktop_client_id
    COGNITO_IDENTITY_POOL_ID  = module.cognito.identity_pool_id
    COGNITO_REGION            = var.aws_region
  }
  sensitive = true
}
