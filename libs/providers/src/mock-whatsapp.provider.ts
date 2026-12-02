import { randomUUID } from 'node:crypto';
import { NormalizedInboundEvent, OutboundMessage, ProviderCapabilities, ProviderSubmissionResult, WhatsAppProvider } from './whatsapp-provider';
export class MockWhatsAppProvider implements WhatsAppProvider {
  readonly providerCode = 'mock' as const;
  getCapabilities(): ProviderCapabilities { return { text: true, documents: true, images: true, templates: true, deliveryStatuses: true, webhooks: true }; }
  async sendMessage(request: OutboundMessage): Promise<ProviderSubmissionResult> {
    if (request.recipient.endsWith('0000')) throw new Error('MOCK_PERMANENT_ERROR');
    return { providerMessageId: `mock-${randomUUID()}`, acceptedAt: new Date() };
  }
  normalizeWebhook(payload: unknown): NormalizedInboundEvent[] { const data = payload as { id?: string; type?: 'message' | 'status'; timestamp?: string }; return [{ provider: 'mock', externalId: data.id ?? randomUUID(), type: data.type ?? 'message', occurredAt: data.timestamp ? new Date(data.timestamp) : new Date(), payload }]; }
}
