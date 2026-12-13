# The API: validates tokens with the scope access_as_user.
resource "random_uuid" "scope" {}

resource "azuread_application" "api" {
  display_name     = "Cloud Gallery API"
  sign_in_audience = "AzureADMyOrg"
  owners           = [data.azurerm_client_config.current.object_id]
  api {
    requested_access_token_version = 2
    oauth2_permission_scope {
      id                         = random_uuid.scope.result
      value                      = "access_as_user"
      type                       = "User"
      admin_consent_display_name = "Use Cloud Gallery"
      admin_consent_description  = "Use Cloud Gallery as the signed-in user"
      user_consent_display_name  = "Use Cloud Gallery"
      user_consent_description   = "Manage your photos in Cloud Gallery"
    }
  }
  lifecycle {
    ignore_changes = [identifier_uris]
  }
}

resource "azuread_application_identifier_uri" "api" {
  application_id = azuread_application.api.id
  identifier_uri = "api://${azuread_application.api.client_id}"
}

resource "azuread_service_principal" "api" {
  client_id = azuread_application.api.client_id
  owners    = [data.azurerm_client_config.current.object_id]
}

# The browser app: public client with PKCE, therefore no client secret.
resource "azuread_application" "web" {
  display_name     = "Cloud Gallery"
  sign_in_audience = "AzureADMyOrg"
  owners           = [data.azurerm_client_config.current.object_id]
  single_page_application {
    redirect_uris = [for origin in var.web_origins : "${origin}/"]
  }
  required_resource_access {
    resource_app_id = azuread_application.api.client_id
    resource_access {
      id   = random_uuid.scope.result
      type = "Scope"
    }
  }
}

resource "azuread_service_principal" "web" {
  client_id = azuread_application.web.client_id
  owners    = [data.azurerm_client_config.current.object_id]
}

resource "azuread_application_pre_authorized" "web" {
  application_id       = azuread_application.api.id
  authorized_client_id = azuread_application.web.client_id
  permission_ids       = [random_uuid.scope.result]
}

# Audience of the tokens that Azure workloads exchange for Google credentials.
resource "azuread_application" "gcp_federation" {
  display_name     = "Cloud Gallery - Google federation"
  sign_in_audience = "AzureADMyOrg"
  owners           = [data.azurerm_client_config.current.object_id]
  lifecycle {
    ignore_changes = [identifier_uris]
  }
}

resource "azuread_application_identifier_uri" "gcp_federation" {
  application_id = azuread_application.gcp_federation.id
  identifier_uri = "api://${azuread_application.gcp_federation.client_id}"
}

resource "azuread_service_principal" "gcp_federation" {
  client_id = azuread_application.gcp_federation.client_id
  owners    = [data.azurerm_client_config.current.object_id]
}
