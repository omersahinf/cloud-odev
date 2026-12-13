resource "azurerm_service_plan" "function" {
  name                = "${var.name}-plan"
  resource_group_name = azurerm_resource_group.app.name
  location            = azurerm_resource_group.app.location
  os_type             = "Linux"
  sku_name            = "FC1" # Flex Consumption: scales to zero
}

resource "azurerm_function_app_flex_consumption" "thumbnail" {
  name                = "${var.name}-thumb-${random_string.suffix.result}"
  resource_group_name = azurerm_resource_group.app.name
  location            = azurerm_resource_group.app.location
  service_plan_id     = azurerm_service_plan.function.id
  https_only          = true

  runtime_name           = "node"
  runtime_version        = "22"
  instance_memory_in_mb  = 2048
  maximum_instance_count = 40

  storage_container_type            = "blobContainer"
  storage_container_endpoint        = "${azurerm_storage_account.photos.primary_blob_endpoint}${azurerm_storage_container.function_code.name}"
  storage_authentication_type       = "UserAssignedIdentity"
  storage_user_assigned_identity_id = azurerm_user_assigned_identity.workload["function"].id

  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.workload["function"].id]
  }
  site_config {
    application_insights_connection_string = azurerm_application_insights.app.connection_string
  }
  app_settings = merge(local.workload_settings, {
    AZURE_CLIENT_ID = azurerm_user_assigned_identity.workload["function"].client_id
    UPLOAD_QUEUE    = azurerm_storage_queue.uploads.name

    # Identity-based connections: no storage keys. The empty value stops the provider
    # from adding a key-based connection string that would override the identity.
    AzureWebJobsStorage              = ""
    AzureWebJobsStorage__accountName = azurerm_storage_account.photos.name
    AzureWebJobsStorage__credential  = "managedidentity"
    AzureWebJobsStorage__clientId    = azurerm_user_assigned_identity.workload["function"].client_id
    PhotoStorage__queueServiceUri    = azurerm_storage_account.photos.primary_queue_endpoint
    PhotoStorage__credential         = "managedidentity"
    PhotoStorage__clientId           = azurerm_user_assigned_identity.workload["function"].client_id
  })
  depends_on = [time_sleep.roles]
}
