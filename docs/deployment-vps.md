# Despliegue de HermesHub en VPS

El perfil `docker-compose.prod.yml` ejecuta API, worker, PostgreSQL, Redis y las migraciones de Prisma. Solo publica la API en `127.0.0.1` del VPS; PostgreSQL y Redis no publican puertos. Se necesita un proxy HTTPS para recibir solicitudes desde Gambarte API o POS.

## Preparación

En el VPS, instalar Docker Engine con el plugin Compose y clonar este repositorio. Desde su directorio:

```sh
cp .env.production.example .env.production
chmod 600 .env.production
```

Sustituir todos los valores de ejemplo. `POSTGRES_PASSWORD` debe coincidir con la contraseña de `DATABASE_URL` (codificada como URL si contiene caracteres especiales). `REDIS_PASSWORD` debe ser distinto. Configurar `POS_TO_HERMES_SERVICE_KEY` y `POS_TO_HERMES_JWT_SECRET` con los mismos valores usados por Gambarte API para llamar a HermesHub. Configurar `GAMBARTE_HERMES_SERVICE_KEY` y `GAMBARTE_HERMES_JWT_SECRET` con los valores que Gambarte API acepta para documentos y reportes privados.

`GAMBARTE_API_BASE_URL` debe ser la URL accesible desde el contenedor, con `/api`. `EVOLUTION_BASE_URL` debe ser la URL accesible desde el contenedor; `localhost` dentro del contenedor no es el host del VPS. La instancia y clave de Evolution pertenecen solo al servidor. Configurar `CORS_ALLOWED_ORIGINS` con el origen HTTPS real de POS.

Mantener `OUTBOUND_MESSAGING_ENABLED=false`, `SCHEDULER_ENABLED=false` y `EVOLUTION_ENABLED=false` hasta verificar las conexiones. Después de configurar y probar Evolution, activar `EVOLUTION_ENABLED=true` y `OUTBOUND_MESSAGING_ENABLED=true`. El programador permanece desactivado si los reportes se despachan externamente.

## Inicio

```sh
docker compose --env-file .env.production -f docker-compose.prod.yml config --quiet
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build
docker compose --env-file .env.production -f docker-compose.prod.yml ps
curl --fail http://127.0.0.1:3001/health/live
```

`migrate` debe terminar con código 0 antes de que se inicien API y worker. En actualizaciones, ejecutar `git pull` y repetir `up -d --build`; Compose ejecutará las migraciones antes de recrear los servicios dependientes. Los volúmenes `postgres-data` y `redis-data` conservan el estado entre recreaciones. No ejecutar `down -v` para actualizar.

Publicar la API con un proxy HTTPS que apunte a `127.0.0.1:3001` y limitar el acceso de los endpoints de despacho de reportes a clientes autorizados. El endpoint `/health/live` solo confirma que el proceso NestJS responde; no verifica Gambarte, Evolution, PostgreSQL ni Redis. Hacer una prueba controlada con un destinatario interno antes de activar tráfico real.

Si ya hay datos en otro PostgreSQL, este perfil crea una base nueva. Migrar o respaldar la base anterior antes de cambiar el destino de `DATABASE_URL`.

## Actualización del bot de remesas

El bot añade dos migraciones y permanece inactivo mientras `BOT_ENABLED=false`. En el VPS ya configurado, conservar `.env.production` y el archivo local `docker-compose.evolution.yml` que conecta `api` y `worker` con la red `hermes-evolution`. No usar `docker-compose.bot.yml` en ese VPS: ese archivo apunta a una red de desarrollo.

```sh
cd /opt/gambarte-bo/hermes-hub
git pull --ff-only origin main
docker compose --env-file .env.production -f docker-compose.prod.yml -f docker-compose.evolution.yml config --quiet
docker compose --env-file .env.production -f docker-compose.prod.yml -f docker-compose.evolution.yml up -d --build
docker compose --env-file .env.production -f docker-compose.prod.yml -f docker-compose.evolution.yml ps
curl --fail http://127.0.0.1:3001/health/live
```

Antes de activar el bot, verificar que Gambarte API ya ofrezca `POST /api/integrations/hermes/remesa/cotizacion` y `/equivalencia`, que la instancia de Evolution dedicada esté `open`, y que el proxy HTTPS dirija `/bot/whatsapp/<token>` a HermesHub. Configurar `BOT_*` según `.env.production.example`, con `BOT_INTERACTIVE_BUTTONS=false`. La URL de Evolution para el bot debe ser el nombre resoluble desde el contenedor `api` en la red compartida; el nombre comprobado para este VPS es `http://gmb-bo-evolution-api-1:8080`. Cambiar `BOT_ENABLED=true` y recrear solo la API con **ambos** archivos Compose:

```sh
docker compose --env-file .env.production -f docker-compose.prod.yml -f docker-compose.evolution.yml up -d --no-deps --force-recreate api
docker compose --env-file .env.production -f docker-compose.prod.yml -f docker-compose.evolution.yml logs --tail=60 api
```

La URL del webhook contiene un secreto. Evitar registrarla en el proxy y no compartirla en tickets o capturas.
