resource "azurerm_container_registry" "app" {
  name                = "gallery${random_string.suffix.result}"
  resource_group_name = azurerm_resource_group.app.name
  location            = azurerm_resource_group.app.location
  sku                 = "Basic"
  admin_enabled       = false
}

resource "azurerm_role_assignment" "registry_pull" {
  scope                = azurerm_container_registry.app.id
  role_definition_name = "AcrPull"
  principal_id         = azurerm_user_assigned_identity.workload["api"].principal_id
}

resource "azurerm_role_assignment" "registry_push" {
  scope                = azurerm_container_registry.app.id
  role_definition_name = "AcrPush"
  principal_id         = local.bootstrap.ci_principal_id
}

resource "azurerm_container_app_environment" "app" {
  name                       = "${var.name}-env"
  resource_group_name        = azurerm_resource_group.app.name
  location                   = azurerm_resource_group.app.location
  logs_destination           = "log-analytics"
  log_analytics_workspace_id = azurerm_log_analytics_workspace.app.id
  workload_profile {
    name                  = "Consumption"
    workload_profile_type = "Consumption"
  }
}

resource "azurerm_container_app" "api" {
  name                         = "${var.name}-api"
  resource_group_name          = azurerm_resource_group.app.name
  container_app_environment_id = azurerm_container_app_environment.app.id
  revision_mode                = "Single"
  workload_profile_name        = "Consumption"

  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.workload["api"].id]
  }
  registry {
    server   = azurerm_container_registry.app.login_server
    identity = azurerm_user_assigned_identity.workload["api"].id
  }
  secret {
    name                = "share-signing-key"
    key_vault_secret_id = azurerm_key_vault_secret.share_key.versionless_id
    identity            = azurerm_user_assigned_identity.workload["api"].id
  }
  ingress {
    external_enabled = true
    target_port      = 8080
    traffic_weight {
      latest_revision = true
      percentage      = 100
    }
  }
  template {
    min_replicas = 0
    max_replicas = 2
    container {
      name   = "api"
      image  = "mcr.microsoft.com/k8se/quickstart:latest" # replaced by the deploy workflow
      cpu    = 0.25
      memory = "0.5Gi"

      dynamic "env" {
        for_each = merge(local.workload_settings, {
          AZURE_CLIENT_ID     = azurerm_user_assigned_identity.workload["api"].client_id
          ENTRA_TENANT_ID     = local.bootstrap.tenant_id
          ENTRA_API_CLIENT_ID = local.bootstrap.api_client_id
          WEB_ORIGINS         = "https://${azurerm_static_web_app.web.default_host_name}"
        })
        content {
          name  = env.key
          value = env.value
        }
      }
      env {
        name        = "SHARE_SIGNING_KEY"
        secret_name = "share-signing-key"
      }
    }
  }
  lifecycle {
    ignore_changes = [template[0].container[0].image]
  }
  depends_on = [time_sleep.roles]
}
