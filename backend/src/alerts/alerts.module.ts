import { Module } from '@nestjs/common';
import { AlertRulesController } from './alert-rules.controller';
import { AlertRulesService } from './alert-rules.service';
import { AlertsController } from './alerts.controller';
import { AlertsScheduler } from './alerts.scheduler';
import { AlertsService } from './alerts.service';

@Module({
  controllers: [AlertRulesController, AlertsController],
  providers: [AlertRulesService, AlertsService, AlertsScheduler],
  exports: [AlertsService],
})
export class AlertsModule {}
