output "api_keys_secret_arn" {
  description = "API keys secret ARN"
  value       = aws_secretsmanager_secret.api_keys.arn
}

output "api_keys_secret_name" {
  description = "API keys secret name"
  value       = aws_secretsmanager_secret.api_keys.name
}

output "mcp_tokens_secret_arn" {
  description = "MCP tokens secret ARN"
  value       = aws_secretsmanager_secret.mcp_tokens.arn
}

output "mcp_tokens_secret_name" {
  description = "MCP tokens secret name"
  value       = aws_secretsmanager_secret.mcp_tokens.name
}

output "encryption_keys_secret_arn" {
  description = "Encryption keys secret ARN"
  value       = aws_secretsmanager_secret.encryption_keys.arn
}

output "encryption_keys_secret_name" {
  description = "Encryption keys secret name"
  value       = aws_secretsmanager_secret.encryption_keys.name
}

output "kms_key_arn" {
  description = "KMS key ARN for secrets encryption (prod only)"
  value       = var.environment == "prod" ? aws_kms_key.secrets[0].arn : null
}

output "kms_key_id" {
  description = "KMS key ID for secrets encryption (prod only)"
  value       = var.environment == "prod" ? aws_kms_key.secrets[0].key_id : null
}
