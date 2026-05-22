output "execution_role_arn" {
  description = "Lambda execution role ARN"
  value       = aws_iam_role.lambda_execution.arn
}

output "execution_role_name" {
  description = "Lambda execution role name"
  value       = aws_iam_role.lambda_execution.name
}

output "shared_layer_arn" {
  description = "Shared Lambda layer ARN"
  value       = aws_lambda_layer_version.shared.arn
}

output "log_group_arns" {
  description = "CloudWatch Log Group ARNs"
  value = {
    ingest  = aws_cloudwatch_log_group.ingest.arn
    process = aws_cloudwatch_log_group.process.arn
    api     = aws_cloudwatch_log_group.api.arn
    mcp     = aws_cloudwatch_log_group.mcp.arn
  }
}
