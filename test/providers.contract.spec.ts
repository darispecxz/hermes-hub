import { EvolutionWhatsAppProvider } from '../libs/providers/src/evolution-whatsapp.provider';
import { MetaWhatsAppProvider } from '../libs/providers/src/meta-whatsapp.provider';
import { MockWhatsAppProvider } from '../libs/providers/src/mock-whatsapp.provider';
import { WhatsAppProvider } from '../libs/providers/src/whatsapp-provider';

const providers: WhatsAppProvider[] = [new MockWhatsAppProvider(), new EvolutionWhatsAppProvider('', ''), new MetaWhatsAppProvider()];
describe('WhatsApp provider contract', () => {
  it.each(providers)('%s declares text and webhook capability', (provider) => {
    expect(provider.getCapabilities().text).toBe(true);
    expect(provider.getCapabilities().webhooks).toBe(true);
  });
  it('mock accepts messages and produces a provider id', async () => {
    const result = await new MockWhatsAppProvider().sendMessage({ notificationId: 'n', applicationCode: 'gambarte', accountCode: 'test', recipient: '59170000001', content: { kind: 'text', body: 'test' }, correlationId: 'c' });
    expect(result.providerMessageId).toMatch(/^mock-/);
  });
});
