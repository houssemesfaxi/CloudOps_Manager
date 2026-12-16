import {
  ApiProperty,
  ApiPropertyOptional,
  OmitType,
  PartialType,
} from '@nestjs/swagger';
import { AlertOperator, AlertSeverity, MetricType } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsNumber,
  IsOptional,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

/** "true" / "false" in a query string -> boolean. */
export const toBoolean = ({ value }: { value: unknown }) =>
  value === 'true' ? true : value === 'false' ? false : value;

/** POST /alert-rules: "alert when CPU > 90 %" (RF-ALR-1). */
export class CreateAlertRuleDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Serveur surveillé. Absent = règle globale (tous les serveurs)',
  })
  @IsOptional()
  @IsUUID()
  serverId?: string;

  @ApiProperty({ enum: MetricType, example: MetricType.CPU })
  @IsEnum(MetricType)
  metric: MetricType;

  @ApiProperty({
    enum: AlertOperator,
    example: AlertOperator.GT,
    description: 'GT : supérieur au seuil, LT : inférieur au seuil',
  })
  @IsEnum(AlertOperator)
  operator: AlertOperator;

  @ApiProperty({ example: 90, minimum: 0, maximum: 100, description: '%' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  threshold: number;

  @ApiPropertyOptional({
    enum: AlertSeverity,
    default: AlertSeverity.WARNING,
  })
  @IsOptional()
  @IsEnum(AlertSeverity)
  severity?: AlertSeverity;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

/** Every field is optional. The server of a rule cannot change: delete it and create another one. */
export class UpdateAlertRuleDto extends PartialType(
  OmitType(CreateAlertRuleDto, ['serverId'] as const),
) {}

export const ALERT_RULE_SORT_FIELDS = [
  'createdAt',
  'metric',
  'threshold',
  'severity',
] as const;

/** GET /alert-rules?serverId=...&metric=CPU&isActive=true */
export class AlertRulesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: ALERT_RULE_SORT_FIELDS, default: 'createdAt' })
  @IsOptional()
  @IsIn(ALERT_RULE_SORT_FIELDS)
  declare sortBy?: (typeof ALERT_RULE_SORT_FIELDS)[number];

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Règles qui s’appliquent à ce serveur (les siennes + les globales)',
  })
  @IsOptional()
  @IsUUID()
  serverId?: string;

  @ApiPropertyOptional({ description: 'true = seulement les règles globales' })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  global?: boolean;

  @ApiPropertyOptional({ enum: MetricType })
  @IsOptional()
  @IsEnum(MetricType)
  metric?: MetricType;

  @ApiPropertyOptional({ enum: AlertSeverity })
  @IsOptional()
  @IsEnum(AlertSeverity)
  severity?: AlertSeverity;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  isActive?: boolean;
}
