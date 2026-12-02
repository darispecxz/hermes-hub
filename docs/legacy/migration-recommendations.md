# Recomendaciones y siguiente fase

## Arquitectura recomendada

Crear un monolito modular NestJS con procesos `api` y `worker`. El dominio define `OutboundMessage`, `ProviderCapabilities` y puertos de proveedor sin referencias a Evolution o Meta. Infrastructure implementa `EvolutionWhatsAppProvider`, `MetaWhatsAppProvider` (inactivo inicialmente) y `MockWhatsAppProvider`; un registry los resuelve por aplicación, cuenta y ambiente.

Persistir las solicitudes de negocio, mensajes, intentos, inbox, outbox y auditoría en PostgreSQL. Publicar desde outbox con BullMQ/Redis y aplicar idempotencia antes de cada envío. Los webhooks entran por adaptadores, se verifican y normalizan a inbox; el worker hace el procesamiento durable.

## Backlog priorizado para Fase 1

1. Inicializar Git y proyecto NestJS/TypeScript estricto en `D:\GitHub\HemesHub` tras autorización explícita para crear el repositorio.
2. Definir ADRs de monolito modular, provider port y outbox/inbox.
3. Configuración validada, Pino con redacción, health/readiness y correlación.
4. Docker Compose local con PostgreSQL y Redis aislados.
5. Prisma y migración inicial: applications, provider accounts, notifications, messages, attempts, inbox, outbox y audit log.
6. BullMQ con Redis AOF/noeviction y worker independiente.
7. Pruebas de infraestructura y CI.

## Bloqueos para fases posteriores

- Versión, endpoints y licencia de la instancia Evolution local aún no fueron verificados.
- No se identificó un repositorio de administración separado; el POS contiene reportes y descarga de PDFs, mientras cgrapi es Laravel.
- Los contratos autenticados para descargar documentos, cotizaciones y tracking deben definirse con Gambarte API antes de integrar datos financieros.
