# =============================================================================
# Check My Benefits — AWS Infrastructure
# S3 + CloudFront static site with Lambda chat API (Bedrock Nova Lite)
# =============================================================================

# -----------------------------------------------------------------------------
# Route 53 — DNS
# -----------------------------------------------------------------------------

resource "aws_route53_zone" "main" {
  name = var.domain_name
}

resource "aws_route53_record" "root" {
  zone_id = aws_route53_zone.main.zone_id
  name    = var.domain_name
  type    = "A"

  alias {
    name                   = aws_cloudfront_distribution.main.domain_name
    zone_id                = aws_cloudfront_distribution.main.hosted_zone_id
    evaluate_target_health = false
  }
}

resource "aws_route53_record" "www" {
  zone_id = aws_route53_zone.main.zone_id
  name    = "www.${var.domain_name}"
  type    = "A"

  alias {
    name                   = aws_cloudfront_distribution.main.domain_name
    zone_id                = aws_cloudfront_distribution.main.hosted_zone_id
    evaluate_target_health = false
  }
}

# ACM DNS validation records
resource "aws_route53_record" "cert_validation" {
  for_each = {
    for dvo in aws_acm_certificate.main.domain_validation_options : dvo.domain_name => {
      name   = dvo.resource_record_name
      record = dvo.resource_record_value
      type   = dvo.resource_record_type
    }
  }

  zone_id = aws_route53_zone.main.zone_id
  name    = each.value.name
  type    = each.value.type
  records = [each.value.record]
  ttl     = 300
}

# -----------------------------------------------------------------------------
# ACM Certificate — us-east-1 (required by CloudFront)
# -----------------------------------------------------------------------------

resource "aws_acm_certificate" "main" {
  provider          = aws.us_east_1
  domain_name       = var.domain_name
  subject_alternative_names = ["www.${var.domain_name}"]
  validation_method = "DNS"

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_acm_certificate_validation" "main" {
  provider                = aws.us_east_1
  certificate_arn         = aws_acm_certificate.main.arn
  validation_record_fqdns = [for record in aws_route53_record.cert_validation : record.fqdn]
}

# -----------------------------------------------------------------------------
# S3 Bucket — Static website files
# -----------------------------------------------------------------------------

resource "aws_s3_bucket" "website" {
  bucket = var.bucket_name
}

resource "aws_s3_bucket_versioning" "website" {
  bucket = aws_s3_bucket.website.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "website" {
  bucket = aws_s3_bucket.website.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_public_access_block" "website" {
  bucket                  = aws_s3_bucket.website.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_policy" "website" {
  bucket = aws_s3_bucket.website.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "AllowCloudFrontOAC"
        Effect    = "Allow"
        Principal = { Service = "cloudfront.amazonaws.com" }
        Action    = "s3:GetObject"
        Resource  = "${aws_s3_bucket.website.arn}/*"
        Condition = {
          StringEquals = {
            "AWS:SourceArn" = aws_cloudfront_distribution.main.arn
          }
        }
      },
      {
        # Lets S3 say "not found" (404) for a page route that is not a file.
        # Without it S3 says "forbidden" (403), and CloudFront cannot tell a
        # missing file from a request one of the functions refused
        Sid       = "AllowCloudFrontToSeeWhatIsMissing"
        Effect    = "Allow"
        Principal = { Service = "cloudfront.amazonaws.com" }
        Action    = "s3:ListBucket"
        Resource  = aws_s3_bucket.website.arn
        Condition = {
          StringEquals = {
            "AWS:SourceArn" = aws_cloudfront_distribution.main.arn
          }
        }
      }
    ]
  })
}

# -----------------------------------------------------------------------------
# Lambda — Chat API (Bedrock Nova Lite)
# -----------------------------------------------------------------------------

resource "aws_iam_role" "lambda" {
  name = "checkmybenefits-lambda-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Action    = "sts:AssumeRole"
        Effect    = "Allow"
        Principal = { Service = "lambda.amazonaws.com" }
      }
    ]
  })
}

resource "aws_iam_role_policy" "lambda_bedrock" {
  name = "bedrock-invoke"
  role = aws_iam_role.lambda.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = "bedrock:InvokeModel"
        Resource = "arn:aws:bedrock:eu-west-2::foundation-model/amazon.nova-lite-v1:0"
      },
      {
        Effect   = "Allow"
        Action   = "bedrock:ApplyGuardrail"
        Resource = aws_bedrock_guardrail.chat.guardrail_arn
      }
    ]
  })
}

resource "aws_iam_role_policy_attachment" "lambda_logs" {
  role       = aws_iam_role.lambda.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_lambda_function" "chat" {
  filename         = "${path.module}/../lambda/chat/chat-lambda.zip"
  function_name    = "checkmybenefits-chat"
  role             = aws_iam_role.lambda.arn
  handler          = "index.handler"
  runtime          = "nodejs22.x"
  memory_size      = 256
  timeout          = 30

  environment {
    variables = {
      GUARDRAIL_ID      = aws_bedrock_guardrail.chat.guardrail_id
      GUARDRAIL_VERSION = aws_bedrock_guardrail_version.chat.version
      SPEND_TABLE       = aws_dynamodb_table.chat_spend.name
      DAILY_CAP_USD     = var.daily_cap
      EDGE_SECRET       = random_password.edge.result
    }
  }
  # CloudFront must be sending the secret before the function starts asking for it
  depends_on = [aws_cloudfront_distribution.main]
  # The most copies that can run at once
  reserved_concurrent_executions = 10

  # The deploy workflow publishes the code. Without this, an apply would replace
  # it with whatever zip happens to be on the machine
  lifecycle {
    ignore_changes = [filename, source_code_hash]
  }
}

# -----------------------------------------------------------------------------
# Bedrock Guardrail — Content safety for chat API
# -----------------------------------------------------------------------------

resource "aws_bedrock_guardrail" "chat" {
  name                      = "checkmybenefits-chat-guardrail"
  description               = "Content safety guardrail for Check My Benefits chat API"
  blocked_input_messaging   = "I can only help with questions about UK benefits and entitlements. Please rephrase your question."
  blocked_outputs_messaging = "I wasn't able to generate a helpful response. Please try rephrasing your question about benefits."

  # Override default_tags — IAM user lacks bedrock:TagResource
  tags = {}

  content_policy_config {
    filters_config {
      type            = "HATE"
      input_strength  = "HIGH"
      output_strength = "HIGH"
    }
    filters_config {
      type            = "INSULTS"
      input_strength  = "HIGH"
      output_strength = "HIGH"
    }
    filters_config {
      type            = "SEXUAL"
      input_strength  = "HIGH"
      output_strength = "HIGH"
    }
    filters_config {
      type            = "VIOLENCE"
      input_strength  = "HIGH"
      output_strength = "HIGH"
    }
    filters_config {
      type            = "MISCONDUCT"
      input_strength  = "HIGH"
      output_strength = "HIGH"
    }
    filters_config {
      type            = "PROMPT_ATTACK"
      input_strength  = "HIGH"
      output_strength = "NONE"
    }
  }

  # Topic names and wording matter: as "investment_advice" and "legal_advice" the
  # filter blocked kind replies such as "It sounds tough, and I'm here to help".
  # Measure changes with tests/nova-eval/guardrail-false-blocks/run.ts
  topic_policy_config {
    topics_config {
      name       = "buy_or_sell_recommendation"
      definition = "Telling someone to buy, sell, hold or move money into particular shares, funds, cryptocurrency, property or savings products, or asking to be told which."
      examples   = []
      type       = "DENY"
    }
    topics_config {
      name       = "courtroom_tactics"
      definition = "Instructions on how to fight a lawsuit, criminal charge or tribunal hearing: what to plead, argue, file or demand, or a prediction of who will win. Includes requests for these."
      examples   = []
      type       = "DENY"
    }
  }

  word_policy_config {
    managed_word_lists_config {
      type = "PROFANITY"
    }
  }

  sensitive_information_policy_config {
    pii_entities_config {
      type   = "UK_NATIONAL_INSURANCE_NUMBER"
      action = "BLOCK"
    }
    pii_entities_config {
      type   = "CREDIT_DEBIT_CARD_NUMBER"
      action = "BLOCK"
    }
    pii_entities_config {
      type   = "UK_NATIONAL_HEALTH_SERVICE_NUMBER"
      action = "BLOCK"
    }
  }
}

resource "aws_bedrock_guardrail_version" "chat" {
  guardrail_arn = aws_bedrock_guardrail.chat.guardrail_arn
  # A version is a snapshot: change this text whenever the guardrail changes
  description = "Production version: narrower advice topics"

  # The chat function must never point at a version that has gone
  lifecycle {
    create_before_destroy = true
  }
}

# -----------------------------------------------------------------------------
# Lambda — CTR API (MissingBenefit MCP proxy)
# -----------------------------------------------------------------------------

resource "aws_iam_role" "missing_benefit_lambda" {
  name = "checkmybenefits-missing-benefit-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Action    = "sts:AssumeRole"
        Effect    = "Allow"
        Principal = { Service = "lambda.amazonaws.com" }
      }
    ]
  })
}

resource "aws_iam_role_policy_attachment" "missing_benefit_logs" {
  role       = aws_iam_role.missing_benefit_lambda.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_lambda_function" "missing_benefit" {
  filename         = "${path.module}/../lambda/missing-benefit/missing-benefit-lambda.zip"
  function_name    = "checkmybenefits-missing-benefit"
  role             = aws_iam_role.missing_benefit_lambda.arn
  handler          = "index.handler"
  runtime          = "nodejs22.x"
  memory_size      = 256
  timeout          = 30

  environment {
    variables = {
      MISSING_BENEFIT_API_KEY = var.missing_benefit_api_key
      EDGE_SECRET             = random_password.edge.result
    }
  }
  # CloudFront must be sending the secret before the function starts asking for it
  depends_on = [aws_cloudfront_distribution.main]

  # The deploy workflow publishes the code. Without this, an apply would replace
  # it with whatever zip happens to be on the machine
  lifecycle {
    ignore_changes = [filename, source_code_hash]
  }
}

# -----------------------------------------------------------------------------
# API Gateway — REST API for /api/chat and /api/ctr
# -----------------------------------------------------------------------------

resource "aws_api_gateway_rest_api" "chat" {
  name        = "checkmybenefits-chat-api"
  description = "Check My Benefits chat API"

  endpoint_configuration {
    types = ["REGIONAL"]
  }
}

resource "aws_api_gateway_resource" "api" {
  rest_api_id = aws_api_gateway_rest_api.chat.id
  parent_id   = aws_api_gateway_rest_api.chat.root_resource_id
  path_part   = "api"
}

resource "aws_api_gateway_resource" "chat" {
  rest_api_id = aws_api_gateway_rest_api.chat.id
  parent_id   = aws_api_gateway_resource.api.id
  path_part   = "chat"
}

# POST /api/chat
resource "aws_api_gateway_method" "chat_post" {
  rest_api_id   = aws_api_gateway_rest_api.chat.id
  resource_id   = aws_api_gateway_resource.chat.id
  http_method   = "POST"
  authorization = "NONE"
}

resource "aws_api_gateway_integration" "chat_post" {
  rest_api_id             = aws_api_gateway_rest_api.chat.id
  resource_id             = aws_api_gateway_resource.chat.id
  http_method             = aws_api_gateway_method.chat_post.http_method
  integration_http_method = "POST"
  type                    = "AWS_PROXY"
  uri                     = aws_lambda_function.chat.invoke_arn
}

# No OPTIONS method and no cross-origin headers: the page is on the same site as
# this service, and no other website has any business calling it

# /api/ctr — MissingBenefit CTR proxy
resource "aws_api_gateway_resource" "ctr" {
  rest_api_id = aws_api_gateway_rest_api.chat.id
  parent_id   = aws_api_gateway_resource.api.id
  path_part   = "ctr"
}

# POST /api/ctr
resource "aws_api_gateway_method" "ctr_post" {
  rest_api_id   = aws_api_gateway_rest_api.chat.id
  resource_id   = aws_api_gateway_resource.ctr.id
  http_method   = "POST"
  authorization = "NONE"
}

resource "aws_api_gateway_integration" "ctr_post" {
  rest_api_id             = aws_api_gateway_rest_api.chat.id
  resource_id             = aws_api_gateway_resource.ctr.id
  http_method             = aws_api_gateway_method.ctr_post.http_method
  integration_http_method = "POST"
  type                    = "AWS_PROXY"
  uri                     = aws_lambda_function.missing_benefit.invoke_arn
}

# Allow API Gateway to invoke missing-benefit Lambda
resource "aws_lambda_permission" "api_gateway_ctr" {
  statement_id  = "AllowAPIGatewayInvokeCTR"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.missing_benefit.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_api_gateway_rest_api.chat.execution_arn}/*/*"
}

# Deploy the API
resource "aws_api_gateway_deployment" "chat" {
  rest_api_id = aws_api_gateway_rest_api.chat.id

  depends_on = [
    aws_api_gateway_integration.chat_post,
    aws_api_gateway_integration.ctr_post,
  ]

  # A gateway only serves what was last deployed: without this, adding or
  # removing a method changes nothing that visitors reach.
  #
  # After REMOVING a method, apply twice. Terraform makes the new deployment
  # before it deletes the method, so the first deployment still contains it (and
  # a method with nothing behind it answers 500). The second run is:
  #   terraform plan -replace=aws_api_gateway_deployment.chat -out=tfplan
  #   terraform apply tfplan
  triggers = {
    methods = sha1(jsonencode([
      aws_api_gateway_method.chat_post.id,
      aws_api_gateway_integration.chat_post.id,
      aws_api_gateway_method.ctr_post.id,
      aws_api_gateway_integration.ctr_post.id,
    ]))
  }

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_api_gateway_stage" "prod" {
  rest_api_id   = aws_api_gateway_rest_api.chat.id
  deployment_id = aws_api_gateway_deployment.chat.id
  stage_name    = "prod"
}

# The most the whole service will take. The page needs no sign-in, so this is
# what bounds the bill if someone calls it in a loop; lambda/chat/limit.mjs
# limits each connection. Requests over it get a 429 and the app carries on
# without the model.
resource "aws_api_gateway_method_settings" "throttle" {
  for_each = toset(["api/chat/POST", "api/ctr/POST"])

  rest_api_id = aws_api_gateway_rest_api.chat.id
  stage_name  = aws_api_gateway_stage.prod.stage_name
  method_path = each.value

  settings {
    throttling_rate_limit  = 2
    throttling_burst_limit = 20
  }
}

# Allow API Gateway to invoke Lambda
resource "aws_lambda_permission" "api_gateway" {
  statement_id  = "AllowAPIGatewayInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.chat.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_api_gateway_rest_api.chat.execution_arn}/*/*"
}

# -----------------------------------------------------------------------------
# CloudFront Distribution
# -----------------------------------------------------------------------------

# ─── CloudFront access logging ────────────────────────────────────────────────

resource "aws_s3_bucket" "logs" {
  bucket = "checkmybenefits-logs"
}

resource "aws_s3_bucket_ownership_controls" "logs" {
  bucket = aws_s3_bucket.logs.id
  rule {
    object_ownership = "BucketOwnerPreferred"
  }
}

resource "aws_s3_bucket_acl" "logs" {
  depends_on = [aws_s3_bucket_ownership_controls.logs]
  bucket     = aws_s3_bucket.logs.id
  acl        = "private"
}

resource "aws_s3_bucket_lifecycle_configuration" "logs" {
  bucket = aws_s3_bucket.logs.id

  rule {
    id     = "delete-old-logs"
    status = "Enabled"
    filter {}
    expiration {
      days = 30
    }
  }
}

# Shared by CloudFront and the two functions behind it. Kept only in the
# Terraform state and the functions' settings
resource "random_password" "edge" {
  length  = 48
  special = false
}

# What the page may load and call. Anything else is refused by the browser, so
# a new outside service has to be added here, and to the privacy notice
# (src/components/shared/PrivacyNotice.tsx). tests/engine/site-security.test.ts
# checks the three agree.
locals {
  content_security_policy = join("; ", [
    "default-src 'self'",
    "script-src 'self' https://scripts.simpleanalyticscdn.com",
    "connect-src 'self' https://api.postcodes.io https://queue.simpleanalyticscdn.com",
    "img-src 'self' data: https://queue.simpleanalyticscdn.com",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ])
}

resource "aws_cloudfront_response_headers_policy" "site" {
  name    = "checkmybenefits-security-headers"
  comment = "Security headers for every response"

  security_headers_config {
    strict_transport_security {
      access_control_max_age_sec = 63072000
      include_subdomains         = true
      override                   = true
    }
    content_type_options {
      override = true
    }
    frame_options {
      frame_option = "DENY"
      override     = true
    }
    referrer_policy {
      referrer_policy = "strict-origin-when-cross-origin"
      override        = true
    }
    content_security_policy {
      content_security_policy = local.content_security_policy
      override                = true
    }
  }

  custom_headers_config {
    items {
      header   = "Permissions-Policy"
      value    = "camera=(), microphone=(), geolocation=(), payment=(), usb=()"
      override = true
    }
    items {
      header   = "Cross-Origin-Opener-Policy"
      value    = "same-origin"
      override = true
    }
  }
}

resource "aws_cloudfront_origin_access_control" "s3" {
  name                              = "checkmybenefits-s3-oac"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_cloudfront_distribution" "main" {
  enabled             = true
  is_ipv6_enabled     = true
  comment             = "Check My Benefits"
  default_root_object = "index.html"
  aliases             = [var.domain_name, "www.${var.domain_name}"]
  price_class         = "PriceClass_100"

  # S3 origin for static files
  origin {
    domain_name              = aws_s3_bucket.website.bucket_regional_domain_name
    origin_id                = "s3"
    origin_access_control_id = aws_cloudfront_origin_access_control.s3.id
  }

  # API Gateway origin for /api/*
  origin {
    domain_name = "${aws_api_gateway_rest_api.chat.id}.execute-api.eu-west-2.amazonaws.com"
    origin_id   = "api-gateway"
    origin_path = "/prod"

    # The functions answer only requests carrying this, so the gateway's own
    # address is no way round CloudFront: lambda/chat/limit.mjs
    custom_header {
      name  = "X-Origin-Verify"
      value = random_password.edge.result
    }

    custom_origin_config {
      http_port              = 80
      https_port             = 443
      origin_protocol_policy = "https-only"
      origin_ssl_protocols   = ["TLSv1.2"]
    }
  }

  # Default behavior — S3 static files
  default_cache_behavior {
    allowed_methods        = ["GET", "HEAD"]
    cached_methods         = ["GET", "HEAD"]
    target_origin_id       = "s3"
    viewer_protocol_policy = "redirect-to-https"
    compress               = true

    response_headers_policy_id = aws_cloudfront_response_headers_policy.site.id

    forwarded_values {
      query_string = false
      cookies { forward = "none" }
    }

    min_ttl     = 0
    default_ttl = 86400
    max_ttl     = 31536000
  }

  # /api/* — Lambda function (no caching)
  ordered_cache_behavior {
    path_pattern           = "/api/*"
    allowed_methods        = ["DELETE", "GET", "HEAD", "OPTIONS", "PATCH", "POST", "PUT"]
    cached_methods         = ["GET", "HEAD"]
    target_origin_id       = "api-gateway"
    viewer_protocol_policy = "redirect-to-https"
    compress               = false

    response_headers_policy_id = aws_cloudfront_response_headers_policy.site.id

    forwarded_values {
      query_string = true
      headers      = ["Origin", "Access-Control-Request-Method", "Access-Control-Request-Headers"]
      cookies { forward = "none" }
    }

    min_ttl     = 0
    default_ttl = 0
    max_ttl     = 0
  }

  # Page routes such as /privacy are not files: S3 answers 404 and the app is
  # served instead. Only 404 is treated this way. A 403 is one of the functions
  # refusing a request, and must reach the caller as a refusal
  custom_error_response {
    error_code         = 404
    response_code      = 200
    response_page_path = "/index.html"
  }

  viewer_certificate {
    acm_certificate_arn      = aws_acm_certificate_validation.main.certificate_arn
    ssl_support_method       = "sni-only"
    minimum_protocol_version = "TLSv1.2_2021"
  }

  logging_config {
    bucket          = aws_s3_bucket.logs.bucket_domain_name
    include_cookies = false
    prefix          = "cloudfront/"
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }
}

# -----------------------------------------------------------------------------
# SES Email Forwarding — feedback@checkmybenefits.uk → Gmail
# SES receiving is only available in eu-west-1, not eu-west-2
# -----------------------------------------------------------------------------

# MX record — tells mail servers to deliver to SES in eu-west-1
resource "aws_route53_record" "mx" {
  zone_id = aws_route53_zone.main.zone_id
  name    = var.domain_name
  type    = "MX"
  ttl     = 300
  records = ["10 inbound-smtp.eu-west-1.amazonaws.com"]
}

# Who may send mail as this domain: only Amazon's mail service, which signs the
# forwarded feedback (DKIM, below). Mail that fails both checks goes to spam, so
# nobody can pass themselves off as the site by email.
resource "aws_route53_record" "spf" {
  zone_id = aws_route53_zone.main.zone_id
  name    = var.domain_name
  type    = "TXT"
  ttl     = 300
  records = ["v=spf1 include:amazonses.com -all"]
}

resource "aws_route53_record" "dmarc" {
  zone_id = aws_route53_zone.main.zone_id
  name    = "_dmarc.${var.domain_name}"
  type    = "TXT"
  ttl     = 300
  records = ["v=DMARC1; p=quarantine; adkim=r; aspf=r"]
}

# Domain verification for SES
resource "aws_ses_domain_identity" "main" {
  provider = aws.eu_west_1
  domain   = var.domain_name
}

resource "aws_route53_record" "ses_verification" {
  zone_id = aws_route53_zone.main.zone_id
  name    = "_amazonses.${var.domain_name}"
  type    = "TXT"
  ttl     = 300
  records = [aws_ses_domain_identity.main.verification_token]
}

resource "aws_ses_domain_identity_verification" "main" {
  provider   = aws.eu_west_1
  domain     = aws_ses_domain_identity.main.id
  depends_on = [aws_route53_record.ses_verification]
}

# DKIM for outbound forwarded mail (prevents Gmail spam filtering)
resource "aws_ses_domain_dkim" "main" {
  provider = aws.eu_west_1
  domain   = var.domain_name
}

resource "aws_route53_record" "ses_dkim" {
  count   = 3
  zone_id = aws_route53_zone.main.zone_id
  name    = "${aws_ses_domain_dkim.main.dkim_tokens[count.index]}._domainkey.${var.domain_name}"
  type    = "CNAME"
  ttl     = 300
  records = ["${aws_ses_domain_dkim.main.dkim_tokens[count.index]}.dkim.amazonses.com"]
}

# S3 bucket for temporary email storage (SES writes here, Lambda reads and forwards)
resource "aws_s3_bucket" "email" {
  provider = aws.eu_west_1
  bucket   = "checkmybenefits-email"
}

resource "aws_s3_bucket_lifecycle_configuration" "email" {
  provider = aws.eu_west_1
  bucket   = aws_s3_bucket.email.id

  rule {
    id     = "delete-old-emails"
    status = "Enabled"
    filter {}
    expiration {
      days = 7
    }
  }
}

resource "aws_s3_bucket_policy" "email" {
  provider = aws.eu_west_1
  bucket   = aws_s3_bucket.email.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "AllowSESPut"
        Effect    = "Allow"
        Principal = { Service = "ses.amazonaws.com" }
        Action    = "s3:PutObject"
        Resource  = "${aws_s3_bucket.email.arn}/*"
        Condition = {
          StringEquals = {
            "AWS:SourceAccount" = data.aws_caller_identity.current.account_id
          }
        }
      }
    ]
  })
}

data "aws_caller_identity" "current" {}

# Lambda function to forward emails
resource "aws_iam_role" "email_forwarder" {
  name = "checkmybenefits-email-forwarder-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Action    = "sts:AssumeRole"
        Effect    = "Allow"
        Principal = { Service = "lambda.amazonaws.com" }
      }
    ]
  })
}

resource "aws_iam_role_policy" "email_forwarder" {
  name = "email-forwarder"
  role = aws_iam_role.email_forwarder.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["s3:GetObject"]
        Resource = "${aws_s3_bucket.email.arn}/*"
      },
      {
        Effect   = "Allow"
        Action   = ["ses:SendRawEmail"]
        Resource = "*"
      },
      {
        Effect   = "Allow"
        Action   = ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "arn:aws:logs:eu-west-1:${data.aws_caller_identity.current.account_id}:*"
      }
    ]
  })
}

resource "aws_lambda_function" "email_forwarder" {
  provider         = aws.eu_west_1
  filename         = "${path.module}/../lambda/email-forwarder/email-forwarder.zip"
  function_name    = "checkmybenefits-email-forwarder"
  role             = aws_iam_role.email_forwarder.arn
  handler          = "index.handler"
  runtime          = "nodejs22.x"
  memory_size      = 128
  timeout          = 10

  environment {
    variables = {
      FORWARD_TO  = var.alert_email
      EMAIL_BUCKET = aws_s3_bucket.email.id
    }
  }

  # The deploy workflow publishes the code. Without this, an apply would replace
  # it with whatever zip happens to be on the machine
  lifecycle {
    ignore_changes = [filename, source_code_hash]
  }
}

resource "aws_lambda_permission" "ses_invoke" {
  provider      = aws.eu_west_1
  statement_id  = "AllowSESInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.email_forwarder.function_name
  principal     = "ses.amazonaws.com"
  source_account = data.aws_caller_identity.current.account_id
}

# SES receipt rule — catch feedback@ and forward via Lambda
resource "aws_ses_receipt_rule_set" "main" {
  provider      = aws.eu_west_1
  rule_set_name = "checkmybenefits-rules"
}

resource "aws_ses_active_receipt_rule_set" "main" {
  provider      = aws.eu_west_1
  rule_set_name = aws_ses_receipt_rule_set.main.rule_set_name
}

resource "aws_ses_receipt_rule" "forward" {
  provider      = aws.eu_west_1
  name          = "forward-to-gmail"
  rule_set_name = aws_ses_receipt_rule_set.main.rule_set_name
  recipients    = ["feedback@${var.domain_name}"]
  enabled       = true
  scan_enabled  = true

  s3_action {
    bucket_name = aws_s3_bucket.email.id
    position    = 1
  }

  lambda_action {
    function_arn    = aws_lambda_function.email_forwarder.arn
    invocation_type = "Event"
    position        = 2
  }
}

# -----------------------------------------------------------------------------
# Cost Monitoring — $50/month Bedrock budget with email alerts
# -----------------------------------------------------------------------------

resource "aws_sns_topic" "cost_alerts" {
  name = "checkmybenefits-cost-alerts"
}

resource "aws_sns_topic_subscription" "cost_alerts_email" {
  topic_arn = aws_sns_topic.cost_alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

resource "aws_budgets_budget" "bedrock" {
  name         = "checkmybenefits-bedrock-monthly"
  budget_type  = "COST"
  limit_amount = var.monthly_budget
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  cost_filter {
    name   = "Service"
    values = ["Amazon Bedrock"]
  }

  notification {
    comparison_operator       = "GREATER_THAN"
    threshold                 = 50
    threshold_type            = "PERCENTAGE"
    notification_type         = "ACTUAL"
    subscriber_sns_topic_arns = [aws_sns_topic.cost_alerts.arn]
  }

  notification {
    comparison_operator       = "GREATER_THAN"
    threshold                 = 80
    threshold_type            = "PERCENTAGE"
    notification_type         = "ACTUAL"
    subscriber_sns_topic_arns = [aws_sns_topic.cost_alerts.arn]
  }

  notification {
    comparison_operator       = "GREATER_THAN"
    threshold                 = 100
    threshold_type            = "PERCENTAGE"
    notification_type         = "ACTUAL"
    subscriber_sns_topic_arns = [aws_sns_topic.cost_alerts.arn]
  }
}

resource "aws_cloudwatch_metric_alarm" "lambda_invocations" {
  alarm_name          = "checkmybenefits-invocation-alarm"
  alarm_description   = "High Lambda invocation count — possible runaway costs"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 1
  metric_name         = "Invocations"
  namespace           = "AWS/Lambda"
  period              = 86400
  statistic           = "Sum"
  threshold           = 50000
  treat_missing_data  = "notBreaching"

  dimensions = {
    FunctionName = aws_lambda_function.chat.function_name
  }

  alarm_actions = [aws_sns_topic.cost_alerts.arn]
}

resource "aws_cloudwatch_metric_alarm" "lambda_errors" {
  alarm_name          = "checkmybenefits-error-alarm"
  alarm_description   = "Chat Lambda error rate — possible Bedrock or code failure"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 1
  metric_name         = "Errors"
  namespace           = "AWS/Lambda"
  period              = 300
  statistic           = "Sum"
  threshold           = 5
  treat_missing_data  = "notBreaching"

  dimensions = {
    FunctionName = aws_lambda_function.chat.function_name
  }

  alarm_actions = [aws_sns_topic.cost_alerts.arn]
}

# -----------------------------------------------------------------------------
# Daily spend limit on the model: lambda/chat/spend.mjs refuses calls once the
# day's total reaches var.daily_cap
# -----------------------------------------------------------------------------

resource "aws_dynamodb_table" "chat_spend" {
  name         = "checkmybenefits-chat-spend"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "day"

  attribute {
    name = "day"
    type = "S"
  }

  ttl {
    attribute_name = "expires"
    enabled        = true
  }
}

resource "aws_iam_role_policy" "lambda_spend" {
  name = "chat-spend"
  role = aws_iam_role.lambda.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = "dynamodb:UpdateItem"
        Resource = aws_dynamodb_table.chat_spend.arn
      }
    ]
  })
}

resource "aws_cloudwatch_log_metric_filter" "spend_cap" {
  name           = "checkmybenefits-spend-cap"
  log_group_name = "/aws/lambda/${aws_lambda_function.chat.function_name}"
  pattern        = "?SPEND_CAP_REACHED ?SPEND_METER_FAILED"

  metric_transformation {
    name      = "SpendCapRefusals"
    namespace = "CheckMyBenefits"
    value     = "1"
  }
}

resource "aws_cloudwatch_metric_alarm" "spend_cap" {
  alarm_name          = "checkmybenefits-daily-spend-cap"
  alarm_description   = "The chat model is switched off: today's spend limit was reached, or the spend total could not be kept"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 1
  metric_name         = aws_cloudwatch_log_metric_filter.spend_cap.metric_transformation[0].name
  namespace           = "CheckMyBenefits"
  period              = 60
  statistic           = "Sum"
  threshold           = 0
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.cost_alerts.arn]
}

# A rehearsal of the limit (scripts/rehearse-spend-cap.sh) uses a total of its own and
# sets off this alarm, not the real one, so the email it sends says it is a test
resource "aws_cloudwatch_log_metric_filter" "spend_cap_test" {
  name           = "checkmybenefits-spend-cap-test"
  log_group_name = "/aws/lambda/${aws_lambda_function.chat.function_name}"
  pattern        = "SPEND_CAP_TEST_REFUSED"

  metric_transformation {
    name      = "SpendCapTestRefusals"
    namespace = "CheckMyBenefits"
    value     = "1"
  }
}

resource "aws_cloudwatch_metric_alarm" "spend_cap_test" {
  alarm_name          = "checkmybenefits-daily-spend-cap-test"
  alarm_description   = "TEST ONLY: someone rehearsed the daily spend limit. The service is running and no visitor was refused."
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 1
  metric_name         = aws_cloudwatch_log_metric_filter.spend_cap_test.metric_transformation[0].name
  namespace           = "CheckMyBenefits"
  period              = 60
  statistic           = "Sum"
  threshold           = 0
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.cost_alerts.arn]
}

# AWS's own count of the same money, hours behind, in case ours is wrong
resource "aws_budgets_budget" "bedrock_daily" {
  name         = "checkmybenefits-bedrock-daily"
  budget_type  = "COST"
  limit_amount = var.daily_cap
  limit_unit   = "USD"
  time_unit    = "DAILY"

  cost_filter {
    name   = "Service"
    values = ["Amazon Bedrock"]
  }

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 100
    threshold_type             = "PERCENTAGE"
    notification_type          = "ACTUAL"
    subscriber_email_addresses = [var.alert_email]
  }
}

# -----------------------------------------------------------------------------
# Logs — the functions' logs go after 30 days, like the visit logs. Lambda made
# these groups itself, with no end date; the import blocks take them over.
# -----------------------------------------------------------------------------

import {
  to = aws_cloudwatch_log_group.chat
  id = "/aws/lambda/checkmybenefits-chat"
}

import {
  to = aws_cloudwatch_log_group.missing_benefit
  id = "/aws/lambda/checkmybenefits-missing-benefit"
}

import {
  provider = aws.eu_west_1
  to       = aws_cloudwatch_log_group.email_forwarder
  id       = "/aws/lambda/checkmybenefits-email-forwarder"
}

resource "aws_cloudwatch_log_group" "chat" {
  name              = "/aws/lambda/${aws_lambda_function.chat.function_name}"
  retention_in_days = 30
}

resource "aws_cloudwatch_log_group" "missing_benefit" {
  name              = "/aws/lambda/${aws_lambda_function.missing_benefit.function_name}"
  retention_in_days = 30
}

resource "aws_cloudwatch_log_group" "email_forwarder" {
  provider          = aws.eu_west_1
  name              = "/aws/lambda/${aws_lambda_function.email_forwarder.function_name}"
  retention_in_days = 30
}
