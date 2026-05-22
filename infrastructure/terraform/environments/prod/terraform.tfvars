# ==============================================================================
# Production Environment Configuration
# ==============================================================================

environment = "prod"
aws_region  = "us-east-1"

# VPC
vpc_cidr           = "10.2.0.0/16"
availability_zones = ["us-east-1a", "us-east-1b", "us-east-1c"]

# RDS - production sizing
db_instance_class        = "db.t3.medium"
db_allocated_storage     = 100
db_max_allocated_storage = 500

# S3 - longer retention for production
screenshot_retention_days  = 30
screenshot_expiration_days = 365

# SQS
sqs_visibility_timeout = 300
sqs_message_retention  = 1209600 # 14 days

# Lambda
lambda_runtime     = "nodejs20.x"
lambda_memory_size = 1024
lambda_timeout     = 120

# Cognito
cognito_password_min_length = 12

# Tags
tags = {
  Environment = "prod"
  Project     = "nimbus"
  ManagedBy   = "terraform"
  CostCenter  = "production"
}
