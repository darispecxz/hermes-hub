# Revisión de persistencia heredada

Se verificaron dos modelos SQL Server independientes.

La API contiene `Users`, `Tenants`, `Contacts`, `Conversations`, `Messages`, `MessageTemplates` y `ApiRequests`. El receptor de eventos agrega `Agents`, `MessageAttachments`, `StatusEvents` y `WebhookEvents`. Ambos usan EF Core 8 y no comparten una migración ni contexto confirmados.

Aspectos trasladables: índices por ID externo del mensaje, estados y adjuntos. Aspectos ausentes para el nuevo producto: application, provider account, configuración por ambiente, solicitud idempotente, inbox con clave única, outbox, intentos de entrega, programación, destinatarios autorizados y retención.

El nuevo esquema PostgreSQL debe diseñarse desde requisitos del producto y no migrar datos personales automáticamente.
