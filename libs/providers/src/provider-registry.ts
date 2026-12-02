import { ProviderCode, WhatsAppProvider } from './whatsapp-provider';
export interface ProviderRoute { applicationCode: string; accountCode: string; provider: ProviderCode; enabled: boolean; }
export class ProviderRegistry {
  constructor(private readonly providers: WhatsAppProvider[], private readonly routes: ProviderRoute[]) {}
  resolve(applicationCode: string, accountCode: string): WhatsAppProvider {
    const route = this.routes.find((item) => item.applicationCode === applicationCode && item.accountCode === accountCode && item.enabled);
    if (!route) throw new Error(`No enabled provider route for ${applicationCode}/${accountCode}`);
    const provider = this.providers.find((item) => item.providerCode === route.provider);
    if (!provider) throw new Error(`Provider ${route.provider} is not registered`);
    return provider;
  }
}
