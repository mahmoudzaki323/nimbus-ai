# ==============================================================================
# Lambda Module - Execution Role and Placeholder Functions
# ==============================================================================

# Lambda Execution Role
resource "aws_iam_role" "lambda_execution" {
  name = "${var.name_prefix}-lambda-execution-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Action = "sts:AssumeRole"
        Effect = "Allow"
        Principal = {
          Service = "lambda.amazonaws.com"
        }
      }
    ]
  })

  tags = var.tags
}

# Basic Lambda execution policy (CloudWatch Logs)
resource "aws_iam_role_policy_attachment" "lambda_basic" {
  role       = aws_iam_role.lambda_execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

# VPC execution policy (for RDS access)
resource "aws_iam_role_policy_attachment" "lambda_vpc" {
  role       = aws_iam_role.lambda_execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaVPCAccessExecutionRole"
}

# Custom policy for Nimbus resources
resource "aws_iam_policy" "lambda_nimbus" {
  name        = "${var.name_prefix}-lambda-nimbus-policy"
  description = "Custom policy for Nimbus Lambda functions"

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      # S3 access for captures
      {
        Sid    = "S3Access"
        Effect = "Allow"
        Action = [
          "s3:GetObject",
          "s3:PutObject",
          "s3:DeleteObject",
          "s3:ListBucket"
        ]
        Resource = [
          var.s3_bucket_arn,
          "${var.s3_bucket_arn}/*"
        ]
      },
      # SQS access
      {
        Sid    = "SQSAccess"
        Effect = "Allow"
        Action = [
          "sqs:SendMessage",
          "sqs:ReceiveMessage",
          "sqs:DeleteMessage",
          "sqs:GetQueueAttributes",
          "sqs:GetQueueUrl"
        ]
        Resource = var.sqs_queue_arns
      },
      # Secrets Manager access for DB credentials and API keys
      {
        Sid    = "SecretsManagerAccess"
        Effect = "Allow"
        Action = [
          "secretsmanager:GetSecretValue",
          "secretsmanager:DescribeSecret"
        ]
        Resource = [
          var.rds_secret_arn,
          var.secrets_manager_arn
        ]
      },
      # X-Ray tracing
      {
        Sid    = "XRayAccess"
        Effect = "Allow"
        Action = [
          "xray:PutTraceSegments",
          "xray:PutTelemetryRecords"
        ]
        Resource = "*"
      }
    ]
  })

  tags = var.tags
}

resource "aws_iam_role_policy_attachment" "lambda_nimbus" {
  role       = aws_iam_role.lambda_execution.name
  policy_arn = aws_iam_policy.lambda_nimbus.arn
}

# CloudWatch Log Groups for Lambda functions
resource "aws_cloudwatch_log_group" "ingest" {
  name              = "/aws/lambda/${var.name_prefix}-ingest"
  retention_in_days = 30

  tags = var.tags
}

resource "aws_cloudwatch_log_group" "process" {
  name              = "/aws/lambda/${var.name_prefix}-process"
  retention_in_days = 30

  tags = var.tags
}

resource "aws_cloudwatch_log_group" "api" {
  name              = "/aws/lambda/${var.name_prefix}-api"
  retention_in_days = 30

  tags = var.tags
}

resource "aws_cloudwatch_log_group" "mcp" {
  name              = "/aws/lambda/${var.name_prefix}-mcp"
  retention_in_days = 30

  tags = var.tags
}

# Placeholder Lambda Layer for shared code
resource "aws_lambda_layer_version" "shared" {
  layer_name          = "${var.name_prefix}-shared-layer"
  description         = "Shared utilities and dependencies"
  compatible_runtimes = [var.lambda_runtime]

  # Placeholder - will be replaced with actual code
  filename         = data.archive_file.placeholder_layer.output_path
  source_code_hash = data.archive_file.placeholder_layer.output_base64sha256
}

# Create placeholder files
resource "local_file" "placeholder_layer" {
  content  = "// Placeholder for shared Lambda layer"
  filename = "${path.module}/placeholder/nodejs/index.js"
}

data "archive_file" "placeholder_layer" {
  type        = "zip"
  source_dir  = "${path.module}/placeholder"
  output_path = "${path.module}/placeholder-layer.zip"

  depends_on = [local_file.placeholder_layer]
}
