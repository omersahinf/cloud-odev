resource "azurerm_static_web_app" "web" {
  name                = "${var.name}-web"
  resource_group_name = azurerm_resource_group.app.name
  location            = var.web_location
  sku_tier            = "Free"
  sku_size            = "Free"
}
