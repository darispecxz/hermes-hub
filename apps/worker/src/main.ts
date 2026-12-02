import 'reflect-metadata';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import IORedis from 'ioredis';
import { Queue, Worker } from 'bullmq';
import { EvolutionWhatsAppProvider } from '../../../libs/providers/src/evolution-whatsapp.provider';
import { EvolutionDeliveryError } from '../../../libs/providers/src/evolution-whatsapp.provider';
import { randomUUID } from 'node:crypto';
import { OutboundContent } from '../../../libs/providers/src/whatsapp-provider';
import { GambarteDocumentClient } from '../../../libs/integrations/src/gambarte-document.client';

const databaseUrl = process.env.DATABASE_URL;
const redisHost = process.env.REDIS_HOST;
const redisPassword = process.env.REDIS_PASSWORD;
if (!databaseUrl || !redisHost || !redisPassword) throw new Error('DATABASE_URL, REDIS_HOST and REDIS_PASSWORD are required');
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
const connection = new IORedis({ host: redisHost, port: Number(process.env.REDIS_PORT ?? 6379), password: redisPassword, maxRetriesPerRequest: null });
const queue = new Queue<{ outboxId: string }>('outbound-messages', { connection });
const provider = new EvolutionWhatsAppProvider(process.env.EVOLUTION_BASE_URL ?? '', process.env.EVOLUTION_API_KEY ?? '', process.env.EVOLUTION_INSTANCE ?? '', process.env.OUTBOUND_MESSAGING_ENABLED === 'true');
const gambarteDocuments = new GambarteDocumentClient(process.env.GAMBARTE_API_BASE_URL ?? '', process.env.GAMBARTE_HERMES_SERVICE_KEY ?? '', process.env.GAMBARTE_HERMES_JWT_SECRET ?? '', process.env.GAMBARTE_HERMES_JWT_ISSUER ?? 'hermes-hub');

const worker = new Worker<{ outboxId: string }>('outbound-messages', async (job) => {
  const lockKey = `outbox:processing:${job.data.outboxId}`;
  const lockToken = randomUUID();
  if (await connection.set(lockKey, lockToken, 'PX', 300_000, 'NX') !== 'OK') return;
  try {
  const event = await prisma.outboxEvent.findUnique({ where: { id: job.data.outboxId } });
  if (!event || event.processedAt) return;
  const notification = await prisma.notification.findUniqueOrThrow({ where: { id: event.notificationId }, include: { application: true } });
  // Claim before invoking Evolution. A crash after submission leaves PROCESSING for
  // manual reconciliation instead of silently submitting the same media again.
  const claim = await prisma.notification.updateMany({
    where: { id: notification.id, status: 'PENDING' },
    data: { status: 'PROCESSING' },
  });
  if (claim.count !== 1) return;
  const message = await prisma.message.create({ data: { notificationId: notification.id, status: 'PROCESSING' } });
  const attempt = job.attemptsMade + 1;
  try {
    let content = notification.content as OutboundContent;
    if (content.kind === 'document' && content.documentType && content.sourceId) { content = { ...content, url: await gambarteDocuments.getPdf(content.documentType, content.sourceId, notification.correlationId) }; }
    const result = await provider.sendMessage({ notificationId: notification.id, applicationCode: notification.application.code, accountCode: notification.accountCode, recipient: notification.recipient, content, correlationId: notification.correlationId });
    await prisma.$transaction([prisma.message.update({ where: { id: message.id }, data: { status: 'SENT', providerMessageId: result.providerMessageId } }), prisma.messageAttempt.create({ data: { messageId: message.id, attempt, status: 'SENT' } }), prisma.notification.update({ where: { id: notification.id }, data: { status: 'SENT' } }), prisma.outboxEvent.update({ where: { id: event.id }, data: { processedAt: new Date(), attempts: { increment: 1 } } })]);
  } catch (error) {
    const exhausted = attempt >= Number(job.opts.attempts ?? 1);
    const uncertain = error instanceof EvolutionDeliveryError && error.uncertain;
    const permanent = error instanceof EvolutionDeliveryError && !error.retryable;
    const terminal = uncertain || permanent || exhausted;
    await prisma.$transaction([
      prisma.message.update({ where: { id: message.id }, data: { status: uncertain ? 'UNKNOWN' : 'FAILED' } }),
      prisma.messageAttempt.create({ data: { messageId: message.id, attempt, status: uncertain ? 'UNKNOWN' : 'FAILED', errorCode: error instanceof Error ? error.message.slice(0, 100) : 'UNKNOWN' } }),
      prisma.notification.update({ where: { id: notification.id }, data: { status: uncertain ? 'UNKNOWN' : terminal ? 'FAILED' : 'PENDING' } }),
      prisma.outboxEvent.update({ where: { id: event.id }, data: { attempts: { increment: 1 }, ...(terminal ? { processedAt: new Date() } : {}) } }),
    ]);
    if (!terminal) throw error;
  }
  } finally {
    await connection.eval('if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end', 1, lockKey, lockToken);
  }
}, { connection, concurrency: 5 });

async function publishPending(): Promise<void> {
  const events = await prisma.outboxEvent.findMany({ where: { processedAt: null }, orderBy: { occurredAt: 'asc' }, take: 100 });
  await Promise.all(events.map((event) => queue.add('dispatch', { outboxId: event.id }, { jobId: event.id, attempts: 5, backoff: { type: 'exponential', delay: 1000 }, removeOnComplete: 1000, removeOnFail: 5000 })));
}
void publishPending();
setInterval(() => { void publishPending(); }, 2_000).unref();
async function shutdown(): Promise<void> { await worker.close(); await queue.close(); await connection.quit(); await prisma.$disconnect(); process.exit(0); }
process.on('SIGINT', () => { void shutdown(); });
process.on('SIGTERM', () => { void shutdown(); });
