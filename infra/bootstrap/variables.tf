variable "subscription_id" { type = string }
variable "tenant_id" { type = string }
variable "gcp_project_id" { type = string }

variable "name" {
  type    = string
  default = "cloud-odev"
}

variable "location" {
  type    = string
  default = "swedencentral"
}

variable "github_repo" {
  description = "owner/name"
  type        = string
}

variable "github_subject_repo" {
  description = "Repository part of the GitHub OIDC subject claim"
  type        = string
}

variable "web_origins" {
  description = "Web addresses that may finish a sign-in"
  type        = list(string)
  default     = ["http://localhost:5173"]
}
