import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { IsIn, IsNotEmpty, IsObject, IsOptional, IsString, Matches } from 'class-validator';
import { ReliableMessagingService, StoredNotification } from '../../../../libs/messaging/src/reliable-messaging';
import { renderDocumentMessage } from '../../../../libs/messaging/src/document-message-templates';
import { PrismaService } from '../prisma.service';
import { OutboundContent } from '../../../../libs/providers/src/whatsapp-provider';

export class CreateDocumentDeliveryDto {
  @IsString() @IsNotEmpty() applicationCode!: string;
  @IsString() @IsNotEmpty() accountCode!: string;
  @IsString() @Matches(/^\+?[1-9]\d{7,14}$/) recipient!: string;
  @IsString() @IsIn(['CHANGE_INVOICE', 'REMITTANCE_RECEIPT', 'REMITTANCE_INVOICE', 'REMITTANCE_PAYMENT_RECEIPT', 'NATIONAL_TRANSFER_RECEIPT', 'NATIONAL_TRANSFER_PAYMENT_RECEIPT']) documentType!: string;
  @IsString() @Matches(/^\d+$/) documentId!: string;
  @IsString() @IsNotEmpty() filename!: string;
  @IsString() @IsNotEmpty() idempotencyKey!: string;
  @IsOptional() @IsObject() templateVariables?: Record<string, string>;
}
@Injectable()
export class DocumentDeliveryService {
  private readonly reliable = new ReliableMessagingService();
  constructor(private readonly prisma: PrismaService) {}
  async create(dto: CreateDocumentDeliveryDto): Promise<StoredNotification> {
    const app = await this.prisma.application.upsert({ where: { code: dto.applicationCode }, create: { code: dto.applicationCode, name: dto.applicationCode }, update: {} });
    const templateVariables = dto.templateVariables ?? {};
    let caption: string;
    try {
      caption = renderDocumentMessage(dto.documentType, templateVariables);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Invalid message template');
    }
    const content: OutboundContent = {
      kind: 'document',
      url: '',
      sourceId: dto.documentId,
      documentType: dto.documentType,
      templateVariables,
      filename: dto.filename,
      caption,
    };
    const stored = await this.prisma.$transaction(async (tx) => {
      const notification = await tx.notification.upsert({ where: { applicationId_idempotencyKey: { applicationId: app.id, idempotencyKey: dto.idempotencyKey } }, create: { applicationId: app.id, idempotencyKey: dto.idempotencyKey, recipient: dto.recipient, accountCode: dto.accountCode, correlationId: dto.idempotencyKey, content, status: 'PENDING' }, update: {} });
      await tx.outboxEvent.upsert({ where: { notificationId: notification.id }, create: { notificationId: notification.id, type: 'DOCUMENT_DELIVERY_REQUESTED', payload: { notificationId: notification.id } }, update: {} });
      return notification;
    });
    const item = this.reliable.create({ applicationCode: dto.applicationCode, accountCode: dto.accountCode, recipient: dto.recipient, correlationId: dto.idempotencyKey, idempotencyKey: dto.idempotencyKey, content });
    return { ...item, id: stored.id, status: stored.status as StoredNotification['status'] };
  }
  async get(id: string): Promise<StoredNotification> {
    const item = await this.prisma.notification.findUnique({ where: { id } });
    if (!item) throw new NotFoundException('Document delivery was not found');
    const outbox = await this.prisma.outboxEvent.findUnique({ where: { notificationId: id } });
    return {
      id: item.id,
      request: { applicationCode: '', accountCode: item.accountCode, recipient: item.recipient, content: item.content as StoredNotification['request']['content'], correlationId: item.correlationId, idempotencyKey: item.idempotencyKey },
      status: item.status as StoredNotification['status'],
      attempts: outbox?.attempts ?? 0,
    };
  }
}
