# Bot conversacional de remesas (WhatsApp)

Migración del bot .NET `Gambarte.Whatsapp` a HermesHub, consumiendo cgrapi para
el cálculo de cotizaciones.

## Alcance actual

Cubre el flujo **hasta la confirmación de datos**:

```
Start ──"hola"──> MainMenu            [logo + 3 opciones numeradas]
  ├─1─> QuoteAwaitingAmount           (valida mínimo y máximo en BOB)
  │       └─> QuoteShowingResult      [comprobante + 3 opciones]
  │             └─> SenderAwaitingFirstNames
  │                 SenderAwaitingLastNames
  │                 BeneficiaryAwaitingName
  │                 ConfirmSummary              [2 opciones]
  │                   └─> RemittanceLead + derivación a agente
  ├─2─> número del agente (BOT_AGENT_PHONE) -> AgentHandoff
  └─3─> agencias en Bolivia -> vuelve al menú
```

La opción "Ver mis envíos" del bot .NET se retiró: cgrapi no expone estado de
orden, así que sólo podía derivar a un agente, duplicando la opción 2.

**Datos que se piden:** nombres y apellidos del remitente, y nombre del
beneficiario. Nada más. En esta fase **no** se pide banco ni billetera de
destino, ni número de cuenta o RUT: esos los recoge el agente al tomar el lead.
Los pasos 31 (banco) y 32 (cuenta) existieron y se retiraron; los valores del
enum `ConversationStep` dejan esos huecos a propósito, para que una conversación
persistida en ellos no se reinterprete como otro paso.

**No incluye** creación de orden, medio de pago, QR de pago ni consulta de
estado de envío. Esos cuatro pasos existían en el bot .NET pero apuntaban a
mocks: cgrapi sólo expone `POST /integrations/hermes/remesa/cotizacion`. Al
confirmar, la operación se guarda en `RemittanceLead` para que un agente la
retome.

## Aislamiento respecto al código de producción

El bot **no reutiliza** `EvolutionWhatsAppProvider` ni `OutboundContent`: esos
están en el camino de salida de producción (entrega de documentos y reportes) y
no admiten botones ni listas. El bot tiene su propio cliente HTTP
(`EvolutionBotClient`) y su propio parser de entrantes. Son ~80 líneas
duplicadas a cambio de no modificar código que ya funciona.

Cambios sobre archivos existentes, todos aditivos:

| Archivo | Cambio |
|---|---|
| `apps/api/src/app.module.ts` | `BotModule` añadido a `imports` (el esquema Joi no se tocó) |
| `prisma/schema.prisma` | 3 modelos nuevos al final; ningún modelo anterior modificado |
| `.env.example` | Variables `BOT_*`, todas opcionales |

## El problema de los botones en Baileys

En el conector Baileys los botones y las listas son frágiles: se rompieron en
Evolution v2.3.7, v2.4.0 arregló el renderizado inyectando un nodo vía
`additionalNodes`, con Baileys 7.x las listas renderizan sólo en WhatsApp Web, y
la documentación de Evolution advierte que podrían discontinuarse. El peor caso
es silencioso: Evolution responde **201 y WhatsApp descarta el mensaje**.

Por eso cada paso interactivo **también acepta la respuesta escrita**:

- El cuerpo del mensaje siempre lleva las opciones numeradas (`1.`, `2.`, `3.`).
- `resolveTypedChoice` traduce el número al id de botón de ese paso.
- El mapeo es **por paso, no global**. El bot .NET evaluaba `"1"/"2"/"3"` antes
  del despacho, así que un `1` en cualquier punto saltaba al menú principal y
  secuestraba la respuesta. Aquí un `1` mientras se pide el monto se lee como
  monto.
- Si `sendButtons`/`sendList` falla, el cliente cae a texto plano.

### Lo verificado contra Evolution 2.3.8 (29-12-2026)

Probado contra la instancia real `gambarte-bot`, no con dobles:

| Qué | Resultado |
|---|---|
| `sendButtons` con dialecto `native` (`{type,displayText,id}`) | ⚠️ HTTP 201, Evolution lo guarda como `viewOnceMessage`, **pero WhatsApp nunca lo entrega** |
| `sendButtons` con dialecto `legacy` (`{buttonId,buttonText}`) | ❌ 400 `buttons[0] requires property "type"` |
| `sendList` | ❌ 400 `TypeError: this.isZero is not a function` |
| `sendText` | ✅ HTTP 201, entregado |
| `sendMedia` (imagen + pie de foto) | ✅ HTTP 201, **entregado** |
| `title` vacío en `sendButtons` | ⚠️ 201, pero el mensaje entregado empieza por `**` |
| `title` ausente en `sendButtons` | ⚠️ 201, pero el mensaje entregado empieza por `*undefined*` |

### Los botones no se entregan: `BOT_INTERACTIVE_BUTTONS=false`

Esto es lo más importante de toda esta página. Comprobado en un teléfono real
el 29-12-2026: se enviaron dos mensajes seguidos al mismo número, uno con
`sendText` y otro con `sendButtons`. **Sólo llegó el de texto.** Ambos habían
devuelto HTTP 201 y ambos figuran guardados en Evolution.

Es decir: WhatsApp descarta los mensajes interactivos **en silencio**, después
de que Evolution los acepte. No hay error, ni código de estado distinto, ni
traza en los logs — el bot simplemente enmudece y la conversación avanza de
estado sin que el cliente haya visto nada. Ninguna prueba automatizada ni
inspección de la API puede detectarlo; hace falta mirar el teléfono.

Por eso `BOT_INTERACTIVE_BUTTONS` viene en `false` y el flujo se sostiene
entero con texto: cada paso lleva sus opciones numeradas en el cuerpo y acepta
la respuesta escrita. No lo enciendas sin comprobar, en un teléfono, que
efectivamente llegan.

## Horas y validez de la cotización

**El comprobante imprime la hora de Bolivia, no UTC.** El contenedor corre sin
`TZ` y `toISOString()` devuelve siempre UTC, así que el comprobante marcaba
`06:32` cuando en Bolivia eran las `02:32`: cuatro horas adelantado, en un papel
que el cliente guarda. Peor de madrugada, donde además fechaba la operación el
día siguiente.

Se corrige con un desplazamiento fijo de **-4 h**, no con `Intl` ni con la zona
del contenedor. Bolivia no tiene horario de verano desde que lo abolió, así que
el desplazamiento fijo es exacto; `Intl` depende del ICU con el que se compiló
Node y en un build `small-icu` fallaría sin avisar.

**La validez sale de la respuesta de cgrapi, no de una constante.** El endpoint
devuelve `cotizacion: { codigo, valido_hasta, horas }` y el mensaje usa esos
dos campos:

```
⏳ Válida por *4 horas*, hasta las 06:37.
```

Se dan las dos formas a propósito: la duración se entiende de un vistazo, y la
hora de vencimiento sigue siendo correcta cuando la persona relee el mensaje más
tarde, momento en que "válida por 4 horas" ya sería mentira. Si alguien cambia
el parámetro `cotizacion_remesa_validez_horas` en la base, el bot lo sigue sin
tocar código.

`valido_hasta` **ya viene en hora de Bolivia**: se comprobó pidiendo una
cotización a las 02:35 y obteniendo `06:35:22`. Por eso se reformatea partiendo
la cadena y no con `new Date()`, que al no llevar zona la leería como UTC y
correría la hora otra vez.

## Agente: tarjeta de contacto, no un número escrito

La opción 2 manda el texto con el número **y** una tarjeta de contacto (vCard).
Un número escrito hay que copiarlo o tipearlo a mano; la tarjeta abre el chat de
un toque. Va al final del mensaje, como el pin de las agencias: es lo que la
persona va a tocar.

El texto sigue llevando el número en claro, porque la tarjeta no sirve si
quieren guardarlo, dictarlo o llamar desde otro teléfono.

**El `wuid` es lo que la hace pulsable.** Evolution lo escribe como `waid=` en el
vCard y WhatsApp lo usa para enlazar la cuenta; sin él queda un contacto
corriente que sólo se puede guardar o llamar. Se deriva del número de la
configuración quitando todo lo que no sea dígito, así que `+591 68355517` da
`59168355517`.

Se configura con `BOT_AGENT_PHONE` y `BOT_AGENT_CONTACT_NAME`; la organización
sale de `BOT_COMPANY_NAME`. Verificado en un teléfono: llega y abre el chat.

### Un falso positivo que casi me hace cambiar el diseño

Al probarlo a mano con `curl` desde Git Bash, el vCard volvía con los acentos y
el guion largo convertidos en `U+FFFD`. **Era el shell, no Evolution**: enviando
el mismo payload desde un archivo UTF-8 llegan intactos, y el bot usa axios, que
ya envía UTF-8. Si vuelve a aparecer un `�` en una prueba manual, sospecha
primero del terminal.

## Agencias: ciudad primero, después el pin

Las 9 agencias están en 8 ciudades (sólo La Paz tiene dos, Central y Colón, a
una cuadra una de otra). La opción 3 del menú **no** vuelca las nueve: pregunta
la ciudad y manda sólo la que interesa.

Mandar los nueve pines serían nueve mensajes seguidos, que en un chat es ruido.
Con el paso intermedio (`AgenciesAwaitingCity`, el 50) son **dos**: el detalle y
el pin.

El pin va al **final** y la indicación de "escribe otra ciudad" viaja dentro del
detalle, no en un mensaje aparte detrás: el mapa debe quedar como lo último del
chat, porque es lo que la persona va a tocar.

`sendLocation` **sí se entrega** en Evolution 2.3.8 — verificado enviando un pin
real a un teléfono, que es la única prueba que vale aquí (`sendButtons` devuelve
201 y no llega nunca). El pin lleva `name` y `address`, así que se ve rotulado
solo; el texto que lo acompaña aporta lo único que el pin no muestra: el horario
de atención.

### Sin enlace de Google Maps en el texto

Se probó incluirlo y en el teléfono se veía mal: WhatsApp le genera una tarjeta
de vista previa **genérica** ("Google Maps · Busca negocios locales…") que no
muestra la agencia, empuja el contenido real hacia abajo y deja la URL cruda
partida en varias líneas. Y el pin que llega justo debajo ya cumple esa función
mejor.

`mapUrl()` sigue existiendo, pero sólo como **respaldo**: si `sendLocation`
rechazara el payload, se manda el enlace en texto para que la persona no se
quede sin la dirección. O sea, el enlace aparece exactamente cuando el pin
falló, y en ningún otro caso.

### Se acepta el número o el nombre

`resolveCity()` entiende `4`, `Cochabamba`, `cochabamba`, `cocha` y `cbba`.
Quien ya sabe su ciudad no debería tener que leer una lista para encontrar su
número. Hay alias para las abreviaturas de uso corriente y para el departamento
cuando se confunde con la ciudad (`chuquisaca` → Sucre, `potosi` → Uyuni).

El reconocimiento por prefijo exige **4 letras y una sola coincidencia**: con
menos, "s" valdría a la vez por Santa Cruz y por Sucre.

### Por qué ciudad y no departamento

Por departamento serían 6 opciones en vez de 8, pero La Paz cargaría con tres
agencias (Central, Colón y 6 de Marzo de El Alto) obligando a un segundo nivel
de menú, y nadie en El Alto piensa "departamento de La Paz" cuando busca una
oficina. Dos opciones de más cuestan menos que un nivel de menú de más.

### Lo que se descartó

- **Encuestas (`sendPoll`)** para el menú: los votos llegan cifrados en
  `messages.update`, hay que descifrarlos con el mensaje original desde la
  caché, Evolution ha tenido fallos justo al reenviar esos eventos y el webhook
  sólo está suscrito a `MESSAGES_UPSERT`. La persona tocaría una opción y no
  pasaría nada: el mismo fallo de los botones, pero con apariencia de funcionar.
- **Ubicación entrante** ("mándame tu ubicación y te digo la más cercana"):
  descartada por alcance, no por técnica. Las coordenadas de las 9 agencias ya
  están aquí, así que calcular la más cercana sería aritmética simple si se
  retoma.

## Primero la moneda, después el número

Cotizar son **dos preguntas**, no una:

```
¿Cómo quieres indicar el monto?

1. En bolivianos — lo que pagas aquí
2. En pesos chilenos — lo que recibe en Chile
3. En dólares — lo que recibe en Chile
```

y después, según lo elegido, *"Escribe solo el número"*.

Antes se pedía el monto y el bot adivinaba la moneda de lo que escribieran:
`100 bs`, `100 usd`, `100 dólares`, `cien mil pesos`… Eso cargaba al cliente con
una decisión de formato y al bot con una ambigüedad. Separarlo deja cada mensaje
con **una sola cosa que contestar**, que es lo que necesita la gente mayor, que
es quien más cotiza.

El paso es `QuoteAwaitingCurrency` (el 9, justo antes del 10 del monto).

Las **tres** opciones llevan aclaración, no sólo la de pesos: explicar una sola
deja las otras dos a deducir, y "allá" no nombra nada — se dice "en Chile".

**La 2 y la 3 son la misma cosa en monedas distintas**: ambas expresan lo que
recibe el beneficiario. Sólo la 1 habla de lo que paga el remitente. Comprobado
contra cgrapi:

| Se pide | Paga | Recibe en Chile | `equivalente_usd` |
|---|---|---|---|
| 200 USD | 2.536,64 Bs | 194.001 CLP | **200,00** |
| 50.000 CLP | 653,77 Bs | **50.000** | 51,55 |

El redondeo cuadra exacto porque la sonda de `equivalencia` usa el mismo
`incluir_comision` que la cotización, así que el tipo de cambio que deduce ya
lleva la comisión dentro. Por eso pedir 50.000 CLP entrega 50.000 CLP clavados y
no "50.000 menos la comisión".

### Las tolerancias que se conservan

- **Escribir el monto directo se salta la pregunta.** Quien ya sabe lo que
  quiere escribe `3000` y se cotiza sin más. Los valores `1`, `2` y `3` son
  opciones y no montos: están muy por debajo del mínimo, así que no hay choque.
- **Nombrar la moneda manda sobre la opción elegida.** Si eligió bolivianos y
  escribe `500 dolares`, vale lo que escribió: es más específico y más reciente.
  `parseAmountInput` recibe la moneda elegida como valor por defecto y sólo la
  pisa si el texto nombra otra.
- Cuando el monto llega por el paso de moneda, **el paso se avanza antes de
  procesarlo**. Si el importe se rechaza por el mínimo o el máximo, la persona
  queda en el paso del monto y reintenta con otra cifra, en vez de volver a la
  pregunta de moneda.

### Por qué un menú numerado y no una lista de WhatsApp

`sendList` está roto en Evolution 2.3.8: devuelve
`TypeError: this.isZero is not a function` con cualquier forma del payload
(probadas cuatro). El validador acepta el cuerpo —se comprueba porque omitir
`footerText` sí da el error de validación correcto—, así que revienta más
adentro, al construir el mensaje en Baileys. No hay nada que corregir desde
aquí.

Aunque funcionara, no está claro que ayudara a este público: la lista **esconde
las opciones detrás de un botón**, mientras que el menú numerado se lee entero
sin tocar nada. Lo visible gana a lo oculto.

### Límites sin decimales

`n0()` formatea las cifras redondas: *"De 50 a 5.000 Bs"* se lee mejor que
*"Mínimo 50,00 BOB · Máximo 5.000,00 BOB"*, y los centavos ahí no dicen nada.
Tampoco se usan los códigos `BOB`, `CLP`, `USD` de cara al cliente: se dice
bolivianos, pesos chilenos y dólares.

## El monto: comisión incluida y equivalentes

**La cotización siempre va con la comisión incluida** (`BOT_INCLUIR_COMISION=1`,
y 1 es el valor por defecto en el código). El monto que dice la persona es lo
que **paga en total**; la comisión sale de ahí y el beneficiario recibe el neto.
Es como cotiza el mostrador.

Eso cambia qué significa cada número, así que el comprobante cambia de etiqueta:
`monto_enviado_bob` pasa a ser el neto que se envía, no lo que entrega el
cliente, y por eso se rotula **"Monto envío"** en vez de "Recibido" (que es como
lo llama el comprobante físico, donde la comisión se cobra aparte). El total
lleva el aclarativo *(comisión incluida)*. Con `BOT_INCLUIR_COMISION=0` vuelven
las etiquetas originales.

### Equivalentes en USD y CLP

Todas las remesas salen en bolivianos, pero en el mostrador es habitual que el
cliente diga *"quiero enviar el equivalente a 500 dólares"* o *"a 100.000
pesos"*. El bot acepta las tres formas:

| La persona escribe | Se cotiza |
|---|---|
| `3000`, `2500 bs`, `entonces mandame 2500 bs` | 2.500,00 BOB |
| `500 USD`, `quiero enviar el equivalente a 500 dolares` | 6.341,59 BOB |
| `100000 CLP`, `una remesa equivalente a 100000 pesos chilenos` | 1.307,54 BOB |

El número se busca **dentro de la frase**: exigir que el mensaje fuera solo el
monto rechazaba justamente la forma en que la gente escribe. Si el mensaje trae
dos cifras distintas (`500 o 600`) no se adivina ninguna: con dinero de por
medio, preguntar es mejor que acertar a medias.

Se distingue el separador de miles del decimal, así que `100.000` son cien mil y
`1500.50` son mil quinientos con cincuenta. Para los miles se exigen grupos de
tres cifras, porque si no `1.2.3` se colaba como `123`.

### Por qué la conversión vive en cgrapi

La traduce `POST /integrations/hermes/remesa/equivalencia`, que **no persiste
nada**. Así el bot valida sus propios límites (mínimo y máximo en BOB) antes de
emitir una cotización de verdad: convertir en el bot obligaría a cotizar primero
y descartar después, dejando cotizaciones basura en `pos_cotizacion_remesa`.

El algoritmo replica `resolverEquivalenteBob` del POS
(`GambartePOS/src/app/features/remesa/remesa.component.ts`): se sondea
`calcularComision` con un monto fijo en BOB porque `equivalente_usd` revela el
tipo de cambio BOB/USD de la agencia, ya que no hay endpoint que lo exponga
suelto.

Cuando el monto convertido queda fuera de rango, el aviso cita **las dos
cifras** ("6.341,59 BOB (500,00 USD) supera el máximo"): decir solo el límite en
bolivianos deja a la persona sin saber cuánto pedir.

### `id_operacion`: 4 en el bot, 16 en el POS

El POS manda `id_operacion: 16` (giro internacional) y el bot manda `4`
(remesa). **No cambia el precio**: `comisionHabitualBOB` busca la tarifa con un
`4` literal (`CajeroRemesaService.php`, línea ~1192) sea cual sea la operación
que reciba, y solo la usa como interruptor (fuera de `[4, 16]` la comisión es
0). Las filas de la operación 16 en `comision` no se usan para cotizar en BOB.
Hoy las tarifas de ambas operaciones son idénticas para la agencia 10, así que
bot y mostrador cotizan igual; si alguien edita una sola de las dos, el valor
que manda es el de la **4**.

## Cómo entra la gente al bot

No hace falta que escriban "hola". **Cualquier** mensaje entra por la bienvenida
cuando la conversación es nueva o cuando la sesión expiró
(`BOT_SESSION_TIMEOUT_MINUTES`, 30 por defecto), porque en ambos casos el paso
es `Start`. Así es como la gente realmente empieza: "quiero enviar a Chile",
"¿cuánto cuesta?", o directamente un monto.

A media conversación sí hace falta un saludo para volver al menú, y ahí el texto
se **normaliza** antes de compararlo: minúsculas, sin tildes, sin signos y con
los espacios colapsados. Sin esto el bot decía *"escribe Hola para volver al
menú"* y acto seguido rechazaba `Hola!` por el signo de exclamación, o
`Buenos días` por no estar en la lista. El saludo vale además **al inicio** del
mensaje, no sólo solo: "hola, quiero cotizar" funciona.

La comparación es por palabra completa, así que "holanda" no es un saludo y
"menudo problema" no abre el menú.

Cuando la sesión expira, la bienvenida lo **dice**: antes el avance desaparecía
sin explicación y la persona volvía a empezar sin saber por qué.

Los mensajes que no son texto (audios, fotos, stickers, ubicaciones) reciben una
respuesta que explica la limitación y ofrece el número del agente, en vez del
silencio o de un "no entendí" del paso en curso. El paso **no** se pierde.

### El título es obligatorio

Evolution **siempre** antepone `*{title}*\n\n` al cuerpo de un mensaje con
botones, así que el título no se puede evitar, sólo aprovechar: cada paso
interactivo pasa el suyo como encabezado y el cuerpo ya no lo repite. El cliente
cae a `'Gambarte'` si llegara vacío, para que `**` no pueda salir al aire. El
texto plano de respaldo reproduce `*{title}*` para que ambos caminos se lean
igual.

El fallo de `sendList` es **interno de Evolution/Baileys, no del payload**: un
cuerpo mínimo copiado de la documentación falla igual. Por eso
`EvolutionBotClient` **no tiene** `sendList`: el único paso que usaba lista era
la selección de banco, que ya no existe, y mantener el método sería código
muerto que no funciona en esta versión.

Si algún día vuelves a necesitar listas, el esquema que 2.3.8 **acepta** (pasa
la validación, aunque luego reviente por dentro) es: `footerText`
**obligatorio** (vacío vale), `title` de nivel superior puede ir vacío, y la
`description` de cada fila debe **omitirse** si no hay texto — mandarla como
`""` devuelve 400 `cannot be empty`.

`BOT_BUTTON_DIALECT` elige la forma del payload (`native` para v2.3+/2.4,
`legacy` para builds previas). `BOT_INTERACTIVE_BUTTONS=false` deja el bot en
texto puro.

### Red de Docker

Evolution publica su puerto sólo en el loopback del host (`127.0.0.1:8080`), así
que `host.docker.internal:8080` **da timeout** desde dentro de un contenedor.
Por eso existe `docker-compose.bot.yml`, que conecta `api` a la red del stack de
Evolution; con él, `BOT_EVOLUTION_BASE_URL` debe ser `http://evolution_api:8080`:

```
docker compose -f docker-compose.dev.yml -f docker-compose.bot.yml up -d
```

La alternativa sería publicar Evolution en `0.0.0.0`, lo que lo expondría a la
LAN.

## Puesta en marcha

1. **Migración de base de datos** (crea `ConversationState`, `RemittanceLead` y
   `BotInboxEvent`; no altera tablas existentes):

   ```
   npx prisma migrate dev --name bot_remesas
   ```

   En producción: `npx prisma migrate deploy`.

2. **Variables de entorno** (ver `.env.example`). Mínimas para activarlo:

   ```
   BOT_ENABLED=true
   BOT_EVOLUTION_INSTANCE=<instancia del número dedicado>
   BOT_EVOLUTION_BASE_URL=http://evolution-api:8080
   BOT_EVOLUTION_API_KEY=<apikey>
   BOT_WEBHOOK_TOKEN=<secreto de 16+ caracteres>
   ```

   `BOT_EVOLUTION_INSTANCE` **no** cae por defecto a `EVOLUTION_INSTANCE`: esa
   es la instancia de producción y el bot respondería desde el número de la
   entrega de documentos.

   Si falta cualquiera de ellas el bot queda inactivo y lo registra en el log,
   pero la API arranca igual: ninguna pasa por la validación Joi.

3. **Webhook en Evolution**, apuntando a:

   ```
   POST https://<host>/bot/whatsapp/<BOT_WEBHOOK_TOKEN>
   ```

   Suscribir sólo el evento `messages.upsert`. Evolution no firma sus webhooks
   (no hay equivalente de `X-Hub-Signature-256`), así que el token en la ruta es
   la única autenticación; se compara en tiempo constante.

4. **cgrapi** necesita `HERMES_REMESA_AGENCIA_ID` y `HERMES_REMESA_BOT_USER`
   configurados (ver su `.env.example`) y luego
   `php artisan config:clear && route:clear`.

   Además, **la agencia debe tener tarifa** en la tabla `comision` para esa
   moneda, `id_operacion = 4` y el rango del monto. Si no la tiene,
   `getComisionRemesa()` devuelve `total_comision = 0` y `comisionHabitualBOB`
   divide entre cero. `HermesRemesaController` captura ese
   `DivisionByZeroError` y responde 422 con el motivo, en vez de un 500 opaco;
   el cálculo compartido con el flujo de cajero no se tocó.

## Parámetros enviados a cgrapi

| Parámetro | Valor | Nota |
|---|---|---|
| `id_moneda` | 2 | 2 = BOB, 3 = CLP |
| `id_destino` | 1 | Chile |
| `id_operacion` | 4 | Remesa. Fuera de `[4, 16]` cgrapi calcula comisión 0 |
| `tipo_comision` | 0 | Tarifa habitual, no preferencial |
| `incluir_comision` | 0 | La comisión se cobra aparte; el beneficiario recibe el monto completo |

La agencia (`id_agencia = 10`) y el usuario que atribuye la cotización los fija
cgrapi por configuración: **el bot no los envía**, así que no puede falsear
tarifas ni autoría.

## Pendientes conocidos

- `BotModule` instancia su propio `PrismaService`, así que hay un segundo pool de
  conexiones a Postgres. Nest no hereda proveedores del módulo padre, y evitarlo
  exigiría exportar `PrismaService` desde `AppModule`, es decir modificar código
  de producción.
- Si en una fase posterior se vuelven a pedir banco y cuenta, hará falta el
  catálogo real de bancos y billeteras de Chile. El que existió
  (`libs/bot/src/bot-catalogs.ts`) se eliminó junto con el paso, y llevaba los
  mismos cuatro del mock .NET, que nunca fueron los reales.
- El menú de bienvenida del bot .NET llevaba el logo como header de imagen
  (`Business:LogoMediaId`). Baileys no soporta header de imagen **en botones**,
  pero sí mensajes de imagen con pie de foto, y esos **sí se entregan**
  (comprobado en teléfono). Así que la bienvenida va como `sendMedia` con el
  menú de caption, usando `assets/bot-bienvenida.jpg` vía `BOT_WELCOME_IMAGE`.
  El mimetype se deriva de la extensión, porque anunciar un JPEG como PNG
  confunde al cliente de WhatsApp. Si el archivo falta, el bot avisa y sigue en
  texto: un adorno no puede dejarlo mudo.
- Las agencias de Bolivia están como dato estático en
  `libs/bot/src/bot-agencies.ts`, copiadas de gambarte.com.bo el 29-12-2026. No
  se raspa la web en caliente: la página no expone API y hacerlo ataría el bot a
  que el sitio esté arriba y no cambie su maquetación. Si cambian direcciones u
  horarios, se edita ese archivo.

  Los enlaces de mapa usan el **Place ID** de Google Maps, buscado agencia por
  agencia. En la web los "Ir a dirección" no son enlaces sino `onclick` que
  recentran un mapa Leaflet, así que no había URL que copiar; las coordenadas
  salen del array `markers` de esa misma página. Se descartó enlazar una
  búsqueda por texto porque buscar "Gambarte" devuelve también el *Estadio
  Feliciano Gambarte* (Argentina) y una *Casa de cambios Gambarte* ajena.

  Ojo con dos cosas al actualizar: la web **se contradice** en la dirección de
  la agencia 6 de Marzo (el listado y el globo del mapa dicen cosas distintas),
  y Google tiene registrada una *Gambarte Agencia Mercado* en La Paz que no
  aparece en el listado de la web.
- Los entrantes se procesan dentro del request del webhook. Para volumen alto
  convendría encolarlos en BullMQ conservando el orden por teléfono.
