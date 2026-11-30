import { Controller, Get, Inject } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';

@Controller('health')
export class HealthController {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  @Get('live')
  live() {
    return { status: 'ok', service: 'dorehami-api', check: 'liveness' };
  }

  @Get('ready')
  async ready() {
    const checks = await this.database.checkReadiness();
    return { status: 'ok', checks };
  }
}
