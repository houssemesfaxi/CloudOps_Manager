# The Learner Lab does not allow creating IAM roles: use the one it provides.
data "aws_iam_instance_profile" "lab" {
  name = "LabInstanceProfile"
}

data "aws_ssm_parameter" "ami" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}

resource "aws_launch_template" "app" {
  name                   = "cloudops-app"
  image_id               = data.aws_ssm_parameter.ami.insecure_value
  instance_type          = "t3.small"
  update_default_version = true

  # A Windows checkout can add CRLF, which breaks a Linux script.
  user_data = base64encode(replace(templatefile("${path.module}/user-data.sh.tftpl", {
    region   = local.region
    registry = local.registry
    backend  = "${local.registry}/cloudops-backend:${var.backend_tag}"
    frontend = "${local.registry}/cloudops-frontend:${var.frontend_tag}"
  }), "\r\n", "\n"))

  iam_instance_profile {
    arn = data.aws_iam_instance_profile.lab.arn
  }

  network_interfaces {
    associate_public_ip_address = true
    security_groups             = [aws_security_group.app.id]
    delete_on_termination       = true
  }

  metadata_options {
    http_endpoint = "enabled"
    http_tokens   = "required"
  }

  block_device_mappings {
    device_name = "/dev/xvda"
    ebs {
      volume_size           = 16
      volume_type           = "gp3"
      encrypted             = true
      delete_on_termination = true
    }
  }

  dynamic "tag_specifications" {
    for_each = ["instance", "volume", "network-interface"]
    content {
      resource_type = tag_specifications.value
      tags          = { Name = "cloudops-app", Project = "cloudops" }
    }
  }
}

resource "aws_autoscaling_group" "app" {
  name                = "cloudops-asg"
  min_size            = 2
  max_size            = 2
  vpc_zone_identifier = [for s in aws_subnet.app : s.id]
  target_group_arns   = [for t in aws_lb_target_group.service : t.arn]

  health_check_type         = var.health_check_type
  health_check_grace_period = 600 # time to install Docker, migrate and seed
  wait_for_capacity_timeout = "0" # deploy.ps1 waits for the health checks

  launch_template {
    id      = aws_launch_template.app.id
    version = aws_launch_template.app.latest_version
  }

  # A new image replaces the servers one by one: the site stays online.
  instance_refresh {
    strategy = "Rolling"
    preferences {
      min_healthy_percentage = 50
    }
  }

  # What the servers need when they start.
  depends_on = [
    aws_ssm_parameter.secret,
    aws_lb_listener_rule.api,
    aws_route_table_association.app,
    aws_vpc_security_group_egress_rule.app_out,
    aws_vpc_security_group_ingress_rule.db_from_app,
  ]
}
