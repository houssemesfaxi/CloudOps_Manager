# CloudOps Manager on AWS: load balancer -> 2 servers -> PostgreSQL.
# Do not run by hand: use ../deploy.ps1 and ../destroy.ps1.

terraform {
  required_version = ">= 1.11"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.7"
    }
  }
  # The bucket name is given by deploy.ps1 (it contains the account id).
  backend "s3" {
    key          = "app/terraform.tfstate"
    region       = "us-east-1"
    encrypt      = true
    use_lockfile = true # lock in S3, no DynamoDB table
  }
}

provider "aws" {
  region = local.region
  default_tags {
    tags = { Project = "cloudops", ManagedBy = "terraform" }
  }
}

data "aws_caller_identity" "current" {}

locals {
  region   = "us-east-1"
  registry = "${data.aws_caller_identity.current.account_id}.dkr.ecr.${local.region}.amazonaws.com"

  # One subnet of each tier per zone.
  zones = {
    a = { az = "us-east-1a", public = "10.0.1.0/24", app = "10.0.11.0/24", db = "10.0.21.0/24" }
    b = { az = "us-east-1b", public = "10.0.2.0/24", app = "10.0.12.0/24", db = "10.0.22.0/24" }
  }

  # The two containers of each server.
  services = {
    api = { port = 3001, health = "/api/v1/health" }
    web = { port = 3000, health = "/login" } # "/" redirects, so it is not a 200
  }
}
