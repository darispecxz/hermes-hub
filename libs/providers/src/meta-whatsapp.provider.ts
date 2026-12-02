import { NormalizedInboundEvent, OutboundMessage, ProviderCapabilities, ProviderSubmissionResult, WhatsAppProvider } from './whatsapp-provider';
export class MetaWhatsAppProvider implements WhatsAppProvider {
  readonly providerCode = 'meta' as const;
  getCapabilities(): ProviderCapabilities { return { text: true, documents: true, images: true, templates: true, deliveryStatuses: true, webhooks: true }; }
  async sendMessage(_: OutboundMessage): Promise<ProviderSubmissionResult> { throw new Error('Meta provider is intentionally inactive until credentials are authorized'); }
  normalizeWebhook(payload: unknown): NormalizedInboundEvent[] { return []; }
}
