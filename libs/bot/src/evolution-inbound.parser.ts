/**
 * Normaliza el webhook `messages.upsert` de Evolution API (conector Baileys).
 *
 * `EvolutionWhatsAppProvider.normalizeWebhook` sólo extrae `data.key.id`, que
 * alcanza para deduplicar acuses pero no para conversar: no trae remitente, ni
 * texto, ni la opción elegida. Este parser cubre eso sin tocar aquel archivo.
 */

export interface BotInboundMessage {
  /** Sólo dígitos, listo para responder. */
  from: string;
  /** `remoteJid` crudo, p. ej. `5917xxxxxxx@s.whatsapp.net`. */
  chatId: string;
  /** Id del mensaje en WhatsApp; se usa para deduplicar reintentos. */
  externalId: string;
  profileName?: string;
  kind: 'text' | 'button' | 'list' | 'other';
  text?: string;
  /** Id del botón o fila de lista que eligió el usuario. */
  interactiveId?: string;
  interactiveTitle?: string;
  /** Eco de nuestro propio mensaje saliente: hay que ignorarlo. */
  fromMe: boolean;
  /** `true` para grupos y difusiones, que el bot no atiende. */
  isGroup: boolean;
  occurredAt: Date;
}

interface EvolutionEnvelope {
  event?: string;
  data?: EvolutionMessageData | EvolutionMessageData[];
}

interface EvolutionMessageData {
  key?: { remoteJid?: string; fromMe?: boolean; id?: string };
  pushName?: string;
  messageTimestamp?: number | string;
  message?: Record<string, unknown>;
}

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' && value.length > 0 ? value : undefined;

/**
 * Extrae los mensajes de usuario de un payload de Evolution.
 * Devuelve `[]` para eventos que no son mensajes entrantes (acuses, presencia,
 * conexión), para los ecos propios y para grupos.
 */
export function parseEvolutionInbound(payload: unknown): BotInboundMessage[] {
  const envelope = payload as EvolutionEnvelope | undefined;
  if (!envelope) return [];

  // Sólo mensajes nuevos. `messages.update`/`send.message` son acuses de estado.
  if (envelope.event && !['messages.upsert', 'MESSAGES_UPSERT'].includes(envelope.event)) {
    return [];
  }

  const items = Array.isArray(envelope.data)
    ? envelope.data
    : envelope.data
      ? [envelope.data]
      : [];

  return items
    .map((item) => parseOne(item))
    .filter((message): message is BotInboundMessage => message !== undefined);
}

function parseOne(data: EvolutionMessageData): BotInboundMessage | undefined {
  const chatId = asString(data.key?.remoteJid);
  const externalId = asString(data.key?.id);
  if (!chatId || !externalId) return undefined;

  const fromMe = data.key?.fromMe === true;
  const isGroup = chatId.endsWith('@g.us') || chatId.endsWith('@broadcast');
  const from = chatId.split('@')[0]?.replace(/\D/g, '') ?? '';
  if (!from) return undefined;

  const timestamp = Number(data.messageTimestamp);
  const occurredAt = Number.isFinite(timestamp) && timestamp > 0
    ? new Date(timestamp * 1000)
    : new Date();

  const base = {
    from,
    chatId,
    externalId,
    profileName: asString(data.pushName),
    fromMe,
    isGroup,
    occurredAt,
  };

  const message = asRecord(data.message);
  if (!message) return { ...base, kind: 'other' };

  // --- Texto plano ---
  const conversation = asString(message.conversation);
  if (conversation) return { ...base, kind: 'text', text: conversation };

  const extended = asRecord(message.extendedTextMessage);
  const extendedText = asString(extended?.text);
  if (extendedText) return { ...base, kind: 'text', text: extendedText };

  // --- Respuesta a botones de respuesta rápida ---
  const buttonsResponse = asRecord(message.buttonsResponseMessage);
  if (buttonsResponse) {
    return {
      ...base,
      kind: 'button',
      interactiveId: asString(buttonsResponse.selectedButtonId),
      interactiveTitle: asString(buttonsResponse.selectedDisplayText),
    };
  }

  // --- Respuesta a botón de plantilla ---
  const templateResponse = asRecord(message.templateButtonReplyMessage);
  if (templateResponse) {
    return {
      ...base,
      kind: 'button',
      interactiveId: asString(templateResponse.selectedId),
      interactiveTitle: asString(templateResponse.selectedDisplayText),
    };
  }

  // --- Selección en lista interactiva ---
  const listResponse = asRecord(message.listResponseMessage);
  if (listResponse) {
    const single = asRecord(listResponse.singleSelectReply);
    return {
      ...base,
      kind: 'list',
      interactiveId: asString(single?.selectedRowId),
      interactiveTitle: asString(listResponse.title),
    };
  }

  // --- Botones "native flow" (los que usa Evolution 2.4 con nodos de negocio) ---
  const interactive = asRecord(message.interactiveResponseMessage);
  const nativeFlow = asRecord(interactive?.nativeFlowResponseMessage);
  const paramsJson = asString(nativeFlow?.paramsJson);
  if (paramsJson) {
    try {
      const params = asRecord(JSON.parse(paramsJson));
      const id = asString(params?.id) ?? asString(params?.selectedId);
      if (id) {
        return {
          ...base,
          kind: 'button',
          interactiveId: id,
          interactiveTitle: asString(params?.display_text),
        };
      }
    } catch {
      // paramsJson malformado: se trata como mensaje no reconocido.
    }
  }

  return { ...base, kind: 'other' };
}
