import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { CreateDocumentDeliveryDto, DocumentDeliveryService } from './document-delivery.service';
import { CgrServiceGuard } from '../auth/cgr-service.guard';
@Controller('api/v1/document-deliveries')
@UseGuards(CgrServiceGuard)
export class DocumentDeliveryController {
  constructor(private readonly service: DocumentDeliveryService) {}
  @Post() async create(@Body() body: CreateDocumentDeliveryDto) { const delivery = await this.service.create(body); return { id: delivery.id, status: delivery.status }; }
  @Get(':id') async get(@Param('id') id: string) { const delivery = await this.service.get(id); return { id: delivery.id, status: delivery.status, attempts: delivery.attempts, providerMessageId: delivery.providerMessageId }; }
}
