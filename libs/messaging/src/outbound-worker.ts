import { DispatchJob } from './outbox-dispatcher';
import { ReliableMessagingService } from './reliable-messaging';
import { WhatsAppProvider } from '../../providers/src/whatsapp-provider';
export class OutboundWorker {
  constructor(private readonly service: ReliableMessagingService, private readonly resolveProvider: (application: string, account: string) => WhatsAppProvider) {}
  async process(job: DispatchJob): Promise<void> { const item = this.service.get(job.data.notificationId); await this.service.dispatch(item.id, this.resolveProvider(item.request.applicationCode, item.request.accountCode)); }
}
