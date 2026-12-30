import axios, { AxiosInstance, isAxiosError } from 'axios';

/**
 * Cliente HTTP del bot hacia Evolution API.
 *
 * Deliberadamente NO reutiliza `EvolutionWhatsAppProvider` ni `OutboundContent`:
 * esos están en el camino de salida de producción (entrega de documentos y
 * reportes) y no admiten botones ni listas. Duplicar ~80 líneas de HTTP es el
 * precio de no modificar código que ya funciona.
 *
 * Los envíos del bot son síncronos y ordenados a propósito: una respuesta de
 * conversación no puede pasar por el outbox/BullMQ, donde podría reordenarse
 * respecto al turno al que contesta.
 */

export interface BotReplyButton {
  id: string;
  title: string;
}

/**
 * Forma del payload de botones. Las builds de Evolution v2 no coinciden entre sí:
 *  - `native`  (v2.3+ / v2.4): buttons: [{ type: 'reply', displayText, id }]
 *  - `legacy`  (builds previas): buttons: [{ buttonId, buttonText: { displayText } }]
 * Configurable porque sólo el Swagger de tu propia instancia dice cuál acepta.
 */
export type ButtonDialect = 'native' | 'legacy';

export class EvolutionBotClient {
  private readonly http: AxiosInstance;

  constructor(
    baseUrl: string,
    apiKey: string,
    private readonly instance: string,
    private readonly dialect: ButtonDialect = 'native',
    http?: AxiosInstance,
  ) {
    this.http =
      http ??
      axios.create({
        baseURL: baseUrl,
        timeout: Number(process.env.BOT_EVOLUTION_TIMEOUT_MS ?? 15_000),
        headers: { apikey: apiKey },
      });
  }

  /** `5917xxxxxxx@s.whatsapp.net` -> `5917xxxxxxx`. Evolution espera sólo dígitos. */
  static toNumber(chatIdOrPhone: string): string {
    return chatIdOrPhone.split('@')[0]?.replace(/\D/g, '') ?? '';
  }

  async sendText(to: string, body: string): Promise<string | undefined> {
    return this.post('sendText', { number: EvolutionBotClient.toNumber(to), text: body });
  }

  /**
   * Envía botones de respuesta rápida (máx. 3).
   *
   * Si la llamada falla, cae a texto plano para que el turno no se pierda. Lo que
   * NO puede resolver es el caso en que Evolution responde 201 y WhatsApp descarta
   * el mensaje en silencio: para eso el cuerpo ya lleva las opciones numeradas y
   * el flujo acepta la respuesta escrita.
   */
  async sendButtons(
    to: string,
    body: string,
    buttons: BotReplyButton[],
    options: { footer?: string; title?: string; textFallback?: string } = {},
  ): Promise<string | undefined> {
    const number = EvolutionBotClient.toNumber(to);
    const payload =
      this.dialect === 'native'
        ? {
            number,
            // Evolution antepone siempre `*{title}*` al cuerpo: con `''`
            // entrega `**` y sin la clave entrega `*undefined*`. Verificado
            // contra la instancia real, así que nunca puede ir vacío.
            title: options.title?.trim() || 'Gambarte',
            description: body,
            footer: options.footer ?? '',
            buttons: buttons.slice(0, 3).map((button) => ({
              type: 'reply',
              displayText: button.title,
              id: button.id,
            })),
          }
        : {
            number,
            text: body,
            footerText: options.footer ?? '',
            buttons: buttons.slice(0, 3).map((button) => ({
              buttonId: button.id,
              buttonText: { displayText: button.title },
            })),
          };

    try {
      return await this.post('sendButtons', payload);
    } catch (error) {
      if (!isPayloadRejection(error)) throw error;
      this.warn('sendButtons', error);
      return this.sendText(to, options.textFallback ?? body);
    }
  }

  /**
   * Envía una imagen con pie de foto. A diferencia de los botones, las imágenes
   * **sí se entregan** en Baileys: verificado en un teléfono real. Si la
   * instancia rechaza el payload cae al pie como texto, para no perder el
   * mensaje por culpa del adorno.
   */
  async sendImage(
    to: string,
    base64: string,
    caption: string,
    options: { mimetype?: string; fileName?: string } = {},
  ): Promise<string | undefined> {
    const payload = {
      number: EvolutionBotClient.toNumber(to),
      mediatype: 'image',
      mimetype: options.mimetype ?? 'image/png',
      fileName: options.fileName ?? 'imagen.png',
      media: base64,
      caption,
    };

    try {
      return await this.post('sendMedia', payload);
    } catch (error) {
      if (!isPayloadRejection(error)) throw error;
      this.warn('sendMedia', error);
      return this.sendText(to, caption);
    }
  }

  /**
   * Envía un pin de ubicación. Verificado contra la instancia real: Evolution
   * 2.3.8 lo entrega (a diferencia de `sendButtons`, que devuelve 201 y no
   * llega nunca).
   *
   * `name` y `address` se muestran dentro del propio pin, así que no hace falta
   * un texto aparte describiendo el lugar. Si el payload fuera rechazado se cae
   * al texto que reciba, para no dejar a la persona sin respuesta.
   */
  async sendLocation(
    to: string,
    location: { name: string; address: string; latitude: number; longitude: number },
    textFallback: string,
  ): Promise<string | undefined> {
    const payload = {
      number: EvolutionBotClient.toNumber(to),
      name: location.name,
      address: location.address,
      latitude: location.latitude,
      longitude: location.longitude,
    };

    try {
      return await this.post('sendLocation', payload);
    } catch (error) {
      if (!isPayloadRejection(error)) throw error;
      this.warn('sendLocation', error);
      return this.sendText(to, textFallback);
    }
  }

  /**
   * Envía una tarjeta de contacto (vCard). Verificado contra la instancia real:
   * Evolution 2.3.8 la entrega y el teléfono ofrece abrir el chat con ese
   * número, que es justo lo que no da un número escrito en texto.
   *
   * El `wuid` es lo que hace la tarjeta pulsable: Evolution lo escribe como
   * `waid=` en el vCard y WhatsApp lo usa para enlazar la cuenta. Sin él queda
   * un contacto corriente, que sólo se puede guardar o llamar.
   */
  async sendContact(
    to: string,
    contact: { fullName: string; phone: string; organization?: string },
    textFallback: string,
  ): Promise<string | undefined> {
    const payload = {
      number: EvolutionBotClient.toNumber(to),
      contact: [
        {
          fullName: contact.fullName,
          wuid: EvolutionBotClient.toNumber(contact.phone),
          phoneNumber: contact.phone,
          ...(contact.organization ? { organization: contact.organization } : {}),
        },
      ],
    };

    try {
      return await this.post('sendContact', payload);
    } catch (error) {
      if (!isPayloadRejection(error)) throw error;
      this.warn('sendContact', error);
      return this.sendText(to, textFallback);
    }
  }

  // No hay `sendList`: ningún paso del flujo usa listas, y en Evolution 2.3.8
  // `sendList` revienta por dentro (`TypeError: this.isZero is not a function`)
  // incluso con un payload mínimo. El detalle está en docs/bot-remesas.md por si
  // alguna versión futura las arregla.

  private async post(route: string, body: unknown): Promise<string | undefined> {
    if (!this.instance) throw new Error('BOT_EVOLUTION_INSTANCE is not configured');
    const response = await this.http.post(
      `/message/${route}/${encodeURIComponent(this.instance)}`,
      body,
    );
    const id = response.data?.key?.id ?? response.data?.messageId;
    return typeof id === 'string' ? id : undefined;
  }

  private warn(route: string, error: unknown): void {
    const detail = isAxiosError(error)
      ? `${error.response?.status ?? 'NETWORK'} ${JSON.stringify(error.response?.data ?? {})}`
      : String(error);
    // eslint-disable-next-line no-console
    console.warn(`[bot] Evolution ${route} falló (${detail}); se envía texto plano.`);
  }
}

/**
 * ¿El error significa "este payload no me sirve" (4xx) y no "no te puedo
 * atender" (timeout, red, 5xx)?
 *
 * Sólo en el primer caso tiene sentido reintentar en texto plano: si Evolution
 * está caído o inalcanzable, el reintento vuelve a agotar el timeout y duplica
 * la espera del usuario sin ninguna posibilidad de éxito.
 */
function isPayloadRejection(error: unknown): boolean {
  if (!isAxiosError(error)) return false;
  const status = error.response?.status;
  return status !== undefined && status >= 400 && status < 500;
}
