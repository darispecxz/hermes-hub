import { randomUUID } from 'node:crypto';
import { OutboundMessage, ProviderSubmissionResult, WhatsAppProvider } from '../../providers/src/whatsapp-provider';

export type DeliveryStatus = 'PENDING' | 'PROCESSING' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED' | 'UNKNOWN';
export interface NotificationRequest extends Omit<OutboundMessage, 'notificationId'> { idempotencyKey: string; }
export interface StoredNotification { id: string; request: NotificationRequest; status: DeliveryStatus; attempts: number; providerMessageId?: string; }
export interface OutboxRecord { id: string; notificationId: string; processedAt?: Date; }
export interface InboxRecord { provider: string; externalId: string; receivedAt: Date; }

export class ReliableMessagingService {
  private readonly notifications = new Map<string, StoredNotification>();
  private readonly idempotency = new Map<string, string>();
  private readonly outbox = new Map<string, OutboxRecord>();
  private readonly inbox = new Set<string>();

  create(request: NotificationRequest): StoredNotification {
    const key = `${request.applicationCode}:${request.idempotencyKey}`;
    const previousId = this.idempotency.get(key);
    if (previousId) return this.notifications.get(previousId)!;
    const item: StoredNotification = { id: randomUUID(), request, status: 'PENDING', attempts: 0 };
    this.notifications.set(item.id, item); this.idempotency.set(key, item.id);
    this.outbox.set(item.id, { id: randomUUID(), notificationId: item.id });
    return item;
  }
  pendingOutbox(): OutboxRecord[] { return [...this.outbox.values()].filter((event) => !event.processedAt); }
  markOutboxProcessed(id: string): void { const event = this.outbox.get(id); if (event) event.processedAt = new Date(); }
  acceptWebhook(record: InboxRecord): boolean { const key = `${record.provider}:${record.externalId}`; if (this.inbox.has(key)) return false; this.inbox.add(key); return true; }
  updateStatus(notificationId: string, status: DeliveryStatus): StoredNotification { const item = this.get(notificationId); item.status = status; return item; }
  async dispatch(notificationId: string, provider: WhatsAppProvider): Promise<ProviderSubmissionResult> {
    const item = this.get(notificationId); item.status = 'PROCESSING'; item.attempts += 1;
    try { const result = await provider.sendMessage({ ...item.request, notificationId: item.id }); item.providerMessageId = result.providerMessageId; item.status = 'SENT'; return result; }
    catch (error) { item.status = 'FAILED'; throw error; }
  }
  get(id: string): StoredNotification { const item = this.notifications.get(id); if (!item) throw new Error(`Notification ${id} was not found`); return item; }
}
