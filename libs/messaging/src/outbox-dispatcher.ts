import { Job, Queue } from 'bullmq';
import { ReliableMessagingService } from './reliable-messaging';
export const OUTBOUND_QUEUE = 'outbound-messages';
export interface OutboundJob { notificationId: string; }
export class OutboxDispatcher {
  constructor(private readonly service: ReliableMessagingService, private readonly queue: Queue<OutboundJob>) {}
  async publish(): Promise<number> { const events = this.service.pendingOutbox(); for (const event of events) { await this.queue.add('dispatch', { notificationId: event.notificationId }, { jobId: event.id, attempts: 5, backoff: { type: 'exponential', delay: 1000 }, removeOnComplete: 1000, removeOnFail: 5000 }); this.service.markOutboxProcessed(event.id); } return events.length; }
}
export type DispatchJob = Job<OutboundJob>;
