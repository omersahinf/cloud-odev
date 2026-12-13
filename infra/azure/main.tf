terraform {
  required_version = ">= 1.11"
  required_providers {
    azurerm = { source = "hashicorp/azurerm", version = "~> 5.16" }
    random  = { source = "hashicorp/random", version = "~> 3.9" }
    time    = { source = "hashicorp/time", version = "~> 0.13" }
  }
  backend "azurerm" {}
}

provider "azurerm" {
  features {}
  subscription_id     = var.subscription_id
  storage_use_azuread = true
}

data "azurerm_client_config" "current" {}

data "terraform_remote_state" "bootstrap" {
  backend = "azurerm"
  config = {
    storage_account_name = var.state_storage_account
    container_name       = "tfstate"
    key                  = "bootstrap.tfstate"
    use_azuread_auth     = true
  }
}

locals {
  bootstrap = data.terraform_remote_state.bootstrap.outputs
  gcp_pool  = "projects/${local.bootstrap.gcp_project_number}/locations/global/workloadIdentityPools/azure"
  # Settings that the API and the function share.
  workload_settings = {
    STORAGE_ACCOUNT       = azurerm_storage_account.photos.name
    PHOTOS_CONTAINER      = azurerm_storage_container.photos.name
    THUMBS_CONTAINER      = azurerm_storage_container.thumbs.name
    GCP_PROJECT_ID        = local.bootstrap.gcp_project_id
    GCP_PROVIDER_AUDIENCE = "//iam.googleapis.com/${local.gcp_pool}/providers/entra"
    GCP_SERVICE_ACCOUNT   = "gallery-app@${local.bootstrap.gcp_project_id}.iam.gserviceaccount.com"
    GCP_FEDERATION_SCOPE  = "${local.bootstrap.gcp_federation_audience}/.default"
  }
}

resource "random_string" "suffix" {
  length  = 6
  upper   = false
  special = false
}

resource "azurerm_resource_group" "app" {
  name     = var.name
  location = var.location
}

resource "azurerm_log_analytics_workspace" "app" {
  name                = "${var.name}-logs"
  resource_group_name = azurerm_resource_group.app.name
  location            = azurerm_resource_group.app.location
  sku                 = "PerGB2018"
  retention_in_days   = 30
  daily_quota_gb      = 0.5
}

resource "azurerm_application_insights" "app" {
  name                = "${var.name}-insights"
  resource_group_name = azurerm_resource_group.app.name
  location            = azurerm_resource_group.app.location
  workspace_id        = azurerm_log_analytics_workspace.app.id
  application_type    = "web"
}

resource "azurerm_user_assigned_identity" "workload" {
  for_each            = toset(["api", "function"])
  name                = "${var.name}-${each.key}"
  resource_group_name = azurerm_resource_group.app.name
  location            = azurerm_resource_group.app.location
}

resource "azurerm_consumption_budget_subscription" "alert" {
  name            = "${var.name}-budget"
  subscription_id = "/subscriptions/${var.subscription_id}"
  amount          = 5
  time_grain      = "Monthly"
  time_period {
    start_date = "2026-12-01T00:00:00Z"
  }
  dynamic "notification" {
    for_each = [50, 100]
    content {
      operator      = "GreaterThan"
      threshold     = notification.value
      contact_roles = ["Owner"]
    }
  }
}
