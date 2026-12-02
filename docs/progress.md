# Progreso

## Fase 0 — Auditoría

Completada. Ver `docs/legacy/`.

## Fase 1 — Foundation

Completada: monorepo NestJS API/worker, TypeScript estricto, configuración validada, logging estructurado, Prisma con entidades fundacionales, PostgreSQL, Redis persistente/noeviction, Docker API/worker, CI y compilación verificada.

## Fase 2 — Provider abstraction

Completada: contrato independiente, capacidades, registry por aplicación/cuenta, Mock, estructura Evolution/Meta, normalización de webhooks y pruebas de contrato.

## Fase 3 — Reliable Messaging

Completada: solicitudes idempotentes, outbox transaccional PostgreSQL, inbox deduplicada, estados, trazabilidad de intentos, dispatcher BullMQ con cinco reintentos exponenciales, worker Evolution y pruebas de éxito, fallo y duplicación.

## Fase 4 — POS Document Delivery

Completada: contrato HTTP de entrega, validación de solicitud y teléfono, idempotencia, consulta de estado, cliente Angular del POS y documentación de los endpoints PDF reales de Gambarte API. El envío real queda deshabilitado hasta habilitar una cuenta/proveedor autorizados.

La mensajería saliente permanece deshabilitada por configuración.
