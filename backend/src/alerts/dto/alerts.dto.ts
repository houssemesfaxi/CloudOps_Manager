import { ApiPropertyOptional } from '@nestjs/swagger';
import { AlertSeverity, AlertStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsDate, IsEnum, IsIn, IsOptional, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

export const ALERT_SORT_FIELDS = ['createdAt', 'severity', 'status'] as const;

/** GET /alerts?status=OPEN&severity=CRITICAL&serverId=...&from=... (RF-ALR-4) */
export class AlertsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    description: 'Recherche dans le message ou le nom du serveur',
  })
  declare search?: string;

  @ApiPropertyOptional({ enum: ALERT_SORT_FIELDS, default: 'createdAt' })
  @IsOptional()
  @IsIn(ALERT_SORT_FIELDS)
  declare sortBy?: (typeof ALERT_SORT_FIELDS)[number];

  @ApiPropertyOptional({ enum: AlertStatus })
  @IsOptional()
  @IsEnum(AlertStatus)
  status?: AlertStatus;

  @ApiPropertyOptional({ enum: AlertSeverity })
  @IsOptional()
  @IsEnum(AlertSeverity)
  severity?: AlertSeverity;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  serverId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  ruleId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  projectId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  environmentId?: string;

  @ApiPropertyOptional({
    type: String,
    format: 'date-time',
    description: 'Alertes déclenchées à partir de cette date',
  })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  from?: Date;

  @ApiPropertyOptional({
    type: String,
    format: 'date-time',
    description: 'Alertes déclenchées jusqu’à cette date',
  })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  to?: Date;
}

/** POST /alerts/evaluate?serverId=...: check the rules now instead of waiting for the scheduler. */
export class EvaluateQueryDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Un seul serveur (par défaut : tous)',
  })
  @IsOptional()
  @IsUUID()
  serverId?: string;
}
