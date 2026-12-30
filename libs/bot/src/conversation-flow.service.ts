import type {
  EquivalentAmountResult,
  GambarteQuoteClient,
  RemittanceQuoteResult,
} from '../../integrations/src/gambarte-quote.client';
import {
  agenciesByCity,
  buildCityDetail,
  buildCityMenu,
  mapUrl,
  resolveCity,
} from './bot-agencies';
import type { BotConfig } from './bot-config';
import { ConversationContext, emptyContext } from './conversation-context';
import { ConversationStep, InteractionIds, resolveTypedChoice } from './conversation-step';
import type { EvolutionBotClient } from './evolution-bot-client';
import type { BotInboundMessage } from './evolution-inbound.parser';
import { buildComprobante, buildSummary, n2, n0 } from './quote-formatter';

// ===================================================================================
//  Puertos (los implementa apps/api con Prisma; la librería no conoce Nest ni Prisma)
// ===================================================================================

export interface ConversationRecord {
  phone: string;
  step: ConversationStep;
  data: ConversationContext;
  lastActivityAt: Date;
}

export interface ConversationStateStore {
  get(phone: string): Promise<ConversationRecord | null>;
  save(record: ConversationRecord): Promise<void>;
}

export interface RemittanceLeadInput {
  phone: string;
  quoteCode?: string;
  senderFirstNames: string;
  senderLastNames: string;
  beneficiaryName: string;
  amountBob?: number;
  totalBob?: number;
}

/**
 * Destino de los datos capturados. El alcance actual no crea orden ni pago
 * (cgrapi no expone esos endpoints), así que la operación queda registrada como
 * lead para que un agente la retome.
 */
export interface RemittanceLeadStore {
  create(lead: RemittanceLeadInput): Promise<string>;
}

export interface BotLogger {
  info(message: string, context?: Record<string, unknown>): void;
  warn(message: string, context?: Record<string, unknown>): void;
  error(message: string, context?: Record<string, unknown>): void;
}

// ===================================================================================
//  Máquina de estados
// ===================================================================================

/** Ids de menú que se aceptan en cualquier paso (botón viejo de un mensaje anterior). */
const GLOBAL_MENU_IDS: readonly string[] = [
  InteractionIds.MenuCotizar,
  InteractionIds.MenuAgente,
  InteractionIds.MenuAgencias,
];

/**
 * Normaliza lo que escribe la persona antes de compararlo: minúsculas, sin
 * tildes, sin signos y con los espacios colapsados.
 *
 * Hace falta porque la gente escribe "Hola!", "¡Hola?", "HOLA" o "Buenos
 * días" indistintamente. Sin esto el bot decía "escribe *Hola* para volver al
 * menú" y acto seguido rechazaba "Hola!" por el signo de exclamación.
 */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // tildes
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ') // signos y emojis
    .replace(/\s+/g, ' ')
    .trim();
}

/** Saludos de una palabra. */
const RESET_WORDS = new Set([
  'hola',
  'ola',
  'alo',
  'hi',
  'hey',
  'buenas',
  'saludos',
  'menu',
  'inicio',
  'empezar',
  'comenzar',
  'start',
  'info',
  'informacion',
  'ayuda',
  '0',
]);

/** Saludos de dos palabras, que no caben en la lista anterior. */
const RESET_PHRASES = new Set([
  'buenos dias',
  'buenas tardes',
  'buenas noches',
  'que tal',
  'menu principal',
  'buen dia',
]);

/**
 * ¿Es un saludo o una petición de volver al menú?
 *
 * Acepta el saludo **al inicio** del mensaje, no sólo el mensaje entero: mucha
 * gente escribe "hola quiero cotizar" o "buenas tardes, necesito enviar a
 * Chile" en un solo mensaje.
 */
export function isGreeting(text: string): boolean {
  const clean = normalize(text);
  if (!clean) return false;
  if (RESET_WORDS.has(clean) || RESET_PHRASES.has(clean)) return true;

  const words = clean.split(' ');
  const first = words[0];
  // Comparación por palabra completa: "holanda" no es un saludo.
  if (first && RESET_WORDS.has(first)) return true;
  return RESET_PHRASES.has(words.slice(0, 2).join(' '));
}

const CANCEL_WORDS = new Set(['cancelar', 'cancel', 'salir', 'anular']);

export class ConversationFlowService {
  constructor(
    private readonly store: ConversationStateStore,
    private readonly leads: RemittanceLeadStore,
    private readonly quotes: GambarteQuoteClient,
    private readonly wa: EvolutionBotClient,
    private readonly config: BotConfig,
    private readonly logger: BotLogger,
  ) {}

  // ---------------------------------------------------------------- entrada principal
  async process(msg: BotInboundMessage): Promise<void> {
    if (msg.fromMe || msg.isGroup) return;

    this.logger.info('[WA-IN]', {
      from: msg.from,
      kind: msg.kind,
      text: msg.text,
      interactiveId: msg.interactiveId,
    });

    const existing = await this.store.get(msg.from);
    let conv: ConversationRecord = existing ?? {
      phone: msg.from,
      step: ConversationStep.Start,
      data: emptyContext(),
      lastActivityAt: new Date(),
    };

    // Expiración por inactividad -> reinicia el flujo.
    const idleMs = Date.now() - conv.lastActivityAt.getTime();
    const expired =
      conv.step !== ConversationStep.Start &&
      idleMs > this.config.sessionTimeoutMinutes * 60_000;
    if (expired) {
      this.logger.info('Sesión expirada por inactividad; reiniciando.', { from: msg.from });
      conv = { ...conv, step: ConversationStep.Start, data: emptyContext() };
    }

    const ctx = conv.data;
    const text = (msg.text ?? '').trim();

    // Un id de botón explícito gana; si no llegó, se acepta la respuesta escrita
    // del paso actual. El mapeo numérico es POR PASO, nunca global: así un "1"
    // mientras se pide un monto no salta al menú.
    const id = msg.interactiveId ?? resolveTypedChoice(conv.step, text);

    try {
      // --- Intenciones globales ---
      if (CANCEL_WORDS.has(normalize(text))) {
        await this.wa.sendText(msg.from, 'Operación cancelada. Puedes escribir *Hola* para volver al menú.');
        await this.resetToStart(conv);
        return;
      }

      if (msg.interactiveId && GLOBAL_MENU_IDS.includes(msg.interactiveId)) {
        await this.handleMainMenu(conv, msg.interactiveId);
        return;
      }

      // Conversación nueva, sesión expirada o saludo: siempre la bienvenida.
      // No hace falta que escriban "hola": en un chat recién abierto cualquier
      // mensaje entra por aquí, que es como la gente realmente empieza.
      if (conv.step === ConversationStep.Start || isGreeting(text)) {
        await this.sendWelcome(
          conv,
          expired
            ? `⏳ Pasaron más de ${this.config.sessionTimeoutMinutes} minutos, así que empezamos de nuevo.`
            : undefined,
        );
        return;
      }

      // Audios, fotos, stickers y ubicaciones: el bot no los entiende, pero
      // callarse deja a la persona esperando. En un paso concreto se le dice
      // qué hacer en vez de soltarle el fallback genérico del paso.
      if (!text && !id) {
        await this.wa.sendText(
          msg.from,
          '🙈 Por ahora sólo entiendo mensajes de *texto*.\n\n' +
            `Si prefieres hablar con una persona, escríbenos al *${this.config.agentPhone}*.\n\n` +
            '_Escribe *Hola* para volver al menú._',
        );
        return;
      }

      // --- Despacho por paso actual ---
      switch (conv.step) {
        case ConversationStep.MainMenu:
          await this.handleMainMenu(conv, id);
          break;
        case ConversationStep.QuoteAwaitingCurrency:
          await this.handleQuoteCurrency(conv, ctx, text, id);
          break;
        case ConversationStep.QuoteAwaitingAmount:
          await this.handleAmount(conv, ctx, text);
          break;
        case ConversationStep.QuoteShowingResult:
          await this.handleQuoteResult(conv, ctx, id);
          break;
        case ConversationStep.SenderAwaitingFirstNames:
          await this.handleSenderFirstNames(conv, ctx, text);
          break;
        case ConversationStep.SenderAwaitingLastNames:
          await this.handleSenderLastNames(conv, ctx, text);
          break;
        case ConversationStep.BeneficiaryAwaitingName:
          await this.handleBeneficiaryName(conv, ctx, text);
          break;
        case ConversationStep.AgenciesAwaitingCity:
          await this.handleAgencyCity(conv, text);
          break;
        case ConversationStep.ConfirmSummary:
          await this.handleConfirmSummary(conv, ctx, id);
          break;
        default:
          await this.sendWelcome(conv);
          break;
      }
    } catch (error) {
      this.logger.error('Error procesando mensaje entrante', {
        from: msg.from,
        step: conv.step,
        error: error instanceof Error ? error.message : String(error),
      });
      await this.wa.sendText(
        msg.from,
        '😕 Ocurrió un problema procesando tu solicitud. Intenta de nuevo escribiendo *Hola*.',
      );
    }
  }

  // ---------------------------------------------------------------------- paso 1: menú
  private async sendWelcome(conv: ConversationRecord, note?: string): Promise<void> {
    const body =
      (note ? `${note}\n\n` : '') +
      '¿Qué deseas hacer hoy?\n\n' +
      '1. 💸 Cotizar envío\n' +
      '2. 🧑‍💼 Hablar con un agente\n' +
      '3. 🏢 Nuestras agencias en Bolivia';

    const title = '👋 Bienvenido a Gambarte Bolivia';

    // El bot .NET encabezaba el menú con el logo. Aquí va como imagen propia con
    // el menú de pie de foto: las imágenes sí se entregan en Baileys, al
    // contrario que los botones. Si no hay logo, sale sólo el texto.
    if (this.config.welcomeImageBase64) {
      await this.wa.sendImage(
        conv.phone,
        this.config.welcomeImageBase64,
        `*${title}*\n\n${body}`,
        {
          mimetype: this.config.welcomeImageMime,
          fileName: this.config.welcomeImageMime === 'image/jpeg' ? 'gambarte.jpg' : 'gambarte.png',
        },
      );
    } else {
      await this.send(conv.phone, title, body, [
        { id: InteractionIds.MenuCotizar, title: '💸 Cotizar envio' },
        { id: InteractionIds.MenuAgente, title: '🧑‍💼 Hablar c/agente' },
        { id: InteractionIds.MenuAgencias, title: '🏢 Nuestras agencias' },
      ], 'Giros y remesas internacionales');
    }

    await this.save(conv, ConversationStep.MainMenu, emptyContext());
  }

  private async handleMainMenu(conv: ConversationRecord, id: string | undefined): Promise<void> {
    switch (id) {
      case InteractionIds.MenuCotizar:
        await this.startQuote(conv);
        break;
      case InteractionIds.MenuAgente:
        await this.agentHandoff(conv);
        break;
      case InteractionIds.MenuAgencias:
        await this.sendAgencies(conv);
        break;
      default:
        await this.sendFallback(conv, 'Responde *1*, *2* o *3* según la opción que quieras.');
        break;
    }
  }

  // ------------------------------------------------------------------ paso 2: cotizar
  /**
   * Pregunta **primero la moneda** y después sólo el número.
   *
   * Antes se pedía el monto y se adivinaba la moneda de lo que escribieran
   * ("100 bs", "100 usd", "100 dólares", "cien mil pesos"...). Eso cargaba al
   * cliente con una decisión de formato y al bot con una ambigüedad. Separarlo
   * en dos preguntas simples deja cada mensaje con una sola cosa que contestar,
   * que es lo que necesita la gente mayor, que es quien más cotiza.
   */
  private async startQuote(conv: ConversationRecord): Promise<void> {
    await this.wa.sendText(
      conv.phone,
      `💸 *Cotizar envío a Chile* 🇨🇱\n\n` +
        `¿Cómo quieres indicar el monto?\n\n` +
        // Las tres llevan aclaración, no sólo la segunda: dejar una sola
        // explicada obliga a deducir las otras dos.
        //
        // Las opciones 2 y 3 son la misma cosa en monedas distintas: ambas
        // expresan **lo que recibe el beneficiario**. Comprobado contra cgrapi:
        // pedir 200 USD devuelve un `equivalente_usd` de 200 exactos, y ese
        // equivalente se calcula sobre el monto entregado, no sobre el total
        // pagado. Sólo la opción 1 habla de lo que paga el remitente.
        `1. En *bolivianos* — lo que pagas aquí\n` +
        `2. En *pesos chilenos* — lo que recibe en Chile\n` +
        `3. En *dólares* — lo que recibe en Chile\n\n` +
        `_Responde 1, 2 o 3._`,
    );
    await this.save(conv, ConversationStep.QuoteAwaitingCurrency, emptyContext());
  }

  private async handleQuoteCurrency(
    conv: ConversationRecord,
    ctx: ConversationContext,
    text: string,
    interactiveId?: string,
  ): Promise<void> {
    const byOption: Record<string, 'BOB' | 'CLP' | 'USD'> = {
      [InteractionIds.CurrencyBob]: 'BOB',
      [InteractionIds.CurrencyClp]: 'CLP',
      [InteractionIds.CurrencyUsd]: 'USD',
    };

    const chosen = interactiveId ? byOption[interactiveId] : undefined;
    if (chosen) {
      await this.askAmountIn(conv, ctx, chosen);
      return;
    }

    // Quien ya sabe lo que quiere suele escribir el monto directo. Obligarle a
    // elegir una opción primero sería un paso de más, así que si lo que mandó
    // es un importe se toma tal cual. Los valores 1, 2 y 3 son opciones: están
    // muy por debajo del mínimo, así que nadie los escribe como monto.
    const parsed = parseAmountInput(text);
    if (parsed) {
      // Se avanza el paso **antes** de procesarlo: si el monto se rechaza (por
      // el mínimo o el máximo), la persona queda en el paso del monto y puede
      // reintentar con otra cifra, en vez de volver a la pregunta de moneda.
      const next: ConversationContext = { ...ctx, amountCurrency: parsed.currency };
      await this.save(conv, ConversationStep.QuoteAwaitingAmount, next);
      await this.handleAmount(
        { ...conv, step: ConversationStep.QuoteAwaitingAmount, data: next },
        next,
        text,
      );
      return;
    }

    await this.wa.sendText(
      conv.phone,
      '🤔 No entendí.\n\n' +
        'Responde *1* (bolivianos), *2* (pesos chilenos) o *3* (dólares).\n\n' +
        '_También puedes escribir el monto directamente, por ejemplo *3000*._',
    );
  }

  /** Segunda pregunta: sólo el número, en la moneda ya elegida. */
  private async askAmountIn(
    conv: ConversationRecord,
    ctx: ConversationContext,
    currency: 'BOB' | 'CLP' | 'USD',
  ): Promise<void> {
    const textos: Record<typeof currency, string> = {
      BOB:
        '💸 *Monto en bolivianos*\n\n' +
        '¿Cuánto quieres enviar?\n\n' +
        'Escribe solo el número.\n' +
        'Por ejemplo: *3000*\n\n' +
        `_De ${n0(this.config.minAmountBob)} a ${n0(this.config.maxAmountBob)} Bs_`,
      CLP:
        '💸 *Monto en pesos chilenos*\n\n' +
        '¿Cuántos pesos quieres que reciba en Chile?\n\n' +
        'Escribe solo el número.\n' +
        'Por ejemplo: *100000*',
      USD:
        '💸 *Monto en dólares*\n\n' +
        '¿A cuántos dólares quieres que equivalga el envío?\n\n' +
        'Escribe solo el número.\n' +
        'Por ejemplo: *300*',
    };

    await this.wa.sendText(conv.phone, textos[currency]);
    await this.save(conv, ConversationStep.QuoteAwaitingAmount, {
      ...ctx,
      amountCurrency: currency,
    });
  }

  private async handleAmount(
    conv: ConversationRecord,
    ctx: ConversationContext,
    text: string,
  ): Promise<void> {
    // La moneda ya se eligió en el paso anterior, así que basta con el número.
    // Si además la nombran al escribir ("500 dólares"), esa mención manda:
    // es más específica y más reciente que la opción elegida.
    const elegida = ctx.amountCurrency ?? 'BOB';
    const parsed = parseAmountInput(text, elegida);
    if (parsed === undefined) {
      await this.wa.sendText(
        conv.phone,
        '❌ No entendí el monto.\n\n' +
          'Escribe solo el número, por ejemplo *3000*.\n\n' +
          '_Escribe *Hola* para volver al menú._',
      );
      return; // permanece en el mismo paso
    }

    // El envío siempre sale en bolivianos. Si la persona lo pidió por su
    // equivalente, cgrapi traduce el importe antes de validar los límites, para
    // no emitir una cotización que después habría que descartar.
    let amount = parsed.value;
    let equivalent: EquivalentAmountResult | undefined;
    if (parsed.currency !== 'BOB') {
      try {
        equivalent = await this.quotes.resolveEquivalent(
          {
            moneda: parsed.currency,
            monto: parsed.value,
            idDestino: this.config.idDestino,
            tipoComision: this.config.tipoComision,
            incluirComision: this.config.incluirComision,
            idOperacion: this.config.idOperacion,
          },
          `bot-eq-${conv.phone}-${Date.now()}`,
        );
        amount = equivalent.monto_bob;
      } catch (error) {
        this.logger.warn('cgrapi rechazó la equivalencia', {
          from: conv.phone,
          currency: parsed.currency,
          amount: parsed.value,
          error: error instanceof Error ? error.message : String(error),
        });
        await this.wa.sendText(
          conv.phone,
          `⚠️ No pude convertir el equivalente en ${parsed.currency} ahora mismo. ` +
            'Intenta con un monto en *bolivianos* o escribe *2* para hablar con un agente.',
        );
        return;
      }

      await this.wa.sendText(
        conv.phone,
        `🔄 *${n2(parsed.value)} ${parsed.currency}* equivale a *${n2(amount)} BOB*.\n\n` +
          '_Calculando la cotización…_',
      );
    }

    // Cuando el monto vino de una conversión, decir solo "pasa del máximo en
    // BOB" deja a la persona sin saber cuánto pedir: se cita el equivalente.
    const origen = equivalent
      ? ` (*${n2(parsed.value)} ${parsed.currency}*)`
      : '';

    if (amount < this.config.minAmountBob) {
      await this.wa.sendText(
        conv.phone,
        `El monto mínimo de envío es *${n2(this.config.minAmountBob)} BOB* y ` +
          `*${n2(amount)} BOB*${origen} queda por debajo. Ingresa un monto mayor.`,
      );
      return;
    }
    if (amount > this.config.maxAmountBob) {
      await this.wa.sendText(
        conv.phone,
        `*${n2(amount)} BOB*${origen} supera el máximo de *${n2(this.config.maxAmountBob)} BOB* ` +
          `de este canal.\n\n` +
          `Ingresa un monto menor o escribe *2* para que un agente te ayude con envíos mayores.`,
      );
      return;
    }

    let quote: RemittanceQuoteResult;
    try {
      quote = await this.quotes.createQuote(
        {
          idMoneda: this.config.idMoneda,
          monto: amount,
          idDestino: this.config.idDestino,
          tipoComision: this.config.tipoComision,
          incluirComision: this.config.incluirComision,
          idOperacion: this.config.idOperacion,
        },
        `bot-${conv.phone}-${Date.now()}`,
      );
    } catch (error) {
      this.logger.warn('cgrapi rechazó la cotización', {
        from: conv.phone,
        amount,
        error: error instanceof Error ? error.message : String(error),
      });
      await this.wa.sendText(
        conv.phone,
        '⚠️ No pude calcular la cotización en este momento. Intenta de nuevo en unos minutos o escribe *3* para hablar con un agente.',
      );
      return;
    }

    const next: ConversationContext = {
      ...ctx,
      quoteCode: quote.cotizacion.codigo,
      quoteValidUntil: quote.cotizacion.valido_hasta,
      quoteValidHours: quote.cotizacion.horas,
      amountBob: amount,
      totalOperacionBob: quote.comision.bob.total_operacion,
      equivalenciaClp: quote.comision.total_clp,
    };

    await this.wa.sendText(
      conv.phone,
      buildComprobante(quote, {
        agencyLabel: this.config.agencyLabel,
        destinationLabel: this.config.destinationLabel,
        targetCurrency: this.config.targetCurrency,
        comisionIncluida: this.config.incluirComision === 1,
        // La validez la dice cgrapi en la respuesta; no se asume ningún valor.
        validoHasta: quote.cotizacion.valido_hasta,
        validezHoras: quote.cotizacion.horas,
      }),
    );

    await this.send(
      conv.phone,
      '¿Deseas continuar con este envío?',
      '1. ✅ Continuar\n2. 🔄 Nueva cotización\n3. ❌ Cancelar',
      [
        { id: InteractionIds.QuoteContinue, title: '✅ Continuar' },
        { id: InteractionIds.QuoteNew, title: '🔄 Nueva cotizacion' },
        { id: InteractionIds.QuoteCancel, title: '❌ Cancelar' },
      ],
    );

    await this.save(conv, ConversationStep.QuoteShowingResult, next);
  }

  private async handleQuoteResult(
    conv: ConversationRecord,
    ctx: ConversationContext,
    id: string | undefined,
  ): Promise<void> {
    switch (id) {
      case InteractionIds.QuoteContinue:
        await this.wa.sendText(
          conv.phone,
          '📝 Necesito los datos del *remitente* (quien envía).\n\nEscribe los *NOMBRES* del remitente:',
        );
        await this.save(conv, ConversationStep.SenderAwaitingFirstNames, ctx);
        break;
      case InteractionIds.QuoteNew:
        await this.startQuote(conv);
        break;
      case InteractionIds.QuoteCancel:
        await this.wa.sendText(conv.phone, 'Cotización cancelada. Escribe *Hola* para volver al menú.');
        await this.resetToStart(conv);
        break;
      default:
        await this.sendFallback(
          conv,
          'Responde *1* para continuar, *2* para cotizar otro monto o *3* para cancelar.',
        );
        break;
    }
  }

  // --------------------------------------------------- paso 3: remitente y beneficiario
  private async handleSenderFirstNames(
    conv: ConversationRecord,
    ctx: ConversationContext,
    text: string,
  ): Promise<void> {
    if (!text) {
      await this.sendFallback(conv, 'Escribe los NOMBRES del remitente.');
      return;
    }
    await this.wa.sendText(conv.phone, 'Ahora escribe los *APELLIDOS* del remitente:');
    await this.save(conv, ConversationStep.SenderAwaitingLastNames, { ...ctx, senderFirstNames: text });
  }

  private async handleSenderLastNames(
    conv: ConversationRecord,
    ctx: ConversationContext,
    text: string,
  ): Promise<void> {
    if (!text) {
      await this.sendFallback(conv, 'Escribe los APELLIDOS del remitente.');
      return;
    }
    await this.wa.sendText(
      conv.phone,
      '👤 Ahora los datos del *beneficiario* (quien recibe en Chile).\n\n' +
        'Escribe el *nombre completo* del beneficiario:',
    );
    await this.save(conv, ConversationStep.BeneficiaryAwaitingName, { ...ctx, senderLastNames: text });
  }

  private async handleBeneficiaryName(
    conv: ConversationRecord,
    ctx: ConversationContext,
    text: string,
  ): Promise<void> {
    if (!text) {
      await this.sendFallback(conv, 'Escribe el nombre completo del beneficiario.');
      return;
    }
    // En esta fase el beneficiario se identifica sólo por nombre: el banco y la
    // cuenta/RUT los recoge el agente al tomar el lead.
    // `sendSummary` ya persiste el paso ConfirmSummary.
    await this.sendSummary(conv, { ...ctx, beneficiaryName: text });
  }

  private async sendSummary(conv: ConversationRecord, ctx: ConversationContext): Promise<void> {
    const body =
      buildSummary({
        senderFirstNames: ctx.senderFirstNames ?? '',
        senderLastNames: ctx.senderLastNames ?? '',
        beneficiaryName: ctx.beneficiaryName ?? '',
        quoteCode: ctx.quoteCode,
        totalOperacionBob: ctx.totalOperacionBob,
        equivalenciaClp: ctx.equivalenciaClp,
        targetCurrency: this.config.targetCurrency,
        validoHasta: ctx.quoteValidUntil,
        validezHoras: ctx.quoteValidHours,
      }) + '\n\n1. ✅ Confirmar\n2. ✏️ Corregir';

    await this.send(conv.phone, '📝 RESUMEN DE LA OPERACIÓN', body, [
      { id: InteractionIds.ConfirmYes, title: '✅ Confirmar' },
      { id: InteractionIds.ConfirmEdit, title: '✏️ Corregir' },
    ]);
    await this.save(conv, ConversationStep.ConfirmSummary, ctx);
  }

  private async handleConfirmSummary(
    conv: ConversationRecord,
    ctx: ConversationContext,
    id: string | undefined,
  ): Promise<void> {
    switch (id) {
      case InteractionIds.ConfirmYes: {
        const leadId = await this.leads.create({
          phone: conv.phone,
          quoteCode: ctx.quoteCode,
          senderFirstNames: ctx.senderFirstNames ?? '',
          senderLastNames: ctx.senderLastNames ?? '',
          beneficiaryName: ctx.beneficiaryName ?? '',
          amountBob: ctx.amountBob,
          totalBob: ctx.totalOperacionBob,
        });
        this.logger.info('Lead de remesa registrado', { leadId, phone: conv.phone, quote: ctx.quoteCode });

        await this.wa.sendText(
          conv.phone,
          '✅ *Datos confirmados*\n\n' +
            (ctx.quoteCode ? `Cotización: *${ctx.quoteCode}*\n` : '') +
            `Total a pagar: *${n2(ctx.totalOperacionBob ?? 0)} BOB*\n\n` +
            'Un agente de *Gambarte* se comunicará contigo para coordinar el pago y completar el envío.\n\n' +
            '_Escribe *Hola* si necesitas algo más._',
        );
        await this.save(conv, ConversationStep.AgentHandoff, ctx);
        break;
      }
      case InteractionIds.ConfirmEdit:
        await this.wa.sendText(
          conv.phone,
          'Corrijamos los datos. Escribe nuevamente los *NOMBRES* del remitente:',
        );
        await this.save(conv, ConversationStep.SenderAwaitingFirstNames, ctx);
        break;
      default:
        await this.sendFallback(conv, 'Responde *1* para confirmar o *2* para corregir.');
        break;
    }
  }

  // --------------------------------------------------------------------- agente humano
  /**
   * Deriva a una persona. Además del texto manda una **tarjeta de contacto**:
   * un número escrito hay que copiarlo o tipearlo a mano, mientras que la
   * tarjeta abre el chat de un toque.
   *
   * La tarjeta va al final, como el pin de las agencias: es lo que la persona
   * va a tocar, así que debe quedar como lo último del chat.
   */
  private async agentHandoff(conv: ConversationRecord): Promise<void> {
    const texto =
      `Escríbenos al *${this.config.agentPhone}* y te respondemos en línea.`;

    await this.wa.sendText(
      conv.phone,
      '🧑‍💼 *Hablar con un agente*\n\n' +
        `${texto}\n\n` +
        '👇 Toca la tarjeta de abajo para abrir el chat.\n\n' +
        '_Escribe *Hola* para volver al menú._',
    );

    await this.wa.sendContact(
      conv.phone,
      {
        fullName: this.config.agentContactName,
        phone: this.config.agentPhone,
        organization: this.config.companyName,
      },
      texto,
    );

    await this.save(conv, ConversationStep.AgentHandoff, conv.data);
  }

  // ------------------------------------------------------------------- agencias
  /**
   * Pregunta la ciudad en vez de mandar las nueve agencias.
   *
   * Nueve pines son nueve mensajes seguidos, que en un chat es ruido. Con un
   * paso intermedio llegan dos (detalle + pin) y sólo de la ciudad que le
   * interesa a la persona.
   */
  private async sendAgencies(conv: ConversationRecord): Promise<void> {
    await this.wa.sendText(conv.phone, buildCityMenu());
    await this.save(conv, ConversationStep.AgenciesAwaitingCity, conv.data);
  }

  private async handleAgencyCity(conv: ConversationRecord, text: string): Promise<void> {
    const city = resolveCity(text);
    if (!city) {
      await this.wa.sendText(
        conv.phone,
        '🤔 No reconocí esa ciudad.\n\n' +
          'Responde con el *número* de la lista o escribe el nombre ' +
          '(por ejemplo *Cochabamba*).\n\n' +
          '_Escribe *Hola* para volver al menú._',
      );
      return; // permanece en el mismo paso
    }

    const matches = agenciesByCity(city);
    // La indicación va dentro del detalle, no en un mensaje aparte detrás del
    // pin: el mapa debe quedar como lo último del chat, que es lo que la
    // persona va a tocar. Así son dos mensajes y no tres.
    await this.wa.sendText(
      conv.phone,
      `${buildCityDetail(city)}\n\n` +
        '_Escribe otra ciudad para ver sus agencias, o *Hola* para volver al menú._',
    );

    // El pin va después del detalle: así el texto da contexto y el mapa queda
    // como lo último del chat, que es lo que la persona va a tocar.
    for (const agency of matches) {
      await this.wa.sendLocation(
        conv.phone,
        {
          name: `Gambarte — ${agency.name}`,
          address: agency.address,
          latitude: agency.lat,
          longitude: agency.lng,
        },
        `📍 ${agency.name}: ${mapUrl(agency)}`,
      );
    }

    // Se queda en el paso de ciudad: es habitual consultar dos ciudades
    // seguidas, y obligar a volver al menú para eso sobra.
    await this.save(conv, ConversationStep.AgenciesAwaitingCity, conv.data);
  }

  // --------------------------------------------------------------------------- helpers

  /** Envía botones cuando están habilitados; el cuerpo siempre lleva las opciones escritas. */
  /**
   * Envía un paso interactivo. El título es **obligatorio**: Evolution antepone
   * siempre `*{title}*` al cuerpo, y si va vacío imprime `**` y si falta la
   * clave imprime `*undefined*` — ambos verificados contra la instancia real.
   * Así que se usa como encabezado del mensaje, y el texto plano lo reproduce
   * para que los dos caminos se lean igual.
   */
  private async send(
    to: string,
    title: string,
    body: string,
    buttons: { id: string; title: string }[],
    footer?: string,
  ): Promise<void> {
    const plain = `*${title}*\n\n${body}`;
    if (this.config.useInteractiveButtons) {
      await this.wa.sendButtons(to, body, buttons, { title, footer, textFallback: plain });
      return;
    }
    await this.wa.sendText(to, plain);
  }

  private async sendFallback(conv: ConversationRecord, hint: string): Promise<void> {
    await this.wa.sendText(
      conv.phone,
      `🤔 No entendí tu respuesta. ${hint}\n\n_Puedes escribir *Hola* para volver al menú principal._`,
    );
  }

  private async resetToStart(conv: ConversationRecord): Promise<void> {
    await this.save(conv, ConversationStep.Start, emptyContext());
  }

  private async save(
    conv: ConversationRecord,
    step: ConversationStep,
    data: ConversationContext,
  ): Promise<void> {
    await this.store.save({ phone: conv.phone, step, data, lastActivityAt: new Date() });
  }
}

/**
 * Normaliza el monto escrito. Port del parseo del bot .NET: la coma se trata como
 * separador de miles ("3,000" -> 3000) y el punto como decimal.
 */
/** Moneda en la que la persona expresó el monto. El envío siempre es en BOB. */
export type AmountCurrency = 'BOB' | 'USD' | 'CLP';

export interface ParsedAmount {
  value: number;
  currency: AmountCurrency;
}

/**
 * Palabras con las que la gente nombra cada moneda. Se comparan sobre el texto
 * ya normalizado (sin tildes ni signos), así que "dólares" entra como
 * "dolares".
 */
const CURRENCY_WORDS: Array<{ currency: AmountCurrency; words: string[] }> = [
  { currency: 'USD', words: ['usd', 'dolar', 'dolares', 'dollar', 'dollars', 'verdes'] },
  { currency: 'CLP', words: ['clp', 'peso', 'pesos', 'chilenos', 'chileno'] },
  { currency: 'BOB', words: ['bob', 'bs', 'boliviano', 'bolivianos', 'bolivianas'] },
];

/**
 * Lee un monto y, si la persona la nombró, la moneda en que lo expresó.
 *
 * Existe porque en el mostrador es habitual que el cliente diga "quiero enviar
 * el equivalente a 500 dólares" o "a 100.000 pesos" en vez de un importe en
 * bolivianos. Sin moneda explícita se asume BOB, que es como se envía siempre.
 *
 * Acepta "2.500,50", "2500.50", "2,500.50" y "Bs 2500": se descartan los
 * separadores de miles y se respeta la coma decimal del formato es-BO.
 */
export function parseAmountInput(
  text: string,
  defaultCurrency: AmountCurrency = 'BOB',
): ParsedAmount | undefined {
  // Las tildes y las mayúsculas estorban para reconocer la moneda, pero el
  // punto y la coma **no** se pueden tocar: son los separadores del monto.
  const raw = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  let currency: AmountCurrency = defaultCurrency;
  for (const entry of CURRENCY_WORDS) {
    if (entry.words.some((word) => new RegExp(`(^|[^a-z])${word}([^a-z]|$)`).test(raw))) {
      currency = entry.currency;
      break;
    }
  }

  // Se quitan **todas** las palabras de moneda, no solo la que fijó la divisa:
  // "100000 pesos chilenos" lleva dos y cualquier resto rompería el número.
  let rest = raw;
  for (const entry of CURRENCY_WORDS) {
    for (const word of entry.words) {
      rest = rest.replace(new RegExp(`(^|[^a-z])${word}([^a-z]|$)`, 'g'), '$1 $2');
    }
  }

  // La gente escribe frases enteras ("quiero enviar el equivalente a 500
  // dólares"), así que se busca el número dentro del texto en vez de exigir que
  // el mensaje sea solo el monto. Un token suelto mal formado ("12abc", "-5")
  // no cuenta como número y el mensaje se rechaza igual.
  const tokens = rest.split(/\s+/).filter((t) => /^\d+([.,]\d+)*$/.test(t));
  const token = tokens[0];
  if (token === undefined) return undefined;
  // Con dos cifras distintas no se adivina: en dinero, equivocarse es peor que
  // preguntar.
  if (new Set(tokens).size > 1) return undefined;

  // "2.500,50" -> es-BO; "2,500.50" -> en-US; "2500.50" -> simple.
  let numeric: string;
  if (token.includes(',') && token.includes('.')) {
    numeric =
      token.lastIndexOf(',') > token.lastIndexOf('.')
        ? token.replace(/\./g, '').replace(',', '.')
        : token.replace(/,/g, '');
  } else {
    // Un solo tipo de separador: es decimal si deja 1-2 cifras detrás y aparece
    // una sola vez; si no, son miles ("100.000" es cien mil, no cien).
    const sep = token.includes(',') ? ',' : '.';
    const parts = token.split(sep);
    const last = parts[parts.length - 1] ?? '';
    if (parts.length === 1) {
      numeric = token;
    } else if (parts.length === 2 && last.length > 0 && last.length <= 2) {
      numeric = parts.join('.');
    } else {
      // Separador de miles: el primer grupo lleva 1-3 cifras y los demás 3
      // exactas. Sin esto "1.2.3" se colaría como 123.
      const [head = '', ...groups] = parts;
      if (head.length < 1 || head.length > 3 || groups.some((g) => g.length !== 3)) {
        return undefined;
      }
      numeric = parts.join('');
    }
  }

  if (!/^\d+(\.\d+)?$/.test(numeric)) return undefined;
  const value = Number(numeric);
  if (!Number.isFinite(value) || value <= 0) return undefined;

  return { value, currency };
}

/** Solo el importe, sin mirar la moneda. */
export function parseAmount(text: string): number | undefined {
  return parseAmountInput(text)?.value;
}
