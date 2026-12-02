# Auditoría de código heredado

Fecha: 2026-11-24

## Fuentes revisadas

- `D:\HermesHub\HermesHub`: repositorio Git ASP.NET Core .NET 8, rama `feat#17-Users-and-Authentication`, HEAD `b984211`.
- `D:\HermesHub\HermesHubEvents`: solución Azure Functions .NET 8 sin metadatos Git detectables en su directorio raíz.

## Inventario técnico confirmado

| Componente | Evidencia | Estado |
|---|---|---|
| API REST | `HermesHub/Controllers` | Implementada |
| Clean Architecture parcial | proyectos Domain, Application, Infrastructure y Web | Implementada |
| EF Core + SQL Server | `AppDbContext`, migraciones y paquetes EF SQL Server | Implementada |
| Meta Cloud API saliente | `ExternalServices/WhatsApp/WhatsAppService.cs` | Implementada |
| Webhook Meta | `WhatsAppWebhookController.cs` y Azure Function | Implementado dos veces |
| Azure Functions | `HermesHubEvents/HermesHub.Functions` | Implementada |
| JWT / usuarios / tenants | `AuthService`, `UserService`, `TenantService` | Implementada |
| Pruebas | `HermesHubEvents/HermesHub.Tests` | Parciales; webhook y firma |
| Chatbot de negocio | procesador de texto | No implementado; solo punto de extensión |
| Colas, outbox, scheduler, Redis | búsqueda de código | No detectados |
| Docker, CI/CD, OpenAPI versionado | búsqueda de código | No detectados |

## Comportamiento saliente existente

La API expone `api/Messages` para texto, templates e imágenes. `MessageService` crea contacto y conversación, llama a `IWhatsAppService` y persiste `Message`; `WhatsAppService` construye directamente payloads Graph API y registra `ApiRequest`. Soporta la consulta de templates del WABA.

## Observaciones principales

1. La interfaz `IWhatsAppService` está acoplada a Meta (nombres, tipos y semántica). Sus reglas de negocio son una referencia, no un contrato trasladable literalmente.
2. Existen dos receptores de webhook con modelos y persistencia distintos. El de Azure Functions es más completo y valida HMAC; el controlador ASP.NET no valida la firma.
3. No existe un flujo conversacional, cotización, tracking de remesas, derivación humana ni documentos salientes implementados en el legado revisado.
4. La separación Domain/Application/Infrastructure y la estrategia `IMessageProcessor` son reutilizables como diseño; el código C# debe reimplementarse en TypeScript.

## Estado de repositorios relacionados

| Ruta | Rol observado | Git |
|---|---|---|
| `D:\GitHub\cgrapi` | API Laravel 8; reportes, cotizaciones y remesas | `feat/recargas-chile-bolivia-integration`, limpio según `git status --short` |
| `D:\GitHub\GambartePOS` | POS Angular 19; descarga PDFs de factura/comprobante | misma rama; archivos no rastreados bajo `_icon_source/` |
| `D:\GitHub\HemesHub` | destino nuevo propuesto | vacío, no es repositorio Git |

No se modificó ningún repositorio heredado ni se inspeccionaron/expusieron valores de secretos.
