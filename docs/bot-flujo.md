# Flujo del bot de remesas

Proceso tal como está implementado, no como se diseñó. Si cambias el flujo,
cambia también este diagrama. Para editarlo en draw.io: *Arrange → Insert →
Advanced → Mermaid*.

```mermaid
flowchart TD
    IN(["Mensaje entrante"]) --> NEW{"¿Conversación nueva,<br/>saludo, o sesión<br/>expirada (30 min)?"}
    NEW -- No --> STEP["Continuar en el paso actual"]
    NEW -- "Sí" --> W["BIENVENIDA<br/><i>imagen + menú</i>"]

    W --> M{"MENÚ PRINCIPAL"}
    M -- "1" --> Q0
    M -- "2" --> AG1
    M -- "3" --> AC1

    subgraph COT ["1 · Cotizar envío"]
        direction TB
        Q0["¿CÓMO INDICAR EL MONTO?<br/><i>1 Bs lo que pagas · 2 CLP y 3 USD lo que recibe</i>"]
        Q0 -- "no entendió" --> Q0
        Q0 -- "escribió un monto directo" --> QNUM
        Q0 -- "1 / 2 / 3" --> QASK["PEDIR EL MONTO EN ESA MONEDA<br/><i>sólo el número</i>"]
        QASK --> QNUM{"¿Moneda distinta<br/>de bolivianos?"}
        QNUM -- "CLP / USD" --> QCONV["cgrapi: /remesa/equivalencia<br/><i>convierte a BOB · no persiste</i>"]
        QCONV --> QAVISO["AVISAR EQUIVALENCIA<br/><i>100.000 CLP = 1.307,54 BOB</i>"] --> QVAL
        QNUM -- "BOB" --> QVAL
        QVAL{"¿Entre 50 y<br/>5.000 BOB?"}
        QVAL -- No --> QERR["RECHAZAR CITANDO AMBAS CIFRAS<br/><i>sigue en el paso del monto</i>"] --> QASK
        QVAL -- "Sí" --> QAPI["cgrapi: /remesa/cotizacion<br/><i>calcula Y PERSISTE</i>"]
        QAPI -- "error / 422" --> QFAIL["DISCULPARSE Y OFRECER AGENTE"] --> QASK
        QAPI -- "200" --> QCOT["COTIZACIÓN CREADA<br/><i>código + validez que informa cgrapi</i>"]
        QCOT --> QSHOW["MOSTRAR COMPROBANTE<br/><i>total, comisión incluida, hasta cuándo vale</i>"]
        QSHOW --> QDEC{"¿Continuar<br/>con el envío?"}
        QDEC -- "2 · Nueva" --> Q0
        QDEC -- "3 · Cancelar" --> FIN
        QDEC -- "1 · Continuar" --> R1["NOMBRES DEL REMITENTE"]
        R1 --> R2["APELLIDOS DEL REMITENTE"]
        R2 --> D1["NOMBRE DEL DESTINATARIO"]
        D1 --> RES["MOSTRAR RESUMEN<br/><i>repite código y validez</i>"]
        RES --> RDEC{"¿Confirmar?"}
        RDEC -- "Corregir" --> R1
        RDEC -- "Confirmar" --> LEAD["REGISTRAR SOLICITUD (lead)<br/><i>NO es la cotización: ya existía</i>"]
        LEAD --> HAND["DERIVAR A AGENTE<br/><i>un agente coordinará el pago</i>"]
    end

    subgraph AGE ["2 · Hablar con un agente"]
        direction TB
        AG1["ENVIAR NÚMERO COMO TEXTO"]
        AG1 --> AG2["ENVIAR TARJETA DE CONTACTO<br/><i>vCard: abre el chat de un toque</i>"]
    end

    subgraph AGC ["3 · Nuestras agencias"]
        direction TB
        AC1["PREGUNTAR CIUDAD<br/><i>8 ciudades, no 9 agencias</i>"]
        AC1 --> ACR{"¿Ciudad<br/>reconocida?"}
        ACR -- "No" --> ACERR["PEDIR DE NUEVO"] --> AC1
        ACR -- "Sí" --> ACD["ENVIAR DETALLE<br/><i>dirección, horario, enlace Maps</i>"]
        ACD --> ACP["ENVIAR PIN POR AGENCIA<br/><i>La Paz manda 2</i>"]
        ACP --> AC1
    end

    HAND --> FIN(["Fin · escribe Hola para volver"])
    AG2 --> FIN
```

## Las tres monedas no significan lo mismo

Es la trampa del paso de moneda, y está comprobada contra cgrapi:

| Opción | Qué expresa el número |
|---|---|
| 1 · Bolivianos | Lo que **paga** el remitente aquí (comisión incluida) |
| 2 · Pesos chilenos | Lo que **recibe** el beneficiario en Chile |
| 3 · Dólares | Lo que **recibe** el beneficiario, medido en USD |

Pedir 200 USD devuelve un `equivalente_usd` de 200 exactos, y ese equivalente se
calcula sobre el monto entregado, no sobre el total pagado. Por eso las tres
opciones llevan aclaración en el mensaje: dejar una sola explicada obliga a
deducir las otras dos.

## El atajo del monto directo

Quien ya sabe lo que quiere escribe el monto sin elegir opción. Si el primer
mensaje del paso de moneda es un importe, se toma tal cual y se salta la
pregunta. Los valores `1`, `2` y `3` no colisionan: están muy por debajo del
mínimo, así que nadie los escribe como monto.

Si además nombran la moneda al escribir ("500 dólares"), esa mención manda sobre
la opción elegida: es más específica y más reciente.

## Reglas transversales

Valen en **cualquier** paso, y por eso no ensucian cada caja del diagrama:

| Entrada | Efecto |
|---|---|
| Saludo (`hola`, `Hola!`, `buenos días`, `menú`…) | Vuelve al menú principal |
| `cancelar`, `salir`, `anular` | Cancela y vuelve al inicio |
| Sin actividad por 30 min | La siguiente entrada reinicia, avisando por qué |
| Audio, foto, sticker | Explica que sólo entiende texto; **no** pierde el paso |

## Lo que el bot NO hace

El flujo termina derivando a una persona. No cobra, no emite QR, no consulta el
estado de un envío: cgrapi no expone endpoints para eso. Cualquier diagrama que
dibuje esas cajas está describiendo un sistema que todavía no existe.
