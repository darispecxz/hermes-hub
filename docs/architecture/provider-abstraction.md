# Abstracción de proveedores

Los módulos de negocio consumen `WhatsAppProvider`, nunca Evolution o Meta. `ProviderRegistry` resuelve la ruta habilitada por aplicación y cuenta. Mock permite pruebas; Evolution conserva solo normalización hasta verificar la instancia instalada; Meta queda deliberadamente inactivo sin credenciales autorizadas.
