# ==============================================================================
# Secrets Manager Module - API Keys and Secrets
# ==============================================================================

# Secret for API Keys (Grok, external services)
resource "aws_secretsmanager_secret" "api_keys" {
  name        = "${var.name_prefix}/api-keys"
  description = "API keys for external services (Grok, etc.)"

  recovery_window_in_days = var.environment == "prod" ? 30 : 0

  tags = merge(var.tags, {
    Name = "${var.name_prefix}-api-keys"
  })
}

# Initial placeholder value - should be updated via AWS Console or CLI
resource "aws_secretsmanager_secret_version" "api_keys" {
  secret_id = aws_secretsmanager_secret.api_keys.id
  secret_string = jsonencode({
    GROK_API_KEY     = "placeholder-update-via-console"
    GROK_API_URL     = "https://api.x.ai/v1"
    # Add other API keys as needed
  })

  lifecycle {
    ignore_changes = [secret_string]
  }
}

# Secret for MCP API tokens (user-generated)
resource "aws_secretsmanager_secret" "mcp_tokens" {
  name        = "${var.name_prefix}/mcp-tokens"
  description = "MCP API tokens for AI agent access"

  recovery_window_in_days = var.environment == "prod" ? 30 : 0

  tags = merge(var.tags, {
    Name = "${var.name_prefix}-mcp-tokens"
  })
}

resource "aws_secretsmanager_secret_version" "mcp_tokens" {
  secret_id = aws_secretsmanager_secret.mcp_tokens.id
  secret_string = jsonencode({
    # Token storage structure
    tokens = {}
  })

  lifecycle {
    ignore_changes = [secret_string]
  }
}

# Secret for encryption keys
resource "aws_secretsmanager_secret" "encryption_keys" {
  name        = "${var.name_prefix}/encryption-keys"
  description = "Encryption keys for data protection"

  recovery_window_in_days = var.environment == "prod" ? 30 : 0

  tags = merge(var.tags, {
    Name = "${var.name_prefix}-encryption-keys"
  })
}

# Generate a random encryption key
resource "random_password" "encryption_key" {
  length  = 32
  special = false
}

resource "aws_secretsmanager_secret_version" "encryption_keys" {
  secret_id = aws_secretsmanager_secret.encryption_keys.id
  secret_string = jsonencode({
    DATA_ENCRYPTION_KEY = random_password.encryption_key.result
  })
}

# Secrets rotation schedule for API keys
resource "aws_secretsmanager_secret_rotation" "api_keys" {
  count = var.environment == "prod" ? 1 : 0

  secret_id           = aws_secretsmanager_secret.api_keys.id
  rotation_lambda_arn = var.rotation_lambda_arn

  rotation_rules {
    automatically_after_days = 90
  }

  lifecycle {
    # Only create if rotation lambda is provided
    precondition {
      condition     = var.rotation_lambda_arn != ""
      error_message = "rotation_lambda_arn must be provided for production secrets rotation"
    }
  }
}

# KMS Key for additional encryption (optional)
resource "aws_kms_key" "secrets" {
  count = var.environment == "prod" ? 1 : 0

  description             = "KMS key for ${var.name_prefix} secrets encryption"
  deletion_window_in_days = 30
  enable_key_rotation     = true

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid    = "Enable IAM User Permissions"
        Effect = "Allow"
        Principal = {
          AWS = "arn:aws:iam::${data.aws_caller_identity.current.account_id}:root"
        }
        Action   = "kms:*"
        Resource = "*"
      },
      {
        Sid    = "Allow Secrets Manager"
        Effect = "Allow"
        Principal = {
          Service = "secretsmanager.amazonaws.com"
        }
        Action = [
          "kms:Encrypt",
          "kms:Decrypt",
          "kms:ReEncrypt*",
          "kms:GenerateDataKey*",
          "kms:DescribeKey"
        ]
        Resource = "*"
      }
    ]
  })

  tags = merge(var.tags, {
    Name = "${var.name_prefix}-secrets-kms-key"
  })
}

resource "aws_kms_alias" "secrets" {
  count = var.environment == "prod" ? 1 : 0

  name          = "alias/${var.name_prefix}-secrets"
  target_key_id = aws_kms_key.secrets[0].key_id
}

data "aws_caller_identity" "current" {}
