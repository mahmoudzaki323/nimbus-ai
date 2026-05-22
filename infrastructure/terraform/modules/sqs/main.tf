# ==============================================================================
# SQS Module - Processing Queues
# ==============================================================================

# Dead Letter Queue for Capture Ingest
resource "aws_sqs_queue" "capture_ingest_dlq" {
  name                       = "${var.name_prefix}-capture-ingest-dlq"
  message_retention_seconds  = 1209600 # 14 days
  visibility_timeout_seconds = var.visibility_timeout

  tags = merge(var.tags, {
    Name = "${var.name_prefix}-capture-ingest-dlq"
    Type = "dlq"
  })
}

# Capture Ingest Queue - for incoming captures from desktop app
resource "aws_sqs_queue" "capture_ingest" {
  name                       = "${var.name_prefix}-capture-ingest"
  visibility_timeout_seconds = var.visibility_timeout
  message_retention_seconds  = var.message_retention
  delay_seconds              = 0
  max_message_size           = 262144 # 256 KB
  receive_wait_time_seconds  = 20     # Long polling

  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.capture_ingest_dlq.arn
    maxReceiveCount     = 3
  })

  tags = merge(var.tags, {
    Name = "${var.name_prefix}-capture-ingest"
    Type = "main"
  })
}

# Dead Letter Queue for Processing
resource "aws_sqs_queue" "processing_dlq" {
  name                       = "${var.name_prefix}-processing-dlq"
  message_retention_seconds  = 1209600 # 14 days
  visibility_timeout_seconds = var.visibility_timeout

  tags = merge(var.tags, {
    Name = "${var.name_prefix}-processing-dlq"
    Type = "dlq"
  })
}

# Processing Queue - for AI processing jobs
resource "aws_sqs_queue" "processing" {
  name                       = "${var.name_prefix}-processing"
  visibility_timeout_seconds = var.visibility_timeout
  message_retention_seconds  = var.message_retention
  delay_seconds              = 0
  max_message_size           = 262144 # 256 KB
  receive_wait_time_seconds  = 20     # Long polling

  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.processing_dlq.arn
    maxReceiveCount     = 3
  })

  tags = merge(var.tags, {
    Name = "${var.name_prefix}-processing"
    Type = "main"
  })
}

# Queue Policy for S3 notifications to capture ingest queue
resource "aws_sqs_queue_policy" "capture_ingest" {
  queue_url = aws_sqs_queue.capture_ingest.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "AllowS3Notifications"
        Effect    = "Allow"
        Principal = {
          Service = "s3.amazonaws.com"
        }
        Action   = "sqs:SendMessage"
        Resource = aws_sqs_queue.capture_ingest.arn
        Condition = {
          ArnLike = {
            "aws:SourceArn" = "arn:aws:s3:::${var.name_prefix}-captures-*"
          }
        }
      }
    ]
  })
}

# CloudWatch Alarms for DLQ monitoring
resource "aws_cloudwatch_metric_alarm" "capture_ingest_dlq_alarm" {
  alarm_name          = "${var.name_prefix}-capture-ingest-dlq-alarm"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 1
  metric_name         = "ApproximateNumberOfMessagesVisible"
  namespace           = "AWS/SQS"
  period              = 300
  statistic           = "Sum"
  threshold           = 0
  alarm_description   = "Alert when messages appear in capture ingest DLQ"

  dimensions = {
    QueueName = aws_sqs_queue.capture_ingest_dlq.name
  }

  tags = var.tags
}

resource "aws_cloudwatch_metric_alarm" "processing_dlq_alarm" {
  alarm_name          = "${var.name_prefix}-processing-dlq-alarm"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 1
  metric_name         = "ApproximateNumberOfMessagesVisible"
  namespace           = "AWS/SQS"
  period              = 300
  statistic           = "Sum"
  threshold           = 0
  alarm_description   = "Alert when messages appear in processing DLQ"

  dimensions = {
    QueueName = aws_sqs_queue.processing_dlq.name
  }

  tags = var.tags
}
