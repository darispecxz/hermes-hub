/**
 * Pasos del flujo conversacional del bot de remesas y los ids de las respuestas
 * interactivas. Los valores numéricos y los ids de botón se mantienen idénticos
 * al bot .NET original (Gambarte.Whatsapp) para que el historial sea comparable.
 *
 * Alcance actual: menú -> cotización -> datos de remitente/beneficiario -> resumen.
 * La creación de orden, el pago y el QR NO están aquí porque cgrapi todavía no
 * expone esos endpoints; el flujo termina derivando a un agente humano.
 */
export enum ConversationStep {
  Start = 0,
  MainMenu = 1,

  // Cotización. Se pregunta primero la moneda y después sólo el número: así el
  // cliente no tiene que decidir cómo escribirlo ("100 bs", "100 usd",
  // "100 dólares"...) y el bot no tiene que adivinarlo.
  QuoteAwaitingCurrency = 9,
  QuoteAwaitingAmount = 10,
  QuoteShowingResult = 11,

  // Datos del remitente
  SenderAwaitingFirstNames = 20,
  SenderAwaitingLastNames = 21,

  // Datos del beneficiario. En esta fase sólo se pide el nombre: ni banco
  // (era el 31) ni cuenta/RUT (era el 32). Los huecos se dejan a propósito:
  // así una conversación persistida en esos pasos no se reinterpreta como
  // otro distinto, cae al `default` del despacho y vuelve al menú.
  BeneficiaryAwaitingName = 30,

  // Confirmación
  ConfirmSummary = 40,

  // Agencias: se pregunta la ciudad antes de mandar el pin. Mandar las nueve
  // ubicaciones de golpe serían nueve mensajes seguidos; así van dos.
  AgenciesAwaitingCity = 50,

  // Derivación a agente humano
  AgentHandoff = 90,
}

/** Ids de botones y filas de lista. Deben coincidir con los que se envían. */
export const InteractionIds = {
  // Menú principal. `menu_envios` (consulta de envíos) se retiró: cgrapi no
  // expone endpoint de estado de orden, así que sólo podía derivar a un agente.
  MenuCotizar: 'menu_cotizar',
  MenuAgente: 'menu_agente',
  MenuAgencias: 'menu_agencias',

  // Elección de moneda antes de cotizar
  CurrencyBob: 'currency_bob',
  CurrencyClp: 'currency_clp',
  CurrencyUsd: 'currency_usd',

  // Resultado de cotización
  QuoteContinue: 'quote_continue',
  QuoteNew: 'quote_new',
  QuoteCancel: 'quote_cancel',

  // Confirmación del resumen
  ConfirmYes: 'confirm_yes',
  ConfirmEdit: 'confirm_edit',
} as const;

export type InteractionId = (typeof InteractionIds)[keyof typeof InteractionIds];

/**
 * Traduce una respuesta escrita ("1", "2", "3") al id de botón de ese paso.
 *
 * Existe porque en el conector Baileys los botones pueden ser aceptados por
 * Evolution (201) y aun así no llegar nunca al teléfono. Si eso pasa, el usuario
 * todavía puede responder con un número y el flujo no se rompe.
 *
 * A diferencia del bot .NET, el mapeo es POR PASO y no global: allí un "1" en
 * cualquier punto del flujo saltaba al menú principal y secuestraba la respuesta.
 */
export function resolveTypedChoice(step: ConversationStep, text: string): string | undefined {
  const choice = text.trim();
  const options = TYPED_CHOICES[step];
  if (!options) return undefined;
  return options[choice];
}

const TYPED_CHOICES: Partial<Record<ConversationStep, Record<string, string>>> = {
  [ConversationStep.MainMenu]: {
    '1': InteractionIds.MenuCotizar,
    '2': InteractionIds.MenuAgente,
    '3': InteractionIds.MenuAgencias,
  },
  [ConversationStep.QuoteAwaitingCurrency]: {
    '1': InteractionIds.CurrencyBob,
    '2': InteractionIds.CurrencyClp,
    '3': InteractionIds.CurrencyUsd,
  },
  [ConversationStep.QuoteShowingResult]: {
    '1': InteractionIds.QuoteContinue,
    '2': InteractionIds.QuoteNew,
    '3': InteractionIds.QuoteCancel,
  },
  [ConversationStep.ConfirmSummary]: {
    '1': InteractionIds.ConfirmYes,
    '2': InteractionIds.ConfirmEdit,
  },
};
