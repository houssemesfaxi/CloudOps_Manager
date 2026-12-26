# The passwords go into a URL and an env file: letters and digits only.
resource "random_password" "db" {
  length  = 32
  special = false
}

resource "random_password" "jwt" {
  length  = 64
  special = false
}

resource "random_password" "demo" {
  length  = 14
  special = false
}

resource "aws_db_subnet_group" "main" {
  name       = "cloudops-db"
  subnet_ids = [for s in aws_subnet.db : s.id]
}

resource "aws_db_instance" "main" {
  identifier     = "cloudops-db"
  engine         = "postgres"
  engine_version = "16"
  instance_class = "db.t3.micro"

  allocated_storage = 20
  storage_type      = "gp2"
  storage_encrypted = true

  db_name  = "cloudops"
  username = "cloudops"
  password = random_password.db.result

  availability_zone      = local.zones.a.az
  db_subnet_group_name   = aws_db_subnet_group.main.name
  vpc_security_group_ids = [aws_security_group.db.id]
  publicly_accessible    = false
  multi_az               = false # not available in the Learner Lab

  # Demo data, recreated at each deployment: nothing to keep.
  backup_retention_period  = 0
  delete_automated_backups = true
  skip_final_snapshot      = true
  deletion_protection      = false
  apply_immediately        = true
}

# Read by the servers when they start (user-data.sh.tftpl).
resource "aws_ssm_parameter" "secret" {
  for_each = {
    database-url  = "postgresql://${aws_db_instance.main.username}:${random_password.db.result}@${aws_db_instance.main.endpoint}/${aws_db_instance.main.db_name}?schema=public&sslmode=require"
    jwt-secret    = random_password.jwt.result
    demo-password = random_password.demo.result
  }
  name  = "/cloudops/${each.key}"
  type  = "SecureString"
  value = each.value
}
