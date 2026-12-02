export type ProviderCode = 'evolution' | 'meta' | 'mock';
export type OutboundContent =
  | { kind: 'text'; body: string }
  | { kind: 'document'; url: string; filename: string; caption?: string; sourceId?: string; documentType?: string; templateVariables?: Record<string, string> }
  | { kind: 'image'; url: string; caption?: string }
  | { kind: 'template'; code: string; language: string; variables: Record<string, string> };

export interface ProviderCapabilities {
  text: boolean;
  documents: boolean;
  images: boolean;
  templates: boolean;
  deliveryStatuses: boolean;
  webhooks: boolean;
}
export interface OutboundMessage {
  notificationId: string;
  applicationCode: string;
  accountCode: string;
  recipient: string;
  content: OutboundContent;
  correlationId: string;
}
export interface ProviderSubmissionResult { providerMessageId: string; acceptedAt: Date; }
export interface NormalizedInboundEvent { provider: ProviderCode; externalId: string; type: 'message' | 'status'; occurredAt: Date; payload: unknown; }
export interface WhatsAppProvider {
  readonly providerCode: ProviderCode;
  getCapabilities(): ProviderCapabilities;
  sendMessage(request: OutboundMessage): Promise<ProviderSubmissionResult>;
  normalizeWebhook(payload: unknown): NormalizedInboundEvent[];
}
