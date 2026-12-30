import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { parseContext } from '../../../../libs/bot/src/conversation-context';
import { ConversationStep } from '../../../../libs/bot/src/conversation-step';
import type {
  ConversationRecord,
  ConversationStateStore,
  RemittanceLeadInput,
  RemittanceLeadStore,
} from '../../../../libs/bot/src/conversation-flow.service';

/** Persistencia del estado conversacional sobre la tabla ConversationState. */
@Injectable()
export class PrismaConversationStateStore implements ConversationStateStore {
  constructor(private readonly prisma: PrismaService) {}

  async get(phone: string): Promise<ConversationRecord | null> {
    const row = await this.prisma.conversationState.findUnique({ where: { phone } });
    if (!row) return null;
    return {
      phone: row.phone,
      step: row.step as ConversationStep,
      data: parseContext(row.data),
      lastActivityAt: row.lastActivityAt,
    };
  }

  async save(record: ConversationRecord): Promise<void> {
    const data = record.data as unknown as Prisma.InputJsonValue;
    await this.prisma.conversationState.upsert({
      where: { phone: record.phone },
      create: {
        phone: record.phone,
        step: record.step,
        data,
        lastActivityAt: record.lastActivityAt,
      },
      update: {
        step: record.step,
        data,
        lastActivityAt: record.lastActivityAt,
      },
    });
  }
}

/** Registro de operaciones confirmadas pendientes de un agente. */
@Injectable()
export class PrismaRemittanceLeadStore implements RemittanceLeadStore {
  constructor(private readonly prisma: PrismaService) {}

  async create(lead: RemittanceLeadInput): Promise<string> {
    const row = await this.prisma.remittanceLead.create({
      data: {
        phone: lead.phone,
        quoteCode: lead.quoteCode ?? null,
        senderFirstNames: lead.senderFirstNames,
        senderLastNames: lead.senderLastNames,
        beneficiaryName: lead.beneficiaryName,
        amountBob: lead.amountBob ?? null,
        totalBob: lead.totalBob ?? null,
      },
      select: { id: true },
    });
    return row.id;
  }
}

/**
 * Deduplicación de mensajes entrantes. Evolution puede reintentar un webhook;
 * sin esto el usuario vería el mismo paso dos veces.
 */
@Injectable()
export class BotInboxGuard {
  constructor(private readonly prisma: PrismaService) {}

  /** `true` la primera vez que se ve el mensaje, `false` si ya fue procesado. */
  async markSeen(externalId: string, phone: string): Promise<boolean> {
    try {
      await this.prisma.botInboxEvent.create({ data: { externalId, phone } });
      return true;
    } catch (error) {
      // P2002 = violación de unicidad: el mensaje ya estaba registrado.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return false;
      }
      throw error;
    }
  }

  /**
   * Suelta la marca cuando el turno falló a medias.
   *
   * Sin esto, un fallo al responder (Evolution caído, por ejemplo) dejaba la
   * conversación muerta: el estado no avanzaba porque el envío reventó, pero el
   * mensaje ya constaba como procesado, así que el reintento de Evolution se
   * descartaba por duplicado y el usuario no volvía a recibir nada.
   */
  async release(externalId: string): Promise<void> {
    await this.prisma.botInboxEvent.deleteMany({ where: { externalId } });
  }
}
