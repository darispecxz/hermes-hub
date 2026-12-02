# HermesHub

Plataforma independiente de comunicaciones empresariales. La Fase 1 prepara API NestJS, worker, configuración validada, logs estructurados y dependencias de PostgreSQL/Redis. La mensajería saliente está deshabilitada por defecto.

## Despliegue en VPS

El perfil de producción y los pasos de instalación están en [docs/deployment-vps.md](docs/deployment-vps.md). Usa `docker-compose.prod.yml` con migraciones, secretos definidos por el entorno y la API enlazada a la interfaz local del VPS.

## Inicio local

1. Copiar `.env.example` a `.env` y sustituir los valores de desarrollo.
2. Ejecutar `docker compose -f docker-compose.dev.yml up -d`. Se iniciarán `api`, `worker`, PostgreSQL y Redis; los puertos de host son `3000` (API), `5433` (PostgreSQL) y `6380` (Redis), para no colisionar con Evolution.

Gambarte API no es un contenedor de HermesHub: se configura como servicio remoto mediante `GAMBARTE_API_BASE_URL` en el ambiente donde se habilite el envío documental.
3. Ejecutar `npm run start:dev`.

El endpoint `GET /health/live` no confirma aún dependencias; el readiness llegará junto con Prisma y BullMQ en esta fase.
