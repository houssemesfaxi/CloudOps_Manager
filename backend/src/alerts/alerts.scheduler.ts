import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { AlertsService } from './alerts.service';

export const ALERTS_INTERVAL_NAME = 'alerts-evaluation';

/**
 * Checks the alert rules every ALERTS_INTERVAL_SECONDS (60 s by default),
 * against the measures written by the metrics simulation.
 * ALERTS_INTERVAL_SECONDS=0 turns the checks off (POST /alerts/evaluate still works).
 */
@Injectable()
export class AlertsScheduler implements OnModuleInit {
  private readonly logger = new Logger(AlertsScheduler.name);

  constructor(
    private readonly alerts: AlertsService,
    private readonly config: ConfigService,
    private readonly registry: SchedulerRegistry,
  ) {}

  onModuleInit(): void {
    const seconds = Number(this.config.get('ALERTS_INTERVAL_SECONDS') ?? 60);
    if (!Number.isFinite(seconds) || seconds <= 0) {
      this.logger.log('Vérification des alertes désactivée');
      return;
    }
    const interval = setInterval(() => void this.tick(), seconds * 1000);
    this.registry.addInterval(ALERTS_INTERVAL_NAME, interval);
    this.logger.log(`Vérification des alertes toutes les ${seconds} s`);
  }

  async tick(): Promise<void> {
    try {
      const { opened, resolved } = await this.alerts.evaluate();
      if (opened > 0 || resolved > 0) {
        this.logger.log(
          `${opened} alerte(s) ouverte(s), ${resolved} résolue(s)`,
        );
      }
    } catch (e) {
      this.logger.error(
        'Échec de la vérification des alertes',
        e instanceof Error ? e.stack : e,
      );
    }
  }
}
