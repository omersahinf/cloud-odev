variable "subscription_id" { type = string }
variable "state_storage_account" { type = string }

variable "name" {
  type    = string
  default = "cloud-odev"
}

variable "location" {
  type    = string
  default = "swedencentral"
}

variable "web_location" {
  description = "Static Web Apps exists in few regions and West Europe accepts no new customers"
  type        = string
  default     = "eastus2"
}
