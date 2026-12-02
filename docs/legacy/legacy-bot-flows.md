# Flujos conversacionales heredados

## Resultado de la revisión

No se identificó un chatbot funcional de negocio en el código revisado. No hay menús, sesiones, máquina de estados, cotizaciones, consultas de remesas ni escalamiento humano.

## Flujo técnico de entrada existente

1. Meta llama `GET /api/webhook` para verificar la suscripción.
2. La Azure Function valida `hub.mode` y `hub.verify_token`.
3. Para `POST`, valida `X-Hub-Signature-256` con HMAC-SHA256 y el secreto de aplicación.
4. Persiste el payload crudo como `WebhookEvent`.
5. Para el campo `messages`, deduplica por `WaMessageId`, crea o recupera contacto y conversación, guarda mensaje y adjuntos.
6. Para `statuses`, crea un evento de estado y actualiza el mensaje; si aún no existe crea un registro saliente mínimo.
7. `TextMessageProcessor` solo registra el texto. Sus comentarios declaran la intención de llamar un sistema externo o responder, pero no lo hacen.

## Implicación de migración

Tomar la normalización, deduplicación y trazabilidad como requisitos. Diseñar desde cero los flujos de negocio y autorizar explícitamente sus contratos con Gambarte API; no afirmar que se “migra” un bot que no está presente.
