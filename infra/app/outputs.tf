output "url" {
  description = "Address of the site."
  value       = "http://${aws_lb.main.dns_name}"
}

output "demo_password" {
  description = "Password of the 4 demo accounts: terraform output -raw demo_password"
  value       = random_password.demo.result
  sensitive   = true
}

output "target_groups" {
  description = "Used by deploy.ps1 to wait for the health checks."
  value       = { for k, t in aws_lb_target_group.service : k => t.arn }
}
