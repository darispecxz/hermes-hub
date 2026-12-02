# Evolution API v2.3.8

La instancia local verificada usa Evolution API v2.3.8 y Baileys. HermesHub usa `GET /instance/connectionState/{instance}`, `POST /message/sendText/{instance}` y `POST /message/sendMedia/{instance}` con header `apikey`.

Configuración requerida fuera del repositorio: `EVOLUTION_ENABLED=true`, `EVOLUTION_BASE_URL`, `EVOLUTION_API_KEY`, `EVOLUTION_INSTANCE` y `OUTBOUND_MESSAGING_ENABLED=true`. La última variable permanece en `false` hasta una prueba explícitamente autorizada. No usar tokens de instancia ni claves de API en el frontend.

Para documentos, Evolution acepta `number`, `mediatype=document`, `mimetype=application/pdf`, `caption`, `media` (URL privada accesible para Evolution o base64) y `fileName`.
