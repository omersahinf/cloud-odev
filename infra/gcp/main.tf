terraform {
  required_version = ">= 1.11"
  required_providers {
    google = { source = "hashicorp/google", version = "~> 8.12" }
  }
  backend "azurerm" {}
}

provider "google" {
  project = local.bootstrap.gcp_project_id
}

data "terraform_remote_state" "stack" {
  for_each = toset(["bootstrap", "azure"])
  backend  = "azurerm"
  config = {
    storage_account_name = var.state_storage_account
    container_name       = "tfstate"
    key                  = "${each.key}.tfstate"
    use_azuread_auth     = true
  }
}

locals {
  bootstrap = data.terraform_remote_state.stack["bootstrap"].outputs
  azure     = data.terraform_remote_state.stack["azure"].outputs
}

variable "state_storage_account" { type = string }

resource "google_project_service" "this" {
  for_each = toset([
    "firestore.googleapis.com", "iam.googleapis.com", "iamcredentials.googleapis.com",
    "sts.googleapis.com", "cloudresourcemanager.googleapis.com",
  ])
  service            = each.value
  disable_on_destroy = false
}

resource "google_firestore_database" "app" {
  name            = "(default)" # the free quota applies to one database per project
  location_id     = "eur3"
  type            = "FIRESTORE_NATIVE"
  deletion_policy = "DELETE"
  depends_on      = [google_project_service.this]
}

# --- Azure -> Google Cloud without keys ---------------------------------------
resource "google_iam_workload_identity_pool" "azure" {
  workload_identity_pool_id = "azure"
  display_name              = "Azure workloads"
  depends_on                = [google_project_service.this]
}

resource "google_iam_workload_identity_pool_provider" "entra" {
  workload_identity_pool_id          = google_iam_workload_identity_pool.azure.workload_identity_pool_id
  workload_identity_pool_provider_id = "entra"
  attribute_mapping                  = { "google.subject" = "assertion.sub" }
  oidc {
    issuer_uri        = "https://sts.windows.net/${local.bootstrap.tenant_id}/"
    allowed_audiences = [local.bootstrap.gcp_federation_audience]
  }
}

resource "google_service_account" "app" {
  account_id   = "gallery-app"
  display_name = "Cloud Gallery API and function on Azure"
}

resource "google_project_iam_member" "firestore" {
  project = local.bootstrap.gcp_project_id
  role    = "roles/datastore.user"
  member  = google_service_account.app.member
}

# Only these two Azure managed identities may act as the service account.
resource "google_service_account_iam_member" "azure" {
  for_each           = local.azure.workload_principal_ids
  service_account_id = google_service_account.app.name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principal://iam.googleapis.com/${google_iam_workload_identity_pool.azure.name}/subject/${each.value}"
}

output "firestore_database" { value = google_firestore_database.app.name }
