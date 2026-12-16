import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { ALERTS_INTERVAL_NAME, AlertsScheduler } from './alerts.scheduler';
import { AlertsService } from './alerts.service';

describe('AlertsScheduler', () => {
  const alerts = { evaluate: jest.fn() };
  const registry = new SchedulerRegistry();

  const build = (seconds: string | undefined) =>
    new AlertsScheduler(
      alerts as unknown as AlertsService,
      { get: () => seconds } as unknown as ConfigService,
      registry,
    );

  afterEach(() => {
    if (registry.doesExist('interval', ALERTS_INTERVAL_NAME)) {
      registry.deleteInterval(ALERTS_INTERVAL_NAME);
    }
    jest.clearAllMocks();
  });

  it('registers an interval from ALERTS_INTERVAL_SECONDS (60 s by default)', () => {
    build(undefined).onModuleInit();
    expect(registry.doesExist('interval', ALERTS_INTERVAL_NAME)).toBe(true);
  });

  it('is turned off with 0', () => {
    build('0').onModuleInit();
    expect(registry.doesExist('interval', ALERTS_INTERVAL_NAME)).toBe(false);
  });

  it('survives a database error', async () => {
    alerts.evaluate.mockRejectedValue(new Error('db down'));
    const scheduler = build('60');
    jest
      .spyOn(scheduler['logger'], 'error')
      .mockImplementation(() => undefined);

    await expect(scheduler.tick()).resolves.toBeUndefined();
  });
});
