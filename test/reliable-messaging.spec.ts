import { MockWhatsAppProvider } from '../libs/providers/src/mock-whatsapp.provider';
import { ReliableMessagingService } from '../libs/messaging/src/reliable-messaging';

const request = { applicationCode: 'gambarte', accountCode: 'uat', recipient: '59170000001', content: { kind: 'text' as const, body: 'hola' }, correlationId: 'c', idempotencyKey: 'request-1' };
describe('reliable messaging', () => {
  it('uses application-scoped idempotency and creates one outbox event', () => { const service = new ReliableMessagingService(); const first = service.create(request); const again = service.create(request); expect(again.id).toBe(first.id); expect(service.pendingOutbox()).toHaveLength(1); });
  it('accepts each inbox event only once', () => { const service = new ReliableMessagingService(); expect(service.acceptWebhook({ provider: 'mock', externalId: 'evt-1', receivedAt: new Date() })).toBe(true); expect(service.acceptWebhook({ provider: 'mock', externalId: 'evt-1', receivedAt: new Date() })).toBe(false); });
  it('audits attempts and sends through an adapter', async () => { const service = new ReliableMessagingService(); const notification = service.create(request); await service.dispatch(notification.id, new MockWhatsAppProvider()); expect(service.get(notification.id)).toMatchObject({ status: 'SENT', attempts: 1 }); });
  it('records failed attempts without losing the notification', async () => { const service = new ReliableMessagingService(); const notification = service.create({ ...request, idempotencyKey: 'failure', recipient: '59170000000' }); await expect(service.dispatch(notification.id, new MockWhatsAppProvider())).rejects.toThrow('MOCK_PERMANENT_ERROR'); expect(service.get(notification.id)).toMatchObject({ status: 'FAILED', attempts: 1 }); });
});
