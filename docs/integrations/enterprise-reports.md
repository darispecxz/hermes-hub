# Reportes empresariales internos

HermesHub consulta los reportes desde la API privada de Gambarte mediante el scope `reports:read`; no accede a la base financiera.

## Despacho manual

`POST /api/v1/enterprise-reports/{code}/dispatch`

Los códigos disponibles son `CASH_CLOSURES`, `DAILY_PROFIT`, `CASHIER_RANKING` y `REDISTRIBUTION`.

```json
{
  "applicationCode": "gambarte-pos",
  "accountCode": "gambarte-documentos",
  "recipient": "5917XXXXXXX",
  "date": "2026-11-27",
  "holgura": 1,
  "idempotencyKey": "cash-closures-2026-11-27"
}
```

`date` se usa en los tres reportes diarios. Para `REDISTRIBUTION` se usan `ini` y `fin`. Cada solicitud crea un mensaje resumen y, cuando existen diferencias de caja, un mensaje adicional por cajero con diferencias agrupadas por moneda.

Las plantillas están en `config/enterprise-report-templates.json`; puede indicarse otro archivo con `ENTERPRISE_REPORT_TEMPLATES_PATH`.

## Endpoints privados de Gambarte

- `GET /api/integrations/hermes/reports/cash-closures?fecha=AAAA-MM-DD&holgura=1`
- `GET /api/integrations/hermes/reports/daily-profit?fecha=AAAA-MM-DD`
- `GET /api/integrations/hermes/reports/cashier-ranking?fecha=AAAA-MM-DD`
- `GET /api/integrations/hermes/reports/redistribution?ini=AAAA-MM-DD&fin=AAAA-MM-DD`

Todos requieren `X-Hermes-Service-Key`, JWT firmado y el scope `reports:read`.
