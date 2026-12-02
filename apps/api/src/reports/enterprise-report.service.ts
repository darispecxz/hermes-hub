import { BadRequestException, Injectable } from '@nestjs/common';
import { IsNotEmpty, IsNumber, IsOptional, IsString, Matches, Min } from 'class-validator';
import { PrismaService } from '../prisma.service';
import { GambarteReportClient } from '../../../../libs/integrations/src/gambarte-report.client';
import { renderClosureSummaryCard, renderClosureExceptionCard, renderRankingCard, renderRedistributionCard } from '../../../../libs/messaging/src/report-card.renderer';
import { renderDailyProfitPdf } from '../../../../libs/messaging/src/daily-profit-pdf.renderer';

export const ENTERPRISE_REPORT_CODES = ['CASH_CLOSURES', 'DAILY_PROFIT', 'CASHIER_RANKING', 'REDISTRIBUTION'] as const;
export type EnterpriseReportCode = (typeof ENTERPRISE_REPORT_CODES)[number];
export class DispatchEnterpriseReportDto {
  @IsString() @IsNotEmpty() applicationCode!: string;
  @IsString() @IsNotEmpty() accountCode!: string;
  @IsString() @Matches(/^\+?[1-9]\d{7,14}$/) recipient!: string;
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) date?: string;
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) ini?: string;
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) fin?: string;
  @IsOptional() @IsNumber() @Min(0) holgura?: number;
  @IsOptional() @IsString() @IsNotEmpty() idempotencyKey?: string;
}
export interface QueuedReport { id: string; status: string; kind: 'summary' | 'exception'; }
@Injectable()
export class EnterpriseReportService {
  private readonly client: GambarteReportClient;
  constructor(private readonly prisma: PrismaService) {
    this.client = new GambarteReportClient(process.env.GAMBARTE_API_BASE_URL ?? '', process.env.GAMBARTE_HERMES_SERVICE_KEY ?? '', process.env.GAMBARTE_HERMES_JWT_SECRET ?? '', process.env.GAMBARTE_HERMES_JWT_ISSUER ?? 'hermes-hub');
  }
  async dispatch(code: EnterpriseReportCode, dto: DispatchEnterpriseReportDto): Promise<{ reportCode: EnterpriseReportCode; messages: QueuedReport[] }> {
    const date = dto.date ?? new Date().toISOString().slice(0, 10); const correlationId = dto.idempotencyKey ?? `${code}:${dto.recipient}:${dto.ini ?? date}:${dto.fin ?? date}`;
    const displayDate = date.split('-').reverse().join('/');
    if (code === 'DAILY_PROFIT') {
      const report = await this.client.dailyProfit(date, correlationId);
      return { reportCode: code, messages: [await this.queuePdf(dto, await renderDailyProfitPdf(report), `${correlationId}:summary`, `📈 Utilidad cambiaria por agencia · ${displayDate}. Informe completo en PDF.`)] };
    }
    if (code === 'CASH_CLOSURES') {
      const report = await this.client.cashClosures(date, dto.holgura ?? 1, correlationId);
      const messages: QueuedReport[] = [await this.queueImage(dto, await renderClosureSummaryCard(report), `${correlationId}:summary`, 'summary', `🏦 Cierre de cajas · ${displayDate}. Estado de las agencias y sus cajeros.`)];
      const groups = new Map<string, typeof report.cierres>();
      for (const row of report.cierres.filter(item => !item.conciliado && !item.sinCerrar)) {
        const key = `${row.agencia}|${row.login}|${row.numCaja}`;
        groups.set(key, [...(groups.get(key) ?? []), row]);
      }
      for (const [key, rows] of groups) messages.push(await this.queueImage(dto, await renderClosureExceptionCard(date, rows), `${correlationId}:exception:${key}`, 'exception', `⚠️ Diferencia de caja · ${displayDate}. ${rows[0]?.agencia} · ${rows[0]?.cajero || rows[0]?.login}. Requiere revisión.`));
      return { reportCode: code, messages };
    }
    if (code === 'CASHIER_RANKING') return { reportCode: code, messages: [await this.queueImage(dto, await renderRankingCard(await this.client.cashierRanking(date, correlationId)), `${correlationId}:summary`, 'summary', `🏆 Top 3 de cajeros por utilidad cambiaria · ${displayDate}.`)] };
    if (code === 'REDISTRIBUTION') {
      const ini = dto.ini ?? date, fin = dto.fin ?? date;
      if (ini > fin) throw new BadRequestException('ini cannot be after fin');
      return { reportCode: code, messages: [await this.queueImage(dto, await renderRedistributionCard(await this.client.redistribution(ini, fin, correlationId)), `${correlationId}:summary`, 'summary', `💱 Oportunidades de redistribución · ${ini.split('-').reverse().join('/')} al ${fin.split('-').reverse().join('/')}. Estimaciones para revisión.`)] };
    }
    throw new BadRequestException('Unsupported report code');
  }
  private async queueImage(dto: DispatchEnterpriseReportDto, image: string, idempotencyKey: string, kind: QueuedReport['kind'], caption: string): Promise<QueuedReport> {
    const app = await this.prisma.application.upsert({ where: { code: dto.applicationCode }, create: { code: dto.applicationCode, name: dto.applicationCode }, update: {} });
    const notification = await this.prisma.$transaction(async (tx) => { const notification = await tx.notification.upsert({ where: { applicationId_idempotencyKey: { applicationId: app.id, idempotencyKey } }, create: { applicationId: app.id, idempotencyKey, recipient: dto.recipient, accountCode: dto.accountCode, correlationId: idempotencyKey, content: { kind: 'image', url: image, caption }, status: 'PENDING' }, update: {} }); await tx.outboxEvent.upsert({ where: { notificationId: notification.id }, create: { notificationId: notification.id, type: 'ENTERPRISE_REPORT_REQUESTED', payload: { notificationId: notification.id } }, update: {} }); return notification; });
    return { id: notification.id, status: notification.status, kind };
  }
  private async queuePdf(dto: DispatchEnterpriseReportDto, base64: string, idempotencyKey: string, caption: string): Promise<QueuedReport> {
    const app = await this.prisma.application.upsert({ where: { code: dto.applicationCode }, create: { code: dto.applicationCode, name: dto.applicationCode }, update: {} });
    const notification = await this.prisma.$transaction(async (tx) => { const notification = await tx.notification.upsert({ where: { applicationId_idempotencyKey: { applicationId: app.id, idempotencyKey } }, create: { applicationId: app.id, idempotencyKey, recipient: dto.recipient, accountCode: dto.accountCode, correlationId: idempotencyKey, content: { kind: 'document', url: base64, filename: 'utilidad-cambiaria-diaria.pdf', caption }, status: 'PENDING' }, update: {} }); await tx.outboxEvent.upsert({ where: { notificationId: notification.id }, create: { notificationId: notification.id, type: 'ENTERPRISE_REPORT_REQUESTED', payload: { notificationId: notification.id } }, update: {} }); return notification; }); return { id: notification.id, status: notification.status, kind: 'summary' };
  }
}
