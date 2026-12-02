# Integración POS — entrega de documentos

El POS no transmite el PDF ni datos financieros a HermesHub. Tras registrar la operación, solicita una entrega con teléfono confirmado, tipo de documento, identificador interno y clave idempotente única.

`POST /api/v1/document-deliveries`

```json
{"applicationCode":"gambarte","accountCode":"documents-uat","recipient":"59170000001","documentType":"REMITTANCE_RECEIPT","documentId":"123","filename":"Comprobante_Remesa_123.pdf","idempotencyKey":"remittance:123:receipt","templateVariables":{"codigo_remesa":"123","pais_destino":"Chile","fecha":"26/11/2026"}}
```

HermesHub obtiene el PDF desde Gambarte mediante una ruta privada autenticada; nunca se envía una URL, PDF o base64 desde el navegador. El POS consulta `GET /api/v1/document-deliveries/{id}` para estado; un reenvío autorizado usa otra clave idempotente y deja trazabilidad separada.

Para giros nacionales: `NATIONAL_TRANSFER_RECEIPT` usa `giro.id_giro`; `NATIONAL_TRANSFER_PAYMENT_RECEIPT` usa `pago.id_pago`.
