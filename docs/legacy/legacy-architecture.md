# Arquitectura heredada

```mermaid
flowchart LR
  Client --> Api[ASP.NET Core API]
  Api --> App[Application services]
  App --> Meta[Meta Graph API]
  Api --> Sql[(SQL Server)]
  Meta --> Webhook1[ASP.NET webhook controller]
  Meta --> Webhook2[Azure Function]
  Webhook2 --> Infra[EF Core infrastructure]
  Infra --> Sql
```

La API `HermesHub` usa cuatro proyectos: Domain (entidades y repositorios), Application (DTOs y servicios), Infrastructure (EF Core, JWT, Meta HTTP) y Web (controladores). El proyecto separado `HermesHubEvents` también organiza Domain, Application e Infrastructure, pero ejecuta en Azure Functions y persiste `WebhookEvents`, contactos, conversaciones, mensajes, adjuntos y eventos de estado.

La duplicación entre ambos proyectos impide considerarlos una única fuente de verdad para recepción de eventos. Para el nuevo producto se recomienda un único módulo de webhooks, con adaptadores de proveedor y una inbox transaccional.
