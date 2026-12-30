import { Logger, Module } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { PrismaService } from '../prisma.service';
import { BotWebhookController } from './bot-webhook.controller';
import {
  BotInboxGuard,
  PrismaConversationStateStore,
  PrismaRemittanceLeadStore,
} from './conversation-state.store';
import { BOT_CONFIG, BOT_FLOW } from './bot.tokens';
import { loadBotConfig } from '../../../../libs/bot/src/bot-config';
import {
  ConversationFlowService,
  type BotLogger,
} from '../../../../libs/bot/src/conversation-flow.service';
import { EvolutionBotClient, type ButtonDialect } from '../../../../libs/bot/src/evolution-bot-client';
import { GambarteQuoteClient } from '../../../../libs/integrations/src/gambarte-quote.client';

/**
 * Módulo del bot conversacional de remesas.
 *
 * Diseñado para ser inerte: si falta cualquier credencial propia del bot, o si
 * `BOT_ENABLED` no está en `true`, el flujo no se construye y el webhook contesta
 * sin hacer nada. Ninguna variable de entorno de este módulo pasa por el esquema
 * Joi de `AppModule`, así que su ausencia nunca impide que la API arranque.
 */
@Module({
  controllers: [BotWebhookController],
  providers: [
    PrismaService,
    PrismaConversationStateStore,
    PrismaRemittanceLeadStore,
    BotInboxGuard,
    {
      provide: BOT_CONFIG,
      useFactory: () => loadBotConfig(),
    },
    {
      provide: BOT_FLOW,
      inject: [BOT_CONFIG, PrismaConversationStateStore, PrismaRemittanceLeadStore],
      useFactory: (
        config: ReturnType<typeof loadBotConfig>,
        states: PrismaConversationStateStore,
        leads: PrismaRemittanceLeadStore,
      ): ConversationFlowService | null => {
        const logger = new Logger('BotFlow');
        if (!config.enabled) {
          logger.log('Bot de remesas deshabilitado (BOT_ENABLED != true).');
          return null;
        }

        // La instancia del bot NO cae por defecto a EVOLUTION_INSTANCE: esa es la
        // de producción y el bot respondería desde el número equivocado.
        const instance = process.env.BOT_EVOLUTION_INSTANCE ?? '';
        const baseUrl = process.env.BOT_EVOLUTION_BASE_URL ?? process.env.EVOLUTION_BASE_URL ?? '';
        const apiKey = process.env.BOT_EVOLUTION_API_KEY ?? process.env.EVOLUTION_API_KEY ?? '';
        const webhookToken = process.env.BOT_WEBHOOK_TOKEN ?? '';

        const missing: string[] = [];
        if (!instance) missing.push('BOT_EVOLUTION_INSTANCE');
        if (!baseUrl) missing.push('BOT_EVOLUTION_BASE_URL');
        if (!apiKey) missing.push('BOT_EVOLUTION_API_KEY');
        if (webhookToken.length < 16) missing.push('BOT_WEBHOOK_TOKEN (mínimo 16 caracteres)');
        if (!process.env.GAMBARTE_API_BASE_URL) missing.push('GAMBARTE_API_BASE_URL');
        if (!process.env.GAMBARTE_HERMES_SERVICE_KEY) missing.push('GAMBARTE_HERMES_SERVICE_KEY');
        if (!process.env.GAMBARTE_HERMES_JWT_SECRET) missing.push('GAMBARTE_HERMES_JWT_SECRET');

        if (missing.length > 0) {
          logger.warn(`Bot habilitado pero sin configurar; queda inactivo. Falta: ${missing.join(', ')}`);
          return null;
        }

        const wa = new EvolutionBotClient(
          baseUrl,
          apiKey,
          instance,
          (process.env.BOT_BUTTON_DIALECT as ButtonDialect | undefined) ?? 'native',
        );

        const quotes = new GambarteQuoteClient(
          process.env.GAMBARTE_API_BASE_URL ?? '',
          process.env.GAMBARTE_HERMES_SERVICE_KEY ?? '',
          process.env.GAMBARTE_HERMES_JWT_SECRET ?? '',
          process.env.GAMBARTE_HERMES_JWT_ISSUER ?? 'hermes-hub',
        );

        // El texto va primero: pasar un objeto como primer argumento hace que
        // pino lo tome como campos a fusionar y deja `msg` vacío, que es como
        // salían antes las líneas de [BotFlow].
        const fmt = (message: string, context?: Record<string, unknown>): string =>
          context && Object.keys(context).length > 0 ? `${message} ${JSON.stringify(context)}` : message;

        const botLogger: BotLogger = {
          info: (message, context) => logger.log(fmt(message, context)),
          warn: (message, context) => logger.warn(fmt(message, context)),
          error: (message, context) => logger.error(fmt(message, context)),
        };

        // El logo de la bienvenida se lee una sola vez al arrancar. Si falta, el
        // bot sigue funcionando sin imagen: un adorno nunca debe impedir que
        // responda.
        let welcomeImageBase64: string | undefined;
        let welcomeImageMime: string | undefined;
        if (config.welcomeImagePath) {
          try {
            welcomeImageBase64 = readFileSync(
              resolve(process.cwd(), config.welcomeImagePath),
            ).toString('base64');
            // El mimetype sale de la extensión: anunciar un JPEG como PNG
            // confunde al cliente de WhatsApp.
            const ext = extname(config.welcomeImagePath).toLowerCase();
            welcomeImageMime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'image/png';
          } catch {
            logger.warn(
              `No se pudo leer el logo de bienvenida (${config.welcomeImagePath}); se enviará sin imagen.`,
            );
          }
        }

        logger.log(`Bot de remesas activo sobre la instancia Evolution "${instance}".`);
        return new ConversationFlowService(
          states,
          leads,
          quotes,
          wa,
          { ...config, welcomeImageBase64, welcomeImageMime },
          botLogger,
        );
      },
    },
  ],
})
export class BotModule {}
