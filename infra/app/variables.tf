variable "backend_tag" {
  description = "Tag of the cloudops-backend image."
  type        = string
}

variable "frontend_tag" {
  description = "Tag of the cloudops-frontend image."
  type        = string
}

variable "allowed_cidrs" {
  description = "Addresses that can open the site. 0.0.0.0/0 = everyone."
  type        = list(string)
}

variable "health_check_type" {
  description = "ELB: a server whose app does not answer is replaced. EC2: keep it, to read its logs."
  type        = string
  default     = "ELB"
  validation {
    condition     = contains(["ELB", "EC2"], var.health_check_type)
    error_message = "Use ELB or EC2."
  }
}
