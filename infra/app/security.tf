# Internet -> load balancer -> servers -> database. Each step only accepts the previous one.

resource "aws_security_group" "alb" {
  name        = "cloudops-alb"
  description = "Load balancer: HTTP from the allowed addresses"
  vpc_id      = aws_vpc.main.id
  tags        = { Name = "cloudops-alb" }
}

resource "aws_security_group" "app" {
  name        = "cloudops-app"
  description = "Servers: only from the load balancer, no SSH"
  vpc_id      = aws_vpc.main.id
  tags        = { Name = "cloudops-app" }
}

resource "aws_security_group" "db" {
  name        = "cloudops-db"
  description = "Database: only from the servers"
  vpc_id      = aws_vpc.main.id
  tags        = { Name = "cloudops-db" }
}

resource "aws_vpc_security_group_ingress_rule" "alb_http" {
  for_each          = toset(var.allowed_cidrs)
  security_group_id = aws_security_group.alb.id
  cidr_ipv4         = each.value
  ip_protocol       = "tcp"
  from_port         = 80
  to_port           = 80
}

resource "aws_vpc_security_group_egress_rule" "alb_to_app" {
  for_each                     = local.services
  security_group_id            = aws_security_group.alb.id
  referenced_security_group_id = aws_security_group.app.id
  ip_protocol                  = "tcp"
  from_port                    = each.value.port
  to_port                      = each.value.port
}

resource "aws_vpc_security_group_ingress_rule" "app_from_alb" {
  for_each                     = local.services
  security_group_id            = aws_security_group.app.id
  referenced_security_group_id = aws_security_group.alb.id
  ip_protocol                  = "tcp"
  from_port                    = each.value.port
  to_port                      = each.value.port
}

# Images (ECR), secrets (Parameter Store), Session Manager, packages, database.
resource "aws_vpc_security_group_egress_rule" "app_out" {
  security_group_id = aws_security_group.app.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "-1"
}

resource "aws_vpc_security_group_ingress_rule" "db_from_app" {
  security_group_id            = aws_security_group.db.id
  referenced_security_group_id = aws_security_group.app.id
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
}
