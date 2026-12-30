import { Body, Controller, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { BotInboxGuard } from './conversation-state.store';
import { BOT_CONFIG, BOT_FLOW } from './bot.tokens';
import type { BotConfig } from '../../../../libs/bot/src/bot-config';
import type { ConversationFlowService } from '../../../../libs/bot/src/conversation-flow.service';
import { parseEvolutionInbound } from '../../../../libs/bot/src/evolution-inbound.parser';

/**
 * Webhook entrante del bot de WhatsApp (Evolution API).
 *
 * A diferencia de Meta, Evolution NO firma sus webhooks: no hay equivalente de
 * `X-Hub-Signature-256`. La autenticación es un token secreto en la ruta,
 * comparado en tiempo constante.
 *
 * Siempre responde 200: Evolution reintenta ante un error y eso duplicaría pasos
 * de la conversación. Los fallos se registran y se contienen aquí.
 */
@Controller('bot/whatsapp')
export class BotWebhookController {
  constructor(
    @Inject(BOT_FLOW) private readonly flow: ConversationFlowService | null,
    @Inject(BOT_CONFIG) private readonly config: BotConfig,
    private readonly inbox: BotInboxGuard,
    @InjectPinoLogger(BotWebhookController.name) private readonly logger: PinoLogger,
  ) {}

  @Post(':token')
  @HttpCode(200)
  async receive(@Param('token') token: string, @Body() payload: unknown): Promise<{ ok: boolean }> {
    if (!this.config.enabled || !this.flow) {
      return { ok: false };
    }
    if (!isAuthorized(token)) {
      this.logger.warn('Webhook del bot con token inválido.');
      return { ok: false };
    }

    let messages: ReturnType<typeof parseEvolutionInbound>;
    try {
      messages = parseEvolutionInbound(payload);
    } catch (error) {
      this.logger.error({ err: error }, 'No se pudo interpretar el webhook del bot.');
      return { ok: true };
    }

    for (const message of messages) {
      if (message.fromMe || message.isGroup) continue;
      try {
        const fresh = await this.inbox.markSeen(message.externalId, message.from);
        if (!fresh) {
          this.logger.debug({ externalId: message.externalId }, 'Mensaje entrante duplicado; se ignora.');
          continue;
        }
        try {
          await this.flow.process(message);
        } catch (error) {
          // El turno falló a medias: suelta la marca para que el reintento de
          // Evolution pueda volver a procesarlo en vez de descartarlo.
          await this.inbox.release(message.externalId).catch(() => undefined);
          throw error;
        }
      } catch (error) {
        this.logger.error(
          { err: error, from: message.from, externalId: message.externalId },
          'Error procesando un mensaje entrante del bot.',
        );
      }
    }

    return { ok: true };
  }
}

function isAuthorized(token: string): boolean {
  const expected = process.env.BOT_WEBHOOK_TOKEN ?? '';
  if (expected.length < 16 || token.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(token), Buffer.from(expected));
}
