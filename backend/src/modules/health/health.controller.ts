import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';

@Controller('health')
export class HealthController {
  @Get('live')
  live() {
    return { status: 'ok', service: 'dorehami-api', check: 'liveness' };
  }

  @Get('ready')
  ready() {
    throw new ServiceUnavailableException({
      status: 'not_ready',
      reason: 'database_not_configured',
    });
  }
}
