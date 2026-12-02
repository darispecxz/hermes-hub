import { BadRequestException, Body, Controller, Param, Post } from '@nestjs/common';
import { DispatchEnterpriseReportDto, ENTERPRISE_REPORT_CODES, EnterpriseReportCode, EnterpriseReportService } from './enterprise-report.service';

@Controller('api/v1/enterprise-reports')
export class EnterpriseReportController {
  constructor(private readonly service: EnterpriseReportService) {}
  @Post(':code/dispatch')
  async dispatch(@Param('code') code: string, @Body() body: DispatchEnterpriseReportDto) {
    const normalized = code.toUpperCase() as EnterpriseReportCode;
    if (!ENTERPRISE_REPORT_CODES.includes(normalized)) throw new BadRequestException({ message: 'Unsupported report code', supported: ENTERPRISE_REPORT_CODES });
    return this.service.dispatch(normalized, body);
  }
}
