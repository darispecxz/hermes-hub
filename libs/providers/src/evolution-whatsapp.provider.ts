import axios, { AxiosError, AxiosInstance } from 'axios';
import { NormalizedInboundEvent, OutboundMessage, ProviderCapabilities, ProviderSubmissionResult, WhatsAppProvider } from './whatsapp-provider';
export class EvolutionDeliveryError extends Error {
  constructor(readonly uncertain: boolean, readonly retryable: boolean, status: number | 'NETWORK', kind: string) {
    super(`EVOLUTION_HTTP_${status}_${kind.toUpperCase()}`);
    this.name = 'EvolutionDeliveryError';
  }
}
export class EvolutionWhatsAppProvider implements WhatsAppProvider {
  readonly providerCode = 'evolution' as const;
  private readonly client: AxiosInstance;
  constructor(private readonly baseUrl: string, private readonly apiKey: string, private readonly instance = '', private readonly outboundEnabled = false, client?: AxiosInstance) { this.client = client ?? axios.create({ baseURL: baseUrl, timeout: 15_000, headers: { apikey: apiKey } }); }
  getCapabilities(): ProviderCapabilities { return { text: true, documents: true, images: true, templates: false, deliveryStatuses: true, webhooks: true }; }
  async sendMessage(request: OutboundMessage): Promise<ProviderSubmissionResult> {
    if (!this.outboundEnabled) throw new Error('Outbound messaging is disabled');
    if (!this.instance) throw new Error('Evolution instance is not configured');
    const content = request.content;
    const route = content.kind === 'text' ? 'sendText' : 'sendMedia';
    const body = content.kind === 'text' ? { number: request.recipient, text: content.body }
      : content.kind === 'document' ? { number: request.recipient, mediatype: 'document', mimetype: 'application/pdf', caption: content.caption ?? '', media: content.url, fileName: content.filename }
      : content.kind === 'image' ? { number: request.recipient, mediatype: 'image', mimetype: 'image/png', caption: content.caption ?? '', media: content.url, fileName: 'reporte-gambarte.png' }
      : null;
    if (!body) throw new Error('Evolution does not support internal template codes');
    try {
      const response = await this.client.post(`/message/${route}/${encodeURIComponent(this.instance)}`, body);
      const id = response.data?.key?.id ?? response.data?.messageId;
      if (!id || typeof id !== 'string') throw new Error('Evolution accepted a message without an external identifier');
      return { providerMessageId: id, acceptedAt: new Date() };
    } catch (error) {
      if (error instanceof AxiosError) {
        const status = error.response?.status;
        // A timeout or 5xx may occur after Evolution has already submitted the message.
        // Never retry it automatically: the recipient could receive a duplicate.
        throw new EvolutionDeliveryError(status === undefined || status >= 500 || status === 408, status === 429, status ?? 'NETWORK', content.kind);
      }
      throw error;
    }
  }
  normalizeWebhook(payload: unknown): NormalizedInboundEvent[] { const event = payload as { data?: { key?: { id?: string } } }; const id = event.data?.key?.id; return id ? [{ provider: 'evolution', externalId: id, type: 'message', occurredAt: new Date(), payload }] : []; }
}
