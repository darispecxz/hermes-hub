# Plantillas de mensajes de documentos

El catálogo editable está en `config/document-message-templates.json`. HermesHub no guarda el texto en código: al crear una entrega toma la plantilla correspondiente a `documentType`, reemplaza sus variables y persiste el resultado como caption del PDF.

Las variables se envían en `templateVariables` dentro del `POST /api/v1/document-deliveries`. Si una plantilla requiere una variable que falta, la API devuelve `400` y no crea ni envía la entrega.

Ejemplo de comprobante de envío de remesa:

```json
{
  "applicationCode": "gambarte",
  "accountCode": "documents-local",
  "recipient": "59174148174",
  "documentType": "REMITTANCE_RECEIPT",
  "documentId": "19525",
  "filename": "Comprobante_Remesa_19525.pdf",
  "idempotencyKey": "remittance:19525:receipt:v2",
  "templateVariables": {
    "codigo_remesa": "REM-19525",
    "pais_destino": "Chile",
    "fecha": "26/11/2026"
  }
}
```

Giros nacionales usan `NATIONAL_TRANSFER_RECEIPT` con `documentId = giro.id_giro`, y `NATIONAL_TRANSFER_PAYMENT_RECEIPT` con `documentId = pago.id_pago`. Ambos obtienen su PDF exclusivamente mediante las rutas privadas autenticadas de Gambarte.
