# ==============================================================================
# Staging Environment Configuration
# ==============================================================================

environment = "staging"
aws_region  = "us-east-1"

# VPC
vpc_cidr           = "10.1.0.0/16"
availability_zones = ["us-east-1a", "us-east-1b"]

# RDS - moderate for staging
db_instance_class        = "db.t3.small"
db_allocated_storage     = 50
db_max_allocated_storage = 100

# S3 - moderate retention for staging
screenshot_retention_days  = 14
screenshot_expiration_days = 90

# SQS
sqs_visibility_timeout = 300
sqs_message_retention  = 1209600 # 14 days

# Lambda
lambda_runtime     = "nodejs20.x"
lambda_memory_size = 512
lambda_timeout     = 60

# Cognito
cognito_password_min_length = 8

# Tags
tags = {
  Environment = "staging"
  Project     = "nimbus"
  ManagedBy   = "terraform"
  CostCenter  = "staging"
}
