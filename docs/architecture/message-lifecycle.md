# Ciclo de mensajería confiable

```mermaid
flowchart LR
  Request[Solicitud idempotente] --> Notification[Notification]
  Notification --> Outbox
  Outbox --> Queue[BullMQ: reintentos exponenciales]
  Queue --> Worker
  Worker --> Provider[Proveedor seleccionado]
  Provider --> States[Estados e intentos]
  Webhook --> Inbox[Inbox deduplicada]
  Inbox --> States
```

La creación deduplica por `applicationCode:idempotencyKey`. La solicitud y evento outbox se crean juntos en una transacción PostgreSQL. El worker sondea el Outbox, publica trabajos BullMQ con cinco intentos y backoff exponencial, y registra un `Message` y `MessageAttempt` por intento. Los eventos entrantes se aceptan una sola vez por proveedor e identificador externo. Ninguna excepción de proveedor borra la notificación ni sus intentos.
