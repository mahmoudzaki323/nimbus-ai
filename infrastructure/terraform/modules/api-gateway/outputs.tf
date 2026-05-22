output "api_id" {
  description = "API Gateway REST API ID"
  value       = aws_api_gateway_rest_api.main.id
}

output "api_arn" {
  description = "API Gateway REST API ARN"
  value       = aws_api_gateway_rest_api.main.arn
}

output "api_execution_arn" {
  description = "API Gateway execution ARN"
  value       = aws_api_gateway_rest_api.main.execution_arn
}

output "api_endpoint" {
  description = "API Gateway invoke URL"
  value       = aws_api_gateway_stage.main.invoke_url
}

output "stage_name" {
  description = "API Gateway stage name"
  value       = aws_api_gateway_stage.main.stage_name
}

output "authorizer_id" {
  description = "Cognito authorizer ID"
  value       = aws_api_gateway_authorizer.cognito.id
}

output "usage_plan_id" {
  description = "MCP usage plan ID"
  value       = aws_api_gateway_usage_plan.mcp.id
}

# Resource IDs for Lambda integrations
output "captures_resource_id" {
  description = "Captures resource ID"
  value       = aws_api_gateway_resource.captures.id
}

output "tasks_resource_id" {
  description = "Tasks resource ID"
  value       = aws_api_gateway_resource.tasks.id
}

output "task_resource_id" {
  description = "Task (single) resource ID"
  value       = aws_api_gateway_resource.task.id
}

output "sequences_resource_id" {
  description = "Sequences resource ID"
  value       = aws_api_gateway_resource.sequences.id
}

output "search_resource_id" {
  description = "Search resource ID"
  value       = aws_api_gateway_resource.search.id
}

output "mcp_v1_resource_id" {
  description = "MCP v1 resource ID"
  value       = aws_api_gateway_resource.mcp_v1.id
}

output "users_resource_id" {
  description = "Users resource ID"
  value       = aws_api_gateway_resource.users.id
}

output "users_me_resource_id" {
  description = "Users/me resource ID"
  value       = aws_api_gateway_resource.users_me.id
}

output "users_me_settings_resource_id" {
  description = "Users/me/settings resource ID"
  value       = aws_api_gateway_resource.users_me_settings.id
}

output "api_keys_resource_id" {
  description = "API keys resource ID"
  value       = aws_api_gateway_resource.api_keys.id
}

output "api_key_resource_id" {
  description = "API key (single) resource ID"
  value       = aws_api_gateway_resource.api_key.id
}
