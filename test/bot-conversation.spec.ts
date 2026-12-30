import type { AxiosInstance } from 'axios';
import type {
  GambarteQuoteClient,
  RemittanceQuoteResult,
} from '../libs/integrations/src/gambarte-quote.client';
import { AGENCY_CITIES, boliviaAgencies, mapUrl } from '../libs/bot/src/bot-agencies';
import type { BotConfig } from '../libs/bot/src/bot-config';
import type { ConversationContext } from '../libs/bot/src/conversation-context';
import { ConversationStep, InteractionIds, resolveTypedChoice } from '../libs/bot/src/conversation-step';
import { isGreeting } from '../libs/bot/src/conversation-flow.service';
import {
  ConversationFlowService,
  parseAmount,
  parseAmountInput,
  type BotLogger,
  type ConversationRecord,
  type ConversationStateStore,
  type RemittanceLeadInput,
  type RemittanceLeadStore,
} from '../libs/bot/src/conversation-flow.service';
import { EvolutionBotClient } from '../libs/bot/src/evolution-bot-client';
import { parseEvolutionInbound } from '../libs/bot/src/evolution-inbound.parser';
import { buildComprobante, horaDe, n2, validezLinea } from '../libs/bot/src/quote-formatter';

// ----------------------------------------------------------------------------- dobles

class MemoryStore implements ConversationStateStore {
  private readonly rows = new Map<string, ConversationRecord>();
  async get(phone: string): Promise<ConversationRecord | null> {
    return this.rows.get(phone) ?? null;
  }
  async save(record: ConversationRecord): Promise<void> {
    this.rows.set(record.phone, { ...record, data: { ...record.data } });
  }
  /** Permite simular inactividad sin esperar. */
  ageBy(phone: string, minutes: number): void {
    const row = this.rows.get(phone);
    if (row) row.lastActivityAt = new Date(Date.now() - minutes * 60_000);
  }
  step(phone: string): ConversationStep | undefined {
    return this.rows.get(phone)?.step;
  }
  context(phone: string): ConversationContext | undefined {
    return this.rows.get(phone)?.data;
  }
}

class MemoryLeads implements RemittanceLeadStore {
  readonly created: RemittanceLeadInput[] = [];
  async create(lead: RemittanceLeadInput): Promise<string> {
    this.created.push(lead);
    return `lead-${this.created.length}`;
  }
}

const quoteFixture: RemittanceQuoteResult = {
  cotizacion: { codigo: 'A1B2C3D4', valido_hasta: '2026-12-30 10:00:00', horas: 4 },
  comision: {
    bob: {
      comision_total: 150,
      gastos_corresponsal: 120,
      comision_gambarte: 0,
      itf: null,
      iva: 19.5,
      it: 4.5,
      total_operacion: 3150,
    },
    moneda_x: {
      comision_total: 150,
      gastos_corresponsal: 120,
      comision_gambarte: 0,
      itf: null,
      iva: 19.5,
      it: 4.5,
      total_operacion: 3150,
    },
    porcentaje: { comision_total: 5, gastos_corresponsal: 4, comision_gambarte: 0, itf: null, iva: 0.65, it: 3 },
    monto_enviado_bob: 3000,
    monto_enviado_x: 3000,
    is_preferencial: false,
    equivalente_usd: 428.57,
    total_clp: 405000,
    tipo_cambio_clp: 945,
  },
  chile: { success: true, valor: 945, source: 'api' },
  entrada: { id_agencia: 10, id_moneda: 2, id_destino: 1, monto: 3000, tipo_comision: 0, incluir_comision: 0 },
};

const config: BotConfig = {
  enabled: true,
  minAmountBob: 50,
  maxAmountBob: 5000,
  sessionTimeoutMinutes: 30,
  agencyLabel: 'AGENCIA WHATSAPP',
  companyName: 'GAMBARTE',
  idMoneda: 2,
  idDestino: 1,
  idOperacion: 4,
  tipoComision: 0,
  incluirComision: 1,
  targetCurrency: 'CLP',
  destinationLabel: 'CHILE',
  agentPhone: '+591 68355517',
  agentContactName: 'Gambarte — Atención al cliente',
  useInteractiveButtons: true,
  // Sin logo salvo que el test lo pida: así el resto comprueba el camino de
  // texto, que es el que corre en producción.
  welcomeImagePath: '',
};

const silentLogger: BotLogger = { info: () => {}, warn: () => {}, error: () => {} };

const PHONE = '59170000001';

interface Harness {
  flow: ConversationFlowService;
  store: MemoryStore;
  leads: MemoryLeads;
  posts: { route: string; body: any }[];
  createQuote: jest.Mock;
  resolveEquivalent: jest.Mock;
  /** Último cuerpo de texto/descripción enviado al usuario. */
  lastBody(): string;
  bodies(): string[];
}

function makeHarness(overrides: Partial<BotConfig> = {}): Harness {
  const posts: { route: string; body: any }[] = [];
  const axiosStub = {
    post: jest.fn(async (url: string, body: unknown) => {
      posts.push({ route: url.split('/')[2] ?? url, body });
      return { data: { key: { id: `wa-${posts.length}` } } };
    }),
  } as unknown as AxiosInstance;

  const wa = new EvolutionBotClient('http://evo', 'key', 'bot-instance', 'native', axiosStub);
  const createQuote = jest.fn(async () => quoteFixture);
  // Tipo de cambio fijo para que las aserciones sean exactas: 1 USD = 12,68 BOB
  // y 1 USD = 970 CLP, los valores que devolvió cgrapi en la prueba real.
  const resolveEquivalent = jest.fn(async (req: { moneda: 'USD' | 'CLP'; monto: number }) => {
    const usd = req.moneda === 'CLP' ? req.monto / 970 : req.monto;
    return {
      monto_bob: Math.round(usd * 12.68318 * 100) / 100,
      moneda_origen: req.moneda,
      monto_origen: req.monto,
      equivalente_usd: Math.round(usd * 100) / 100,
      tipo_cambio_bob_usd: 12.68318,
      tipo_cambio_clp_usd: req.moneda === 'CLP' ? 970 : null,
    };
  });
  const quotes = { createQuote, resolveEquivalent } as unknown as GambarteQuoteClient;
  const store = new MemoryStore();
  const leads = new MemoryLeads();

  const flow = new ConversationFlowService(store, leads, quotes, wa, { ...config, ...overrides }, silentLogger);

  const bodies = () => posts.map((p) => String(p.body.text ?? p.body.description ?? ''));
  return {
    flow,
    store,
    leads,
    posts,
    createQuote,
    resolveEquivalent,
    bodies,
    lastBody: () => bodies().at(-1) ?? '',
  };
}

const textMsg = (text: string, id = `m-${Math.random()}`) => ({
  from: PHONE,
  chatId: `${PHONE}@s.whatsapp.net`,
  externalId: id,
  kind: 'text' as const,
  text,
  fromMe: false,
  isGroup: false,
  occurredAt: new Date(),
});

const buttonMsg = (interactiveId: string) => ({
  ...textMsg(''),
  kind: 'button' as const,
  text: undefined,
  interactiveId,
});

// ------------------------------------------------------------------------------ tests

describe('parseAmount', () => {
  it('acepta enteros, decimales, separador de miles y sufijo BOB', () => {
    expect(parseAmount('3000')).toBe(3000);
    expect(parseAmount('3,000')).toBe(3000);
    expect(parseAmount(' 2500 BOB ')).toBe(2500);
    expect(parseAmount('1500.50')).toBe(1500.5);
  });

  it('rechaza lo que no es un monto', () => {
    for (const bad of ['', 'abc', '-5', '0', '12abc', '1.2.3']) {
      expect(parseAmount(bad)).toBeUndefined();
    }
  });
});

describe('parseAmountInput: monto con moneda', () => {
  it('asume bolivianos cuando no se nombra la moneda', () => {
    expect(parseAmountInput('3000')).toEqual({ value: 3000, currency: 'BOB' });
    expect(parseAmountInput('Bs 2500')).toEqual({ value: 2500, currency: 'BOB' });
    expect(parseAmountInput('2500 bolivianos')).toEqual({ value: 2500, currency: 'BOB' });
  });

  it('reconoce el equivalente en dólares y en pesos chilenos', () => {
    // Como lo dice la gente en el mostrador.
    expect(parseAmountInput('500 USD')).toEqual({ value: 500, currency: 'USD' });
    expect(parseAmountInput('500 dolares')).toEqual({ value: 500, currency: 'USD' });
    expect(parseAmountInput('500 dólares')).toEqual({ value: 500, currency: 'USD' });
    expect(parseAmountInput('usd 500')).toEqual({ value: 500, currency: 'USD' });
    expect(parseAmountInput('100000 CLP')).toEqual({ value: 100000, currency: 'CLP' });
    expect(parseAmountInput('100.000 pesos')).toEqual({ value: 100000, currency: 'CLP' });
    expect(parseAmountInput('100000 pesos chilenos')).toEqual({ value: 100000, currency: 'CLP' });
  });

  it('distingue separador de miles de separador decimal', () => {
    expect(parseAmountInput('100.000')?.value).toBe(100000);
    expect(parseAmountInput('1500.50')?.value).toBe(1500.5);
    expect(parseAmountInput('2.500,50')?.value).toBe(2500.5);
    expect(parseAmountInput('2,500.50')?.value).toBe(2500.5);
    expect(parseAmountInput('1.234.567')?.value).toBe(1234567);
  });

  it('encuentra el monto dentro de una frase', () => {
    // Nadie escribe solo "500 USD"; escriben la frase entera.
    expect(parseAmountInput('quiero enviar el equivalente a 500 dolares')).toEqual({
      value: 500,
      currency: 'USD',
    });
    expect(parseAmountInput('una remesa equivalente a 100000 pesos chilenos')).toEqual({
      value: 100000,
      currency: 'CLP',
    });
    expect(parseAmountInput('quiero mandar 2500')).toEqual({ value: 2500, currency: 'BOB' });
    expect(parseAmountInput('500usd')).toEqual({ value: 500, currency: 'USD' });
  });

  it('no adivina cuando el mensaje trae dos cifras distintas', () => {
    // Con dinero de por medio, preguntar es mejor que acertar a medias.
    expect(parseAmountInput('500 o 600 usd')).toBeUndefined();
    expect(parseAmountInput('entre 1000 y 2000')).toBeUndefined();
    // La misma cifra repetida no es ambigua.
    expect(parseAmountInput('500 usd, 500')).toEqual({ value: 500, currency: 'USD' });
  });

  it('rechaza números mal formados', () => {
    for (const bad of ['', 'abc', '-5', '0', '12abc', '1.2.3', '1.2345', 'usd']) {
      expect(parseAmountInput(bad)).toBeUndefined();
    }
  });
});

describe('comprobante: hora local y validez', () => {
  const meta = {
    agencyLabel: 'AGENCIA WHATSAPP',
    destinationLabel: 'CHILE',
    targetCurrency: 'CLP',
  };

  it('imprime la hora de Bolivia, no UTC', () => {
    // Regresión: el contenedor corre en UTC y `toISOString()` imprimía 06:32
    // cuando en Bolivia eran las 02:32. Cuatro horas adelantado, en un papel
    // que el cliente guarda.
    const texto = buildComprobante(quoteFixture, {
      ...meta,
      issuedAt: new Date('2026-12-30T06:32:00Z'),
    });
    expect(texto).toContain('🕒 Hora: 02:32');
    expect(texto).toContain('📅 Fecha: 2026-12-30');
  });

  it('no adelanta el día cuando en UTC ya es mañana', () => {
    // A las 02:00 UTC en Bolivia todavía es el día anterior: el comprobante
    // habría fechado la operación un día en el futuro.
    const texto = buildComprobante(quoteFixture, {
      ...meta,
      issuedAt: new Date('2026-12-30T02:00:00Z'),
    });
    expect(texto).toContain('📅 Fecha: 2026-12-29');
    expect(texto).toContain('🕒 Hora: 22:00');
  });

  it('dice cuánto dura la cotización, con las horas que informa cgrapi', () => {
    const texto = buildComprobante(quoteFixture, {
      ...meta,
      validoHasta: quoteFixture.cotizacion.valido_hasta,
      validezHoras: quoteFixture.cotizacion.horas,
    });
    expect(texto).toContain('Válida por *4 horas*, hasta las 10:00');
  });

  it('el número de horas sale de la respuesta, no del código', () => {
    // Si cgrapi cambia el parámetro `cotizacion_remesa_validez_horas`, el
    // mensaje debe seguirlo sin tocar el bot.
    const texto = buildComprobante(quoteFixture, {
      ...meta,
      validoHasta: '2026-12-30 18:30:00',
      validezHoras: 12,
    });
    expect(texto).toContain('Válida por *12 horas*, hasta las 18:30');
    expect(texto).not.toContain('4 horas');
  });

  it('con una sola hora lo dice en singular', () => {
    expect(validezLinea(1, '2026-12-30 09:00:00')).toContain('*1 hora*,');
  });

  it('omite la validez si cgrapi no la informa', () => {
    const texto = buildComprobante(quoteFixture, meta);
    expect(texto).not.toContain('Válida');
    expect(validezLinea(undefined, undefined)).toBeUndefined();
  });

  it('no reinterpreta la zona horaria del valido_hasta', () => {
    // cgrapi ya lo emite en hora de Bolivia: construir un Date con esa cadena
    // la leería como UTC y correría la hora.
    expect(horaDe('2026-12-30 10:00:00')).toBe('10:00');
    expect(horaDe('2026-12-30T10:00:00')).toBe('10:00');
    expect(horaDe('vencida')).toBeUndefined();
    expect(horaDe(undefined)).toBeUndefined();
  });
});

describe('formato de montos es-BO', () => {
  it('usa punto para miles y coma para decimales', () => {
    expect(n2(3150)).toBe('3.150,00');
    expect(n2(405000)).toBe('405.000,00');
    expect(n2(428.57)).toBe('428,57');
  });
});

describe('comprobante', () => {
  const comprobante = buildComprobante(quoteFixture, {
    agencyLabel: 'AGENCIA WHATSAPP',
    destinationLabel: 'CHILE',
    targetCurrency: 'CLP',
    issuedAt: new Date('2026-12-29T14:30:00Z'),
  });

  it('refleja los campos del comprobante físico', () => {
    expect(comprobante).toContain('GIRO INTERNACIONAL BOLIVIA');
    expect(comprobante).toContain('Agencia: *AGENCIA WHATSAPP*');
    expect(comprobante).toContain('Destino: CHILE');
    expect(comprobante).toContain('2026-12-29');
    // 14:30 UTC son las 10:30 en Bolivia. Este test afirmaba 14:30, es decir,
    // daba por buena la hora UTC que imprimía el comprobante.
    expect(comprobante).toContain('10:30');
    expect(comprobante).toContain('Recibido     : 3.000,00');
    expect(comprobante).toContain('Corresponsal : 120,00');
    expect(comprobante).toContain('TOTAL  BOB   : 3.150,00');
    expect(comprobante).toContain('Equiv. CLP*  : 405.000,00');
  });

  it('omite la comisión Gambarte cuando cgrapi la deja en 0', () => {
    // cgrapi pone en 0 gambarte o corresponsal según limite_importe_exterior.
    expect(comprobante).not.toContain('Com. Gambarte');
  });
});

describe('parser de entrantes de Evolution', () => {
  it('extrae texto plano', () => {
    const [msg] = parseEvolutionInbound({
      event: 'messages.upsert',
      data: {
        key: { remoteJid: '59170000001@s.whatsapp.net', fromMe: false, id: 'ABC' },
        pushName: 'Juan',
        messageTimestamp: 1767000000,
        message: { conversation: 'hola' },
      },
    });
    expect(msg).toMatchObject({ from: '59170000001', kind: 'text', text: 'hola', profileName: 'Juan' });
  });

  it('extrae la respuesta de un botón y de una lista', () => {
    const [button] = parseEvolutionInbound({
      event: 'messages.upsert',
      data: {
        key: { remoteJid: '59170000001@s.whatsapp.net', id: 'B1' },
        message: { buttonsResponseMessage: { selectedButtonId: 'menu_cotizar', selectedDisplayText: 'Cotizar' } },
      },
    });
    expect(button).toMatchObject({ kind: 'button', interactiveId: 'menu_cotizar' });

    const [list] = parseEvolutionInbound({
      event: 'messages.upsert',
      data: {
        key: { remoteJid: '59170000001@s.whatsapp.net', id: 'L1' },
        message: { listResponseMessage: { singleSelectReply: { selectedRowId: 'banco_bci' } } },
      },
    });
    expect(list).toMatchObject({ kind: 'list', interactiveId: 'banco_bci' });
  });

  it('extrae botones native flow (Evolution 2.4)', () => {
    const [msg] = parseEvolutionInbound({
      event: 'messages.upsert',
      data: {
        key: { remoteJid: '59170000001@s.whatsapp.net', id: 'N1' },
        message: {
          interactiveResponseMessage: {
            nativeFlowResponseMessage: { paramsJson: '{"id":"quote_continue","display_text":"Continuar"}' },
          },
        },
      },
    });
    expect(msg).toMatchObject({ kind: 'button', interactiveId: 'quote_continue' });
  });

  it('ignora acuses de estado, grupos y ecos propios', () => {
    expect(parseEvolutionInbound({ event: 'messages.update', data: {} })).toHaveLength(0);

    const [group] = parseEvolutionInbound({
      event: 'messages.upsert',
      data: { key: { remoteJid: '12345@g.us', id: 'G1' }, message: { conversation: 'hola' } },
    });
    expect(group?.isGroup).toBe(true);

    const [echo] = parseEvolutionInbound({
      event: 'messages.upsert',
      data: { key: { remoteJid: '59170000001@s.whatsapp.net', fromMe: true, id: 'E1' }, message: { conversation: 'x' } },
    });
    expect(echo?.fromMe).toBe(true);
  });
});

describe('mapeo de respuestas escritas', () => {
  it('es por paso, no global', () => {
    expect(resolveTypedChoice(ConversationStep.MainMenu, '1')).toBe(InteractionIds.MenuCotizar);
    expect(resolveTypedChoice(ConversationStep.QuoteShowingResult, '1')).toBe(InteractionIds.QuoteContinue);
    // Esto es lo que el bot .NET hacía mal: un "1" mientras se pide el monto
    // saltaba al menú principal en vez de leerse como respuesta del paso.
    expect(resolveTypedChoice(ConversationStep.QuoteAwaitingAmount, '1')).toBeUndefined();
    // Un beneficiario que se llame "1" es absurdo, pero el principio es el
    // mismo: en un paso que pide texto libre, un número no es una opción.
    expect(resolveTypedChoice(ConversationStep.BeneficiaryAwaitingName, '1')).toBeUndefined();
  });
});

describe('flujo conversacional completo', () => {
  it('recorre menú -> monto -> comprobante -> datos -> confirmación', async () => {
    const h = makeHarness();

    // 1. Saludo -> menú con botones
    await h.flow.process(textMsg('hola'));
    expect(h.store.step(PHONE)).toBe(ConversationStep.MainMenu);
    expect(h.posts.at(-1)?.route).toBe('sendButtons');
    expect(h.posts.at(-1)?.body.title).toContain('Bienvenido a Gambarte Bolivia');
    expect(h.lastBody()).toContain('1. 💸 Cotizar envío');

    // 2. Opción escrita "1" -> pide monto
    await h.flow.process(textMsg('1'));
    // Ahora se pregunta primero la moneda; 1 = bolivianos.
    await h.flow.process(textMsg('1'));
    expect(h.store.step(PHONE)).toBe(ConversationStep.QuoteAwaitingAmount);
    expect(h.lastBody()).toContain('¿Cuánto quieres enviar?');

    // 3. Monto inválido -> no avanza
    await h.flow.process(textMsg('abc'));
    expect(h.store.step(PHONE)).toBe(ConversationStep.QuoteAwaitingAmount);
    expect(h.lastBody()).toContain('No entendí el monto');

    // 4. Monto bajo el mínimo -> no avanza ni cotiza
    await h.flow.process(textMsg('10'));
    expect(h.store.step(PHONE)).toBe(ConversationStep.QuoteAwaitingAmount);
    expect(h.lastBody()).toContain('monto mínimo');
    expect(h.createQuote).not.toHaveBeenCalled();

    // 5. Monto válido -> cotiza y muestra comprobante
    await h.flow.process(textMsg('3000'));
    expect(h.createQuote).toHaveBeenCalledTimes(1);
    expect(h.createQuote.mock.calls[0]?.[0]).toMatchObject({
      idMoneda: 2,
      monto: 3000,
      idDestino: 1,
      idOperacion: 4,
      tipoComision: 0,
      incluirComision: 1,
    });
    expect(h.bodies().join('\n')).toContain('GIRO INTERNACIONAL BOLIVIA');
    expect(h.store.step(PHONE)).toBe(ConversationStep.QuoteShowingResult);
    expect(h.store.context(PHONE)?.quoteCode).toBe('A1B2C3D4');

    // 6. Continuar (por botón esta vez)
    await h.flow.process(buttonMsg(InteractionIds.QuoteContinue));
    expect(h.store.step(PHONE)).toBe(ConversationStep.SenderAwaitingFirstNames);

    // 7. Datos del remitente y beneficiario
    await h.flow.process(textMsg('Juan Carlos'));
    expect(h.store.step(PHONE)).toBe(ConversationStep.SenderAwaitingLastNames);

    await h.flow.process(textMsg('Pérez Rojas'));
    expect(h.store.step(PHONE)).toBe(ConversationStep.BeneficiaryAwaitingName);

    // 8. El nombre del beneficiario cierra la captura: esta fase no pide banco
    //    ni cuenta, así que el resumen llega acto seguido.
    await h.flow.process(textMsg('María Soto'));
    expect(h.store.step(PHONE)).toBe(ConversationStep.ConfirmSummary);
    // El encabezado va en el `title`, no en el cuerpo: Evolution lo antepone.
    expect(h.posts.at(-1)?.body.title).toContain('RESUMEN DE LA OPERACIÓN');
    expect(h.lastBody()).toContain('Juan Carlos Pérez Rojas');
    expect(h.lastBody()).toContain('María Soto');
    expect(h.lastBody()).not.toContain('Banco');
    expect(h.lastBody()).not.toContain('Cuenta');

    // 9. Confirmar -> se registra el lead y se deriva a un agente
    await h.flow.process(textMsg('1'));
    expect(h.leads.created).toHaveLength(1);
    expect(h.leads.created[0]).toMatchObject({
      phone: PHONE,
      quoteCode: 'A1B2C3D4',
      senderFirstNames: 'Juan Carlos',
      beneficiaryName: 'María Soto',
      amountBob: 3000,
      totalBob: 3150,
    });
    expect(h.store.step(PHONE)).toBe(ConversationStep.AgentHandoff);
    expect(h.lastBody()).toContain('se comunicará contigo');
  });

  it('"cancelar" aborta desde cualquier paso', async () => {
    const h = makeHarness();
    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('1'));
    await h.flow.process(textMsg('cancelar'));
    expect(h.store.step(PHONE)).toBe(ConversationStep.Start);
    expect(h.lastBody()).toContain('Operación cancelada');
  });

  it('reinicia el flujo tras la inactividad configurada', async () => {
    const h = makeHarness();
    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('1'));
    // Ahora se pregunta primero la moneda; 1 = bolivianos.
    await h.flow.process(textMsg('1'));
    expect(h.store.step(PHONE)).toBe(ConversationStep.QuoteAwaitingAmount);

    h.store.ageBy(PHONE, 31); // > 30 min
    await h.flow.process(textMsg('3000'));

    // No cotiza: la sesión expiró y vuelve al menú.
    expect(h.createQuote).not.toHaveBeenCalled();
    expect(h.store.step(PHONE)).toBe(ConversationStep.MainMenu);
  });

  it('no cae si cgrapi rechaza la cotización', async () => {
    const h = makeHarness();
    h.createQuote.mockRejectedValueOnce(new Error('cgrapi 500'));

    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('1'));
    await h.flow.process(textMsg('3000'));

    expect(h.lastBody()).toContain('No pude calcular la cotización');
    // Permanece esperando el monto para que el usuario reintente.
    expect(h.store.step(PHONE)).toBe(ConversationStep.QuoteAwaitingAmount);
  });

  it('ignora ecos propios y mensajes de grupo', async () => {
    const h = makeHarness();
    await h.flow.process({ ...textMsg('hola'), fromMe: true });
    await h.flow.process({ ...textMsg('hola'), isGroup: true });
    expect(h.posts).toHaveLength(0);
    expect(h.store.step(PHONE)).toBeUndefined();
  });

  it('responde con una pista cuando la opción no se entiende', async () => {
    const h = makeHarness();
    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('tal vez'));
    expect(h.lastBody()).toContain('No entendí tu respuesta');
    expect(h.store.step(PHONE)).toBe(ConversationStep.MainMenu);
  });
});

describe('cliente Evolution', () => {
  it('arma el payload de botones en dialecto native', async () => {
    const h = makeHarness();
    await h.flow.process(textMsg('hola'));
    const call = h.posts.at(-1);
    expect(call?.route).toBe('sendButtons');
    expect(call?.body.number).toBe(PHONE);
    expect(call?.body.buttons).toEqual([
      { type: 'reply', displayText: '💸 Cotizar envio', id: 'menu_cotizar' },
      { type: 'reply', displayText: '🧑‍💼 Hablar c/agente', id: 'menu_agente' },
      { type: 'reply', displayText: '🏢 Nuestras agencias', id: 'menu_agencias' },
    ]);
  });

  it('con BOT_INTERACTIVE_BUTTONS=false envía sólo texto numerado', async () => {
    const h = makeHarness({ useInteractiveButtons: false });
    await h.flow.process(textMsg('hola'));
    expect(h.posts.at(-1)?.route).toBe('sendText');
    expect(h.lastBody()).toContain('1. 💸 Cotizar envío');
  });

  it('cada agencia tiene enlace propio a su ficha de Google Maps', () => {
    const ids = new Set<string>();
    for (const agency of boliviaAgencies) {
      // Coordenadas dentro de Bolivia: un signo cambiado mandaría al cliente a
      // otro continente.
      expect(agency.lat).toBeGreaterThan(-23);
      expect(agency.lat).toBeLessThan(-9);
      expect(agency.lng).toBeGreaterThan(-70);
      expect(agency.lng).toBeLessThan(-57);

      expect(agency.placeId).toMatch(/^ChIJ[A-Za-z0-9_-]+$/);
      ids.add(agency.placeId);

      const url = mapUrl(agency);
      expect(url).toContain(`query_place_id=${agency.placeId}`);
      expect(url.startsWith('https://www.google.com/maps/')).toBe(true);
      // El nombre va codificado: tildes y espacios romperían la URL.
      expect(url).not.toMatch(/query=[^&]*[ áéíóúÁÉÍÓÚñÑ]/);
    }
    // Ningún id repetido: dos agencias apuntando al mismo local sería un
    // copiar-pegar silencioso.
    expect(ids.size).toBe(boliviaAgencies.length);
  });

  it('cualquier primer mensaje abre la bienvenida, no sólo "hola"', async () => {
    // La gente no empieza diciendo "hola": escribe lo que necesita.
    for (const primero of ['quiero enviar dinero a chile', '¿cuánto cuesta?', '2000']) {
      const h = makeHarness({ useInteractiveButtons: false });
      await h.flow.process(textMsg(primero));
      expect(h.lastBody()).toContain('¿Qué deseas hacer hoy?');
      expect(h.store.step(PHONE)).toBe(ConversationStep.MainMenu);
    }
  });

  it('reconoce saludos con signos, tildes y mayúsculas', () => {
    // El bot decía "escribe *Hola*" y luego rechazaba "Hola!" por el signo.
    for (const saludo of [
      'Hola!',
      '¡HOLA!',
      'hola.',
      'Buenos días',
      'buenas tardes',
      'Buenas Noches',
      'ola',
      'qué tal',
      'menú',
      'Ayuda',
      'hola, quiero cotizar',
      'Buenas tardes, necesito enviar a Chile',
    ]) {
      expect(isGreeting(saludo)).toBe(true);
    }
    // Y no confunde palabras que apenas empiezan igual.
    for (const noSaludo of ['holanda', 'menudo problema', 'Juan Carlos', '2500', '']) {
      expect(isGreeting(noSaludo)).toBe(false);
    }
  });

  it('un saludo a media captura devuelve al menú', async () => {
    const h = makeHarness({ useInteractiveButtons: false });
    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('1'));
    // Ahora se pregunta primero la moneda; 1 = bolivianos.
    await h.flow.process(textMsg('1'));
    expect(h.store.step(PHONE)).toBe(ConversationStep.QuoteAwaitingAmount);

    await h.flow.process(textMsg('Hola!'));
    expect(h.store.step(PHONE)).toBe(ConversationStep.MainMenu);
    expect(h.lastBody()).toContain('¿Qué deseas hacer hoy?');
  });

  it('avisa por qué se perdió el avance cuando la sesión expira', async () => {
    const h = makeHarness({ useInteractiveButtons: false, sessionTimeoutMinutes: 30 });
    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('1'));

    // La persona vuelve una hora después, a media captura.
    h.store.ageBy(PHONE, 60);
    await h.flow.process(textMsg('2500'));

    expect(h.store.step(PHONE)).toBe(ConversationStep.MainMenu);
    expect(h.lastBody()).toContain('30 minutos');
    expect(h.lastBody()).toContain('¿Qué deseas hacer hoy?');
  });

  it('responde algo útil a un audio o una foto en vez de callarse', async () => {
    const h = makeHarness({ useInteractiveButtons: false });
    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('1'));

    // Nota de voz: sin texto y sin id de botón.
    await h.flow.process({ ...textMsg(''), kind: 'other' as const, text: undefined });
    expect(h.lastBody()).toContain('sólo entiendo mensajes de *texto*');
    expect(h.lastBody()).toContain('+591 68355517');
    // No pierde el paso: sigue esperando el monto.
    // Ahora se pregunta primero la moneda; 1 = bolivianos.
    await h.flow.process(textMsg('1'));
    expect(h.store.step(PHONE)).toBe(ConversationStep.QuoteAwaitingAmount);
  });

  it('pregunta la moneda antes del monto, con tres opciones', async () => {
    const h = makeHarness({ useInteractiveButtons: false });
    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('1'));

    const body = h.lastBody();
    expect(body).toContain('¿Cómo quieres indicar el monto?');
    // Las tres opciones llevan aclaración: dejar una sola explicada obliga a
    // deducir las otras dos.
    expect(body).toContain('bolivianos* — lo que pagas aquí');
    expect(body).toContain('pesos chilenos* — lo que recibe en Chile');
    // La 2 y la 3 son lo mismo en monedas distintas: las dos expresan lo que
    // recibe el beneficiario, no lo que paga el remitente.
    expect(body).toContain('dólares* — lo que recibe en Chile');
    expect(body).not.toContain('allá');
    expect(h.store.step(PHONE)).toBe(ConversationStep.QuoteAwaitingCurrency);
    // Todavía no se cotiza nada.
    expect(h.createQuote).not.toHaveBeenCalled();
  });

  it('elegir pesos chilenos pide el número y convierte sin que escriban la moneda', async () => {
    // Lo que se quería evitar: que el cliente tenga que escribir "100000 clp"
    // o "100000 pesos". Elige la opción 2 y después sólo teclea el número.
    const h = makeHarness({ useInteractiveButtons: false });
    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('1'));
    await h.flow.process(textMsg('2')); // pesos chilenos

    expect(h.lastBody()).toContain('¿Cuántos pesos quieres que reciba en Chile?');
    expect(h.store.context(PHONE)?.amountCurrency).toBe('CLP');

    await h.flow.process(textMsg('100000'));
    expect(h.resolveEquivalent.mock.calls[0][0]).toMatchObject({ moneda: 'CLP', monto: 100000 });
    expect(h.createQuote.mock.calls[0][0]).toMatchObject({ monto: 1307.54 });
  });

  it('elegir dólares convierte un número pelado como USD', async () => {
    const h = makeHarness({ useInteractiveButtons: false, maxAmountBob: 99999 });
    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('1'));
    await h.flow.process(textMsg('3')); // dólares
    await h.flow.process(textMsg('500'));

    expect(h.resolveEquivalent.mock.calls[0][0]).toMatchObject({ moneda: 'USD', monto: 500 });
    expect(h.createQuote.mock.calls[0][0]).toMatchObject({ monto: 6341.59 });
  });

  it('elegir bolivianos no llama a la conversión', async () => {
    const h = makeHarness({ useInteractiveButtons: false });
    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('1'));
    await h.flow.process(textMsg('1')); // bolivianos
    await h.flow.process(textMsg('3000'));

    expect(h.resolveEquivalent).not.toHaveBeenCalled();
    expect(h.createQuote.mock.calls[0][0]).toMatchObject({ monto: 3000 });
  });

  it('quien escribe el monto directo se salta la pregunta de moneda', async () => {
    const h = makeHarness({ useInteractiveButtons: false });
    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('1'));
    await h.flow.process(textMsg('3000')); // sin elegir opción

    expect(h.createQuote.mock.calls[0][0]).toMatchObject({ monto: 3000 });
    expect(h.store.step(PHONE)).toBe(ConversationStep.QuoteShowingResult);
  });

  it('nombrar la moneda al escribir manda sobre la opción elegida', async () => {
    // Eligió bolivianos pero escribió "500 dolares": vale lo que escribió,
    // que es más específico y más reciente.
    const h = makeHarness({ useInteractiveButtons: false, maxAmountBob: 99999 });
    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('1'));
    await h.flow.process(textMsg('1')); // bolivianos
    await h.flow.process(textMsg('500 dolares'));

    expect(h.resolveEquivalent.mock.calls[0][0]).toMatchObject({ moneda: 'USD', monto: 500 });
  });

  it('una respuesta sin sentido en la pregunta de moneda no rompe el paso', async () => {
    const h = makeHarness({ useInteractiveButtons: false });
    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('1'));
    await h.flow.process(textMsg('no se'));

    expect(h.lastBody()).toContain('Responde *1*');
    expect(h.store.step(PHONE)).toBe(ConversationStep.QuoteAwaitingCurrency);
    expect(h.createQuote).not.toHaveBeenCalled();
  });

  it('cotiza el equivalente a 100.000 CLP convirtiéndolo a bolivianos', async () => {
    // Caso real del mostrador: "quiero enviar el equivalente a 100000 pesos".
    const h = makeHarness({ useInteractiveButtons: false, maxAmountBob: 5000 });
    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('1'));
    await h.flow.process(textMsg('100000 CLP'));

    expect(h.resolveEquivalent).toHaveBeenCalledTimes(1);
    expect(h.resolveEquivalent.mock.calls[0][0]).toMatchObject({ moneda: 'CLP', monto: 100000 });

    // 100000 / 970 = 103,09 USD -> 1.307,55 BOB
    const avisos = h.bodies().filter((b) => b.includes('equivale a'));
    expect(avisos.at(-1)).toContain('100.000,00 CLP');
    expect(avisos.at(-1)).toContain('1.307,54 BOB');

    // Y se cotiza ese monto en BOB, no los 100.000.
    expect(h.createQuote).toHaveBeenCalledTimes(1);
    expect(h.createQuote.mock.calls[0][0]).toMatchObject({ monto: 1307.54, idMoneda: 2 });
    expect(h.store.step(PHONE)).toBe(ConversationStep.QuoteShowingResult);
  });

  it('rechaza el equivalente que supera el máximo, citando el monto original', async () => {
    // 500 USD = 6.341,59 BOB, por encima del tope de 5.000 del canal.
    const h = makeHarness({ useInteractiveButtons: false, maxAmountBob: 5000 });
    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('1'));
    await h.flow.process(textMsg('500 usd'));

    expect(h.createQuote).not.toHaveBeenCalled();
    expect(h.lastBody()).toContain('6.341,59 BOB');
    expect(h.lastBody()).toContain('500,00 USD');
    expect(h.lastBody()).toContain('5.000,00 BOB');
    // No pierde el paso: puede reintentar con otro monto.
    expect(h.store.step(PHONE)).toBe(ConversationStep.QuoteAwaitingAmount);
  });

  it('un monto en bolivianos no llama a la conversión', async () => {
    const h = makeHarness({ useInteractiveButtons: false });
    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('1'));
    await h.flow.process(textMsg('3000'));

    expect(h.resolveEquivalent).not.toHaveBeenCalled();
    expect(h.createQuote.mock.calls[0][0]).toMatchObject({ monto: 3000 });
  });

  it('si la conversión falla, lo dice y deja reintentar en bolivianos', async () => {
    const h = makeHarness({ useInteractiveButtons: false });
    h.resolveEquivalent.mockRejectedValueOnce(new Error('cgrapi caído'));
    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('1'));
    await h.flow.process(textMsg('500 usd'));

    expect(h.createQuote).not.toHaveBeenCalled();
    expect(h.lastBody()).toContain('No pude convertir el equivalente en USD');
    expect(h.store.step(PHONE)).toBe(ConversationStep.QuoteAwaitingAmount);
  });

  it('cotiza siempre con la comisión incluida', async () => {
    // El mostrador cotiza así: el monto que dice el cliente es lo que paga.
    const h = makeHarness({ useInteractiveButtons: false });
    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('1'));
    await h.flow.process(textMsg('3000'));

    expect(h.createQuote.mock.calls[0][0]).toMatchObject({ incluirComision: 1 });
    const comprobante = h.bodies().find((b) => b.includes('Total a pagar')) ?? '';
    expect(comprobante).toContain('comisión incluida');
    expect(comprobante).toContain('Monto envío');
    expect(comprobante).not.toContain('Recibido');
  });

  it('el menú ofrece cotizar, agente y agencias', async () => {
    const h = makeHarness({ useInteractiveButtons: false });
    await h.flow.process(textMsg('hola'));

    expect(h.lastBody()).toContain('1. 💸 Cotizar envío');
    expect(h.lastBody()).toContain('2. 🧑‍💼 Hablar con un agente');
    expect(h.lastBody()).toContain('3. 🏢 Nuestras agencias en Bolivia');
    // "Ver mis envíos" se retiró: cgrapi no expone estado de orden.
    expect(h.lastBody()).not.toContain('Ver mis envíos');
  });

  it('la opción 2 manda la tarjeta de contacto además del texto', async () => {
    const h = makeHarness({ useInteractiveButtons: false });
    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('2'));

    const tarjetas = h.posts.filter((p) => p.route === 'sendContact');
    expect(tarjetas).toHaveLength(1);
    expect(tarjetas[0]?.body.contact[0]).toMatchObject({
      fullName: 'Gambarte — Atención al cliente',
      // El wuid es lo que hace la tarjeta pulsable: sólo dígitos, sin el "+".
      wuid: '59168355517',
      phoneNumber: '+591 68355517',
    });

    // El texto sigue llevando el número, por si no puede usar la tarjeta.
    expect(h.bodies().join('\n')).toContain('+591 68355517');
    // La tarjeta va al final: es lo que la persona va a tocar.
    expect(h.posts.at(-1)?.route).toBe('sendContact');
    expect(h.store.step(PHONE)).toBe(ConversationStep.AgentHandoff);
  });

  it('usa el número y el nombre de la configuración, no uno fijo', async () => {
    const h = makeHarness({
      useInteractiveButtons: false,
      agentPhone: '+591 70000000',
      agentContactName: 'Mesa de ayuda',
    });
    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('2'));

    expect(h.posts.filter((p) => p.route === 'sendContact')[0]?.body.contact[0]).toMatchObject({
      fullName: 'Mesa de ayuda',
      wuid: '59170000000',
    });
    expect(h.bodies().join('\n')).toContain('+591 70000000');
  });

  it('la opción 3 pregunta la ciudad en vez de volcar las nueve agencias', async () => {
    const h = makeHarness({ useInteractiveButtons: false });
    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('3'));

    const body = h.lastBody();
    expect(body).toContain('¿En qué ciudad estás?');
    // Las ocho ciudades, sin direcciones ni pines todavía.
    for (const city of AGENCY_CITIES) expect(body).toContain(city);
    expect(body).not.toContain('Calle Mercado');
    expect(body).not.toContain('📍');
    expect(h.posts.filter((p) => p.route === 'sendLocation')).toHaveLength(0);
    expect(h.store.step(PHONE)).toBe(ConversationStep.AgenciesAwaitingCity);
  });

  it('una ciudad con una sola agencia manda el detalle y un pin', async () => {
    const h = makeHarness({ useInteractiveButtons: false });
    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('3'));
    await h.flow.process(textMsg('4')); // Cochabamba

    const pines = h.posts.filter((p) => p.route === 'sendLocation');
    expect(pines).toHaveLength(1);
    // Las coordenadas salen del marcador del mapa de gambarte.com.bo, sin
    // redondear: el pin debe caer en la puerta, no en la manzana.
    const cocha = boliviaAgencies.find((a) => a.city === 'Cochabamba')!;
    expect(pines[0]?.body).toMatchObject({
      name: 'Gambarte — Agencia Cochabamba',
      latitude: cocha.lat,
      longitude: cocha.lng,
    });

    const textos = h.bodies().join('\n');
    expect(textos).toContain('Calle Esteban Arze');
    expect(textos).toContain('🕒');
    // Sin enlace de Maps: WhatsApp le pega una tarjeta de vista previa genérica
    // que tapa el contenido, y el pin que va debajo ya cumple esa función.
    expect(textos).not.toContain('google.com/maps');
    // Dos mensajes por ciudad, no tres: el pin va al final porque es lo que la
    // persona va a tocar, así que la indicación viaja dentro del detalle.
    const tras = h.posts.slice(h.posts.findIndex((p) => p.route === 'sendLocation'));
    expect(tras).toHaveLength(1);
    expect(textos).toContain('Escribe otra ciudad');
    // Sigue en el paso de ciudad: consultar otra no debería costar un rodeo.
    expect(h.store.step(PHONE)).toBe(ConversationStep.AgenciesAwaitingCity);
  });

  it('el enlace de Maps sólo aparece si el pin fue rechazado', async () => {
    const h = makeHarness({ useInteractiveButtons: false });
    // Evolution rechaza el payload del pin (4xx), como hace con los botones.
    const original = (h.posts as any);
    jest
      .spyOn(h.flow['wa'] as any, 'sendLocation')
      .mockImplementation(async (to: any, _loc: any, fallback: any) => {
        original.push({ route: 'sendText', body: { text: fallback } });
        return undefined;
      });

    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('3'));
    await h.flow.process(textMsg('4'));

    expect(h.bodies().join('\n')).toContain('google.com/maps');
  });

  it('La Paz manda sus dos agencias y dos pines', async () => {
    const h = makeHarness({ useInteractiveButtons: false });
    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('3'));
    await h.flow.process(textMsg('La Paz'));

    expect(h.posts.filter((p) => p.route === 'sendLocation')).toHaveLength(2);
    const textos = h.bodies().join('\n');
    expect(textos).toContain('2 agencias');
    expect(textos).toContain('Oficina Central');
    expect(textos).toContain('Agencia Colón');
    // El Alto es otra ciudad, no debe colarse aquí.
    expect(textos).not.toContain('6 de Marzo');
  });

  it('acepta la ciudad escrita, con abreviatura o sin tildes', async () => {
    for (const escrito of ['cocha', 'COCHABAMBA', 'cochabamba', 'cbba']) {
      const h = makeHarness({ useInteractiveButtons: false });
      await h.flow.process(textMsg('hola'));
      await h.flow.process(textMsg('3'));
      await h.flow.process(textMsg(escrito));
      const pines = h.posts.filter((p) => p.route === 'sendLocation');
      expect(pines).toHaveLength(1);
      expect(pines[0]?.body.name).toContain('Cochabamba');
    }
  });

  it('una ciudad desconocida no rompe el paso', async () => {
    const h = makeHarness({ useInteractiveButtons: false });
    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('3'));
    await h.flow.process(textMsg('Tarija'));

    expect(h.posts.filter((p) => p.route === 'sendLocation')).toHaveLength(0);
    expect(h.lastBody()).toContain('No reconocí esa ciudad');
    expect(h.store.step(PHONE)).toBe(ConversationStep.AgenciesAwaitingCity);
  });

  it('desde las agencias se vuelve al menú con un saludo', async () => {
    const h = makeHarness({ useInteractiveButtons: false });
    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('3'));
    await h.flow.process(textMsg('Hola!'));

    expect(h.lastBody()).toContain('¿Qué deseas hacer hoy?');
    expect(h.store.step(PHONE)).toBe(ConversationStep.MainMenu);
  });

  it('encabeza la bienvenida con el logo cuando hay imagen', async () => {
    const h = makeHarness({
      welcomeImageBase64: 'QkFTRTY0RkFLRQ==',
      welcomeImageMime: 'image/jpeg',
    });
    await h.flow.process(textMsg('hola'));

    const call = h.posts.at(-1);
    expect(call?.route).toBe('sendMedia');
    expect(call?.body.mediatype).toBe('image');
    expect(call?.body.media).toBe('QkFTRTY0RkFLRQ==');
    // Anunciar un JPEG como PNG confunde al cliente de WhatsApp.
    expect(call?.body.mimetype).toBe('image/jpeg');
    expect(call?.body.fileName).toMatch(/\.jpg$/);
    // El menú viaja como pie de foto, no en un mensaje aparte: así el cliente
    // ve logo y opciones de una sola vez.
    expect(call?.body.caption).toContain('Bienvenido a Gambarte Bolivia');
    expect(call?.body.caption).toContain('1. 💸 Cotizar envío');
  });

  it('sin logo, la bienvenida sigue saliendo', async () => {
    // Un adorno que falte nunca debe dejar al bot mudo.
    const h = makeHarness({ welcomeImageBase64: undefined, useInteractiveButtons: false });
    await h.flow.process(textMsg('hola'));
    expect(h.posts.at(-1)?.route).toBe('sendText');
    expect(h.lastBody()).toContain('1. 💸 Cotizar envío');
  });

  it('nunca manda un título vacío en los botones', async () => {
    // Evolution antepone siempre `*{title}*` al cuerpo: con `''` el mensaje
    // entregado empieza por `**`, y sin la clave por `*undefined*`. Ambos
    // verificados contra la instancia real, así que ningún paso puede ir sin él.
    const h = makeHarness();
    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('1'));
    await h.flow.process(textMsg('3000'));
    await h.flow.process(buttonMsg(InteractionIds.QuoteContinue));
    await h.flow.process(textMsg('Juan'));
    await h.flow.process(textMsg('Pérez'));
    await h.flow.process(textMsg('María Soto'));

    const withButtons = h.posts.filter((p) => p.route === 'sendButtons');
    expect(withButtons.length).toBeGreaterThan(0);
    for (const post of withButtons) {
      expect(typeof post.body.title).toBe('string');
      expect(post.body.title.trim()).not.toBe('');
      expect(post.body.title).not.toContain('undefined');
    }
  });

  it('nunca usa sendList, roto en Evolution 2.3.8', async () => {
    const h = makeHarness();
    await h.flow.process(textMsg('hola'));
    await h.flow.process(textMsg('1'));
    await h.flow.process(textMsg('3000'));
    await h.flow.process(buttonMsg(InteractionIds.QuoteContinue));
    await h.flow.process(textMsg('Juan'));
    await h.flow.process(textMsg('Pérez'));
    await h.flow.process(textMsg('María Soto'));
    await h.flow.process(textMsg('1'));

    // En 2.3.8 `sendList` revienta por dentro con
    // "TypeError: this.isZero is not a function", incluso con un payload
    // mínimo. El flujo entero debe sostenerse con texto y botones.
    expect(h.posts.map((p) => p.route)).not.toContain('sendList');
    expect(new Set(h.posts.map((p) => p.route))).toEqual(
      new Set(['sendText', 'sendButtons']),
    );
  });

  it('normaliza el jid a sólo dígitos', () => {
    expect(EvolutionBotClient.toNumber('59170000001@s.whatsapp.net')).toBe('59170000001');
    expect(EvolutionBotClient.toNumber('+591 7000 0001')).toBe('59170000001');
  });
});
