# Integración Gambarte API

PDFs verificados en código existente: cambio (`/api/cajero/factura-cambio-pdf/{id}`), remesa (`/api/cajero/comprobante-remesa-pdf/{id}`, `/factura-remesa-pdf/{id}`, `/comprobante-pago-remesa-pdf/{id}`) y giro (`/comprobante-giro-pdf/{id}`, `/comprobante-pago-giro-pdf/{id}`).

HermesHub no usa esas rutas de POS. Usa `GET /api/integrations/hermes/documents/{type}/{id}`, autenticada con JWT de servicio (`documents:read`) y `X-Hermes-Service-Key`; descarga el PDF en memoria, lo codifica Base64 y lo envía a Evolution. HermesHub no obtiene acceso de base de datos ni recibe credenciales de usuario del POS.

Tipos de giro nacional: `national-transfer-receipt` (`giro.id_giro`) y `national-transfer-payment-receipt` (`pago.id_pago`).
