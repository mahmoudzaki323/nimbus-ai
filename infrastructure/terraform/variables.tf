# ==============================================================================
# Core Variables
# ==============================================================================

variable "aws_region" {
  description = "AWS region for resources"
  type        = string
  default     = "us-east-1"
}

variable "environment" {
  description = "Environment name (dev, staging, prod)"
  type        = string
  validation {
    condition     = contains(["dev", "staging", "prod"], var.environment)
    error_message = "Environment must be one of: dev, staging, prod"
  }
}

variable "project_name" {
  description = "Project name for resource naming"
  type        = string
  default     = "nimbus"
}

# ==============================================================================
# VPC Variables
# ==============================================================================

variable "vpc_cidr" {
  description = "CIDR block for VPC"
  type        = string
  default     = "10.0.0.0/16"
}

variable "availability_zones" {
  description = "List of availability zones"
  type        = list(string)
  default     = ["us-east-1a", "us-east-1b"]
}

# ==============================================================================
# RDS Variables
# ==============================================================================

variable "db_instance_class" {
  description = "RDS instance class"
  type        = string
  default     = "db.t3.micro"
}

variable "db_name" {
  description = "Database name"
  type        = string
  default     = "nimbus"
}

variable "db_username" {
  description = "Database master username"
  type        = string
  default     = "nimbus_admin"
  sensitive   = true
}

variable "db_allocated_storage" {
  description = "Allocated storage in GB"
  type        = number
  default     = 20
}

variable "db_max_allocated_storage" {
  description = "Maximum allocated storage for autoscaling in GB"
  type        = number
  default     = 100
}

# ==============================================================================
# S3 Variables
# ==============================================================================

variable "screenshot_retention_days" {
  description = "Number of days to retain screenshots before transitioning to IA"
  type        = number
  default     = 30
}

variable "screenshot_expiration_days" {
  description = "Number of days before screenshots expire (0 for no expiration)"
  type        = number
  default     = 365
}

# ==============================================================================
# SQS Variables
# ==============================================================================

variable "sqs_visibility_timeout" {
  description = "SQS visibility timeout in seconds"
  type        = number
  default     = 300 # 5 minutes for processing
}

variable "sqs_message_retention" {
  description = "SQS message retention period in seconds"
  type        = number
  default     = 1209600 # 14 days
}

# ==============================================================================
# Lambda Variables
# ==============================================================================

variable "lambda_runtime" {
  description = "Lambda runtime"
  type        = string
  default     = "nodejs20.x"
}

variable "lambda_memory_size" {
  description = "Lambda memory size in MB"
  type        = number
  default     = 256
}

variable "lambda_timeout" {
  description = "Lambda timeout in seconds"
  type        = number
  default     = 30
}

# ==============================================================================
# Cognito Variables
# ==============================================================================

variable "cognito_password_min_length" {
  description = "Minimum password length"
  type        = number
  default     = 8
}

# ==============================================================================
# Tags
# ==============================================================================

variable "tags" {
  description = "Default tags for all resources"
  type        = map(string)
  default     = {}
}
