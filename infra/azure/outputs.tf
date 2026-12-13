output "resource_group" { value = azurerm_resource_group.app.name }
output "web_app_name" { value = azurerm_static_web_app.web.name }
output "web_url" { value = "https://${azurerm_static_web_app.web.default_host_name}" }
output "api_app_name" { value = azurerm_container_app.api.name }
output "api_url" { value = "https://${azurerm_container_app.api.ingress[0].fqdn}" }
output "registry" { value = azurerm_container_registry.app.login_server }
output "function_name" { value = azurerm_function_app_flex_consumption.thumbnail.name }
output "workload_principal_ids" {
  value = { for name, identity in azurerm_user_assigned_identity.workload : name => identity.principal_id }
}
