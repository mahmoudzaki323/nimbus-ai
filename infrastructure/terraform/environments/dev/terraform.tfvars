# ==============================================================================
# Development Environment Configuration
# ==============================================================================

environment = "dev"
aws_region  = "us-east-1"

# VPC
vpc_cidr           = "10.0.0.0/16"
availability_zones = ["us-east-1a", "us-east-1b"]

# RDS - minimal for dev
db_instance_class        = "db.t3.micro"
db_allocated_storage     = 20
db_max_allocated_storage = 50

# S3 - shorter retention for dev
screenshot_retention_days  = 7
screenshot_expiration_days = 30

# SQS
sqs_visibility_timeout = 300
sqs_message_retention  = 604800 # 7 days

# Lambda
lambda_runtime     = "nodejs20.x"
lambda_memory_size = 256
lambda_timeout     = 30

# Cognito
cognito_password_min_length = 8

# Tags
tags = {
  Environment = "dev"
  Project     = "nimbus"
  ManagedBy   = "terraform"
  CostCenter  = "development"
}
