# ==============================================================================
# S3 Module - Screenshot Storage
# ==============================================================================

# Main captures bucket
resource "aws_s3_bucket" "captures" {
  bucket = "${var.name_prefix}-captures-${var.account_id}"

  tags = merge(var.tags, {
    Name = "${var.name_prefix}-captures"
  })
}

# Enable versioning for data protection
resource "aws_s3_bucket_versioning" "captures" {
  bucket = aws_s3_bucket.captures.id

  versioning_configuration {
    status = "Enabled"
  }
}

# Server-side encryption (AES-256)
resource "aws_s3_bucket_server_side_encryption_configuration" "captures" {
  bucket = aws_s3_bucket.captures.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
    bucket_key_enabled = true
  }
}

# Block public access
resource "aws_s3_bucket_public_access_block" "captures" {
  bucket = aws_s3_bucket.captures.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# Lifecycle rules for cost optimization
resource "aws_s3_bucket_lifecycle_configuration" "captures" {
  bucket = aws_s3_bucket.captures.id

  rule {
    id     = "transition-to-ia"
    status = "Enabled"

    filter {
      prefix = "screenshots/"
    }

    transition {
      days          = var.screenshot_retention_days
      storage_class = "STANDARD_IA"
    }

    # Move to Glacier after 90 days
    transition {
      days          = 90
      storage_class = "GLACIER_IR"
    }

    # Expire after configured days (if > 0)
    dynamic "expiration" {
      for_each = var.screenshot_expiration_days > 0 ? [1] : []
      content {
        days = var.screenshot_expiration_days
      }
    }

    # Clean up old versions
    noncurrent_version_expiration {
      noncurrent_days = 30
    }
  }

  rule {
    id     = "abort-incomplete-uploads"
    status = "Enabled"

    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }
}

# CORS configuration for uploads from desktop app
resource "aws_s3_bucket_cors_configuration" "captures" {
  bucket = aws_s3_bucket.captures.id

  cors_rule {
    allowed_headers = ["*"]
    allowed_methods = ["GET", "PUT", "POST", "DELETE", "HEAD"]
    allowed_origins = ["*"] # Will be restricted in production
    expose_headers  = ["ETag", "x-amz-meta-*"]
    max_age_seconds = 3600
  }
}

# Bucket policy for CloudFront OAC access
resource "aws_s3_bucket_policy" "captures" {
  bucket = aws_s3_bucket.captures.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "AllowCloudFrontOAC"
        Effect    = "Allow"
        Principal = {
          Service = "cloudfront.amazonaws.com"
        }
        Action   = "s3:GetObject"
        Resource = "${aws_s3_bucket.captures.arn}/*"
        Condition = {
          StringEquals = {
            "AWS:SourceArn" = var.cloudfront_distribution_arn
          }
        }
      }
    ]
  })

  # Only apply when CloudFront ARN is provided
  count = var.cloudfront_distribution_arn != "" ? 1 : 0
}

# Notification configuration (for processing pipeline)
resource "aws_s3_bucket_notification" "captures" {
  bucket = aws_s3_bucket.captures.id

  # SQS notification for new captures
  dynamic "queue" {
    for_each = var.sqs_queue_arn != "" ? [1] : []
    content {
      queue_arn     = var.sqs_queue_arn
      events        = ["s3:ObjectCreated:*"]
      filter_prefix = "screenshots/"
    }
  }
}
