# Docker image registry. Separate from ../app because the images must exist
# before the servers start, and stay when the app stack is destroyed.

terraform {
  required_version = ">= 1.11"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
  # The bucket name is given by deploy.ps1 (it contains the account id).
  backend "s3" {
    key          = "registry/terraform.tfstate"
    region       = "us-east-1"
    encrypt      = true
    use_lockfile = true # lock in S3, no DynamoDB table
  }
}

provider "aws" {
  region = "us-east-1"
  default_tags {
    tags = { Project = "cloudops", ManagedBy = "terraform" }
  }
}

resource "aws_ecr_repository" "app" {
  for_each             = toset(["backend", "frontend"])
  name                 = "cloudops-${each.key}"
  image_tag_mutability = "IMMUTABLE"
  force_delete         = true # "destroy.ps1 -All" also deletes the images
}

resource "aws_ecr_lifecycle_policy" "keep_last" {
  for_each   = aws_ecr_repository.app
  repository = each.value.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the last 3 images"
      selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 3 }
      action       = { type = "expire" }
    }]
  })
}
