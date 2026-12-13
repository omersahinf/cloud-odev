# Run once by an administrator: remote state, CI identities and Entra ID apps.
# Keeping these here means the pipeline itself needs no directory permissions.
terraform {
  required_version = ">= 1.11"
  required_providers {
    azurerm = { source = "hashicorp/azurerm", version = "~> 5.16" }
    azuread = { source = "hashicorp/azuread", version = "~> 3.10" }
    google  = { source = "hashicorp/google", version = "~> 8.12" }
    random  = { source = "hashicorp/random", version = "~> 3.9" }
  }
  backend "azurerm" {}
}

provider "azurerm" {
  features {}
  subscription_id     = var.subscription_id
  storage_use_azuread = true
}

provider "azuread" {
  tenant_id = var.tenant_id
}

provider "google" {
  project = var.gcp_project_id
}

data "azurerm_client_config" "current" {}

# --- Remote state -----------------------------------------------------------
resource "azurerm_resource_group" "bootstrap" {
  name     = "${var.name}-bootstrap"
  location = var.location
}

resource "random_string" "suffix" {
  length  = 6
  upper   = false
  special = false
}

resource "azurerm_storage_account" "state" {
  name                            = "tfstate${random_string.suffix.result}"
  resource_group_name             = azurerm_resource_group.bootstrap.name
  location                        = azurerm_resource_group.bootstrap.location
  account_tier                    = "Standard"
  account_replication_type        = "LRS"
  shared_access_key_enabled       = false
  allow_nested_items_to_be_public = false
  blob_properties {
    versioning_enabled = true
  }
}

resource "azurerm_storage_container" "state" {
  name               = "tfstate"
  storage_account_id = azurerm_storage_account.state.id
}

resource "azurerm_role_assignment" "state" {
  for_each = {
    admin = data.azurerm_client_config.current.object_id
    ci    = azurerm_user_assigned_identity.ci.principal_id
  }
  scope                = azurerm_storage_account.state.id
  role_definition_name = "Storage Blob Data Contributor"
  principal_id         = each.value
}

# --- GitHub Actions -> Azure (OIDC, no stored credentials) --------------------
resource "azurerm_user_assigned_identity" "ci" {
  name                = "${var.name}-github"
  resource_group_name = azurerm_resource_group.bootstrap.name
  location            = azurerm_resource_group.bootstrap.location
}

resource "azurerm_federated_identity_credential" "github" {
  for_each = {
    pull-request = "repo:${var.github_subject_repo}:pull_request"
    main         = "repo:${var.github_subject_repo}:ref:refs/heads/main"
  }
  name                      = each.key
  user_assigned_identity_id = azurerm_user_assigned_identity.ci.id
  issuer                    = "https://token.actions.githubusercontent.com"
  audience                  = ["api://AzureADTokenExchange"]
  subject                   = each.value
}

resource "azurerm_role_assignment" "ci" {
  # The stacks create role assignments, so Contributor alone is not enough.
  for_each             = toset(["Contributor", "Role Based Access Control Administrator"])
  scope                = "/subscriptions/${var.subscription_id}"
  role_definition_name = each.value
  principal_id         = azurerm_user_assigned_identity.ci.principal_id
}

# --- GitHub Actions -> Google Cloud (OIDC) ------------------------------------
data "google_project" "this" {}

resource "google_iam_workload_identity_pool" "github" {
  workload_identity_pool_id = "github"
  display_name              = "GitHub Actions"
}

resource "google_iam_workload_identity_pool_provider" "github" {
  workload_identity_pool_id          = google_iam_workload_identity_pool.github.workload_identity_pool_id
  workload_identity_pool_provider_id = "github"
  attribute_mapping = {
    "google.subject"       = "assertion.sub"
    "attribute.repository" = "assertion.repository"
  }
  attribute_condition = "assertion.repository == '${var.github_repo}'"
  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}

resource "google_service_account" "ci" {
  account_id   = "github-terraform"
  display_name = "Terraform from GitHub Actions"
}

resource "google_service_account_iam_member" "ci" {
  service_account_id = google_service_account.ci.name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principalSet://iam.googleapis.com/${google_iam_workload_identity_pool.github.name}/attribute.repository/${var.github_repo}"
}

resource "google_project_iam_member" "ci" {
  for_each = toset([
    "roles/datastore.owner",
    "roles/iam.serviceAccountAdmin",
    "roles/iam.workloadIdentityPoolAdmin",
    "roles/resourcemanager.projectIamAdmin",
    "roles/serviceusage.serviceUsageAdmin",
  ])
  project = var.gcp_project_id
  role    = each.value
  member  = google_service_account.ci.member
}
