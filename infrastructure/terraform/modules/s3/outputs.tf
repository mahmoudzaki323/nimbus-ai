output "captures_bucket_id" {
  description = "Captures bucket ID"
  value       = aws_s3_bucket.captures.id
}

output "captures_bucket_arn" {
  description = "Captures bucket ARN"
  value       = aws_s3_bucket.captures.arn
}

output "captures_bucket_domain_name" {
  description = "Captures bucket domain name"
  value       = aws_s3_bucket.captures.bucket_domain_name
}

output "captures_bucket_regional_domain_name" {
  description = "Captures bucket regional domain name"
  value       = aws_s3_bucket.captures.bucket_regional_domain_name
}
