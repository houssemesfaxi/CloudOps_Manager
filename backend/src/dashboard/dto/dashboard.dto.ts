import { ApiPropertyOptional, IntersectionType } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';
import { PeriodQueryDto } from '../../monitoring/dto/monitoring.dto';

/** ?projectId=...&environmentId=... (RF-DSH-3). No filter = everything. */
export class DashboardFilterDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Limiter à un projet' })
  @IsOptional()
  @IsUUID()
  projectId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Limiter à un environnement',
  })
  @IsOptional()
  @IsUUID()
  environmentId?: string;
}

/** GET /dashboard/charts: filters + period (last 24 h by default). */
export class DashboardChartsQueryDto extends IntersectionType(
  DashboardFilterDto,
  PeriodQueryDto,
) {}
