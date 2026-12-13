resource "azurerm_key_vault" "app" {
  name                       = "gallery-${random_string.suffix.result}"
  resource_group_name        = azurerm_resource_group.app.name
  location                   = azurerm_resource_group.app.location
  tenant_id                  = data.azurerm_client_config.current.tenant_id
  sku_name                   = "standard"
  rbac_authorization_enabled = true
  soft_delete_retention_days = 7
}

resource "azurerm_role_assignment" "vault_writers" {
  for_each = {
    admin = local.bootstrap.admin_object_id
    ci    = local.bootstrap.ci_principal_id
  }
  scope                = azurerm_key_vault.app.id
  role_definition_name = "Key Vault Secrets Officer"
  principal_id         = each.value
}

resource "azurerm_role_assignment" "vault_reader" {
  scope                = azurerm_key_vault.app.id
  role_definition_name = "Key Vault Secrets User"
  principal_id         = azurerm_user_assigned_identity.workload["api"].principal_id
}

# Ephemeral + write-only: the value goes to the vault and never into the state.
ephemeral "random_password" "share_key" {
  length  = 64
  special = false
}

resource "azurerm_key_vault_secret" "share_key" {
  name             = "share-signing-key"
  key_vault_id     = azurerm_key_vault.app.id
  value_wo         = ephemeral.random_password.share_key.result
  value_wo_version = 1 # raise to rotate the key
  depends_on       = [time_sleep.roles]
}
