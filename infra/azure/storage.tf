resource "azurerm_storage_account" "photos" {
  name                            = "photos${random_string.suffix.result}"
  resource_group_name             = azurerm_resource_group.app.name
  location                        = azurerm_resource_group.app.location
  account_tier                    = "Standard"
  account_replication_type        = "LRS"
  shared_access_key_enabled       = false
  allow_nested_items_to_be_public = false
}

resource "azurerm_storage_container" "photos" {
  name               = "photos"
  storage_account_id = azurerm_storage_account.photos.id
}

resource "azurerm_storage_container" "thumbs" {
  name               = "thumbs"
  storage_account_id = azurerm_storage_account.photos.id
}

resource "azurerm_storage_container" "function_code" {
  name               = "function-code"
  storage_account_id = azurerm_storage_account.photos.id
}

resource "azurerm_storage_queue" "uploads" {
  name               = "photo-uploads"
  storage_account_id = azurerm_storage_account.photos.id
}

# Upload -> BlobCreated event -> queue -> function
resource "azurerm_eventgrid_system_topic" "photos" {
  name                = "${var.name}-uploads"
  resource_group_name = azurerm_resource_group.app.name
  location            = azurerm_resource_group.app.location
  source_resource_id  = azurerm_storage_account.photos.id
  topic_type          = "Microsoft.Storage.StorageAccounts"
  identity {
    type = "SystemAssigned"
  }
}

resource "azurerm_eventgrid_system_topic_event_subscription" "uploads" {
  name                 = "photo-uploaded"
  resource_group_name  = azurerm_resource_group.app.name
  system_topic         = azurerm_eventgrid_system_topic.photos.name
  included_event_types = ["Microsoft.Storage.BlobCreated"]
  subject_filter {
    subject_begins_with = "/blobServices/default/containers/${azurerm_storage_container.photos.name}/"
  }
  storage_queue_endpoint {
    storage_account_id = azurerm_storage_account.photos.id
    queue_name         = azurerm_storage_queue.uploads.name
  }
  delivery_identity {
    type = "SystemAssigned"
  }
  depends_on = [time_sleep.roles]
}

locals {
  storage_roles = {
    api_blobs       = [azurerm_user_assigned_identity.workload["api"].principal_id, "Storage Blob Data Contributor"]
    api_links       = [azurerm_user_assigned_identity.workload["api"].principal_id, "Storage Blob Delegator"]
    function_host   = [azurerm_user_assigned_identity.workload["function"].principal_id, "Storage Blob Data Owner"]
    function_queue  = [azurerm_user_assigned_identity.workload["function"].principal_id, "Storage Queue Data Contributor"]
    events_to_queue = [azurerm_eventgrid_system_topic.photos.identity[0].principal_id, "Storage Queue Data Message Sender"]
    ci_deploy_code  = [local.bootstrap.ci_principal_id, "Storage Blob Data Contributor"]
  }
}

resource "azurerm_role_assignment" "storage" {
  for_each             = local.storage_roles
  scope                = azurerm_storage_account.photos.id
  principal_id         = each.value[0]
  role_definition_name = each.value[1]
}

# New role assignments need a moment before they work.
resource "time_sleep" "roles" {
  create_duration = "90s"
  depends_on = [
    azurerm_role_assignment.storage, azurerm_role_assignment.vault_writers,
    azurerm_role_assignment.vault_reader, azurerm_role_assignment.registry_pull,
  ]
}
