# Integración heredada con WhatsApp Cloud API

## Capacidades verificadas

- Envío de texto, template e imagen mediante Graph API.
- Consulta de templates del WABA.
- Verificación de suscripción webhook.
- Validación HMAC de `X-Hub-Signature-256` únicamente en Azure Functions.
- Recepción de mensajes, adjuntos y estados de entrega/lectura/fallo.

## Acoplamientos a eliminar

- `IWhatsAppService` expone operaciones y modelos de Meta en la capa de dominio.
- URL Graph, WABA, Phone ID y token son usados directamente por el servicio.
- La selección de cuenta usa una sola configuración global y no resuelve por aplicación/cuenta.
- Los templates se identifican por datos Meta, no por códigos internos.

## Reglas que deben conservarse como comportamiento

- Registrar ID externo del mensaje.
- Distinguir errores HTTP y excepciones de transporte.
- Verificar firma antes de procesar webhooks.
- Deduplicar eventos por identificador externo.
- Persistir los cambios de estado como historial, no solamente como estado actual.

## Riesgos detectados

- El controlador ASP.NET acepta POST sin verificar firma.
- La Azure Function devuelve HTTP 200 incluso ante errores internos; sin cola/reintentos esto puede perder eventos.
- La firma y payload se escriben en logs de depuración; se deben redactar datos sensibles.
