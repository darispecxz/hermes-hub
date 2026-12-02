# Hallazgos de seguridad heredados

| Prioridad | Hallazgo | Evidencia | Acción requerida |
|---|---|---|---|
| Crítica | Secretos en archivo de configuración local | `appsettings.json` contiene connection string y clave JWT | revocar/rotar los valores reales si fueron usados; excluir secretos; usar gestor de secretos |
| Alta | Webhook sin firma | `WhatsAppWebhookController.ReceiveMessage` | retirar ese endpoint; validar HMAC sobre body crudo antes de deserializar |
| Alta | Eventos confirmados aunque fallen | Azure Function devuelve 200 tras fallo | inbox + worker + reintentos y DLQ |
| Alta | Payload, firma y cuerpos de API auditados | logs y `ApiRequest` | redactar tokens, teléfono, payload y contenido financiero |
| Media | Aislamiento multi-tenant incompleto | tenant por defecto fijo en controlador | resolver application/account antes de procesar |
| Media | Sin autorización visible en mensajería | `MessagesController` no declara autorización | autenticar y autorizar por scope/aplicación |
| Media | Sin políticas explícitas de adjuntos | adjuntos Meta se persisten como metadatos | controles MIME/tamaño, URLs firmadas y retención |

No se copian secretos en esta documentación.
