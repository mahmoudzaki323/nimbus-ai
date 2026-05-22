output "capture_ingest_queue_url" {
  description = "Capture ingest queue URL"
  value       = aws_sqs_queue.capture_ingest.url
}

output "capture_ingest_queue_arn" {
  description = "Capture ingest queue ARN"
  value       = aws_sqs_queue.capture_ingest.arn
}

output "capture_ingest_queue_name" {
  description = "Capture ingest queue name"
  value       = aws_sqs_queue.capture_ingest.name
}

output "capture_ingest_dlq_url" {
  description = "Capture ingest DLQ URL"
  value       = aws_sqs_queue.capture_ingest_dlq.url
}

output "capture_ingest_dlq_arn" {
  description = "Capture ingest DLQ ARN"
  value       = aws_sqs_queue.capture_ingest_dlq.arn
}

output "processing_queue_url" {
  description = "Processing queue URL"
  value       = aws_sqs_queue.processing.url
}

output "processing_queue_arn" {
  description = "Processing queue ARN"
  value       = aws_sqs_queue.processing.arn
}

output "processing_queue_name" {
  description = "Processing queue name"
  value       = aws_sqs_queue.processing.name
}

output "processing_dlq_url" {
  description = "Processing DLQ URL"
  value       = aws_sqs_queue.processing_dlq.url
}

output "processing_dlq_arn" {
  description = "Processing DLQ ARN"
  value       = aws_sqs_queue.processing_dlq.arn
}

output "queue_arns" {
  description = "List of all queue ARNs"
  value = [
    aws_sqs_queue.capture_ingest.arn,
    aws_sqs_queue.capture_ingest_dlq.arn,
    aws_sqs_queue.processing.arn,
    aws_sqs_queue.processing_dlq.arn
  ]
}
