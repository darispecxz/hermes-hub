import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { LoggerModule } from 'nestjs-pino';
import * as Joi from 'joi';
import { HealthController } from './health.controller';
import { DocumentDeliveryController } from './documents/document-delivery.controller';
import { DocumentDeliveryService } from './documents/document-delivery.service';
import { PrismaService } from './prisma.service';
import { EnterpriseReportController } from './reports/enterprise-report.controller';
import { EnterpriseReportService } from './reports/enterprise-report.service';
import { CgrServiceGuard } from './auth/cgr-service.guard';
import { BotModule } from './bot/bot.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validationSchema: Joi.object({ NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'), PORT: Joi.number().port().default(3000), CORS_ALLOWED_ORIGINS: Joi.string().default('http://localhost:4200,http://127.0.0.1:4200'), DATABASE_URL: Joi.string().uri({ scheme: ['postgresql'] }).required(), REDIS_HOST: Joi.string().required(), REDIS_PORT: Joi.number().port().default(6379), REDIS_PASSWORD: Joi.string().min(1).required(), POS_TO_HERMES_SERVICE_KEY: Joi.string().min(32).required(), POS_TO_HERMES_JWT_SECRET: Joi.string().min(32).required(), OUTBOUND_MESSAGING_ENABLED: Joi.boolean().default(false), SCHEDULER_ENABLED: Joi.boolean().default(false), EVOLUTION_ENABLED: Joi.boolean().default(false), EVOLUTION_BASE_URL: Joi.string().uri().when('EVOLUTION_ENABLED', { is: true, then: Joi.required() }), EVOLUTION_API_KEY: Joi.string().when('EVOLUTION_ENABLED', { is: true, then: Joi.required() }), EVOLUTION_INSTANCE: Joi.string().when('EVOLUTION_ENABLED', { is: true, then: Joi.required() }) }) }),
    LoggerModule.forRoot({ pinoHttp: { level: process.env.LOG_LEVEL ?? 'info', redact: ['req.headers.authorization', 'req.headers.x-api-key', 'body', '*.token', '*.password'], autoLogging: { ignore: (req) => (req.url ?? '').startsWith('/bot/whatsapp/') } } }),
    BotModule
  ],
  controllers: [HealthController, DocumentDeliveryController, EnterpriseReportController],
    providers: [DocumentDeliveryService, EnterpriseReportService, PrismaService, CgrServiceGuard]
})
export class AppModule {}
