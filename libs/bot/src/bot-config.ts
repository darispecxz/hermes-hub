/**
 * Parámetros de negocio del bot, configurables por variable de entorno.
 *
 * TODAS tienen default y NINGUNA es obligatoria: el esquema de validación Joi de
 * la API no se toca, así que si estas variables no existen en el `.env` de
 * producción la aplicación arranca igual y el bot simplemente queda apagado.
 */
export interface BotConfig {
  /** Interruptor maestro. Apagado por defecto. */
  enabled: boolean;

  // Límites de monto (BOB)
  minAmountBob: number;
  maxAmountBob: number;

  /** Minutos de inactividad tras los cuales la conversación se reinicia. */
  sessionTimeoutMinutes: number;

  /** Nombre de agencia que se muestra en el comprobante. */
  agencyLabel: string;
  companyName: string;

  // Parámetros fijos del corredor Bolivia -> Chile que se envían a cgrapi.
  /** 2 = BOB en el catálogo de monedas de cgrapi (3 = CLP). */
  idMoneda: number;
  idDestino: number;
  /** 4 = remesa. Fuera de [4, 16] cgrapi calcula comisión 0. */
  idOperacion: number;
  /** 0 = tarifa habitual (no preferencial). */
  tipoComision: number;
  /**
   * 1 = el monto que indica el cliente es el **total que paga** y la comisión
   * sale de ahí, así que el beneficiario recibe el neto. 0 = la comisión se
   * cobra aparte y el beneficiario recibe el monto completo.
   */
  incluirComision: number;
  targetCurrency: string;
  destinationLabel: string;

  /** Número de WhatsApp al que se deriva para hablar con una persona. */
  agentPhone: string;
  /** Nombre con el que se muestra ese número en la tarjeta de contacto. */
  agentContactName: string;

  /**
   * Se envían botones además del texto numerado. Por defecto **apagado**:
   * verificado contra Evolution 2.3.8 + Baileys que `sendButtons` devuelve 201
   * y Evolution guarda el mensaje, pero **WhatsApp nunca lo entrega**. Un
   * mensaje de texto al mismo número en el mismo segundo sí llega. Como el 201
   * no distingue, el flujo quedaba mudo sin un solo error en los logs.
   * Enciéndelo sólo si compruebas, en el teléfono, que llegan.
   */
  useInteractiveButtons: boolean;

  /**
   * Ruta del logo que encabeza la bienvenida, relativa a la raíz del proceso.
   * Vacío = sin imagen. Las imágenes **sí se entregan** en Baileys (a
   * diferencia de los botones), comprobado en un teléfono real.
   */
  welcomeImagePath: string;

  /**
   * El logo ya leído en base64. Lo rellena `BotModule` al arrancar, una sola
   * vez; si el archivo no existe queda vacío y la bienvenida va sin imagen.
   */
  welcomeImageBase64?: string;

  /** Mimetype del logo, derivado de su extensión por `BotModule`. */
  welcomeImageMime?: string;
}

const num = (value: string | undefined, fallback: number): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const bool = (value: string | undefined, fallback: boolean): boolean => {
  if (value === undefined || value === '') return fallback;
  return value === 'true' || value === '1';
};

export function loadBotConfig(env: NodeJS.ProcessEnv = process.env): BotConfig {
  return {
    enabled: bool(env.BOT_ENABLED, false),
    minAmountBob: num(env.BOT_MIN_AMOUNT_BOB, 50),
    maxAmountBob: num(env.BOT_MAX_AMOUNT_BOB, 5000),
    sessionTimeoutMinutes: num(env.BOT_SESSION_TIMEOUT_MINUTES, 30),
    agencyLabel: env.BOT_AGENCY_LABEL ?? 'AGENCIA WHATSAPP',
    companyName: env.BOT_COMPANY_NAME ?? 'GIROS Y REMESAS DE DINERO GAMBARTE BOLIVIA S.R.L.',
    idMoneda: num(env.BOT_ID_MONEDA, 2),
    idDestino: num(env.BOT_ID_DESTINO, 1),
    idOperacion: num(env.BOT_ID_OPERACION, 4),
    tipoComision: Number(env.BOT_TIPO_COMISION ?? 0) || 0,
    // 1 por defecto: el monto que dice el cliente es lo que paga en total y la
    // comisión ya va dentro, que es como se cotiza en el mostrador.
    incluirComision: env.BOT_INCLUIR_COMISION === '0' ? 0 : 1,
    targetCurrency: env.BOT_TARGET_CURRENCY ?? 'CLP',
    destinationLabel: env.BOT_DESTINATION_LABEL ?? 'CHILE',
    agentPhone: env.BOT_AGENT_PHONE ?? '+591 68355517',
    agentContactName: env.BOT_AGENT_CONTACT_NAME ?? 'Gambarte — Atención al cliente',
    useInteractiveButtons: bool(env.BOT_INTERACTIVE_BUTTONS, false),
    welcomeImagePath: env.BOT_WELCOME_IMAGE ?? 'assets/bot-bienvenida.jpg',
  };
}
