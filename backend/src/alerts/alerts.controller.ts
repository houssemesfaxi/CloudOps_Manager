import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { AlertsService } from './alerts.service';
import { AlertsQueryDto, EvaluateQueryDto } from './dto/alerts.dto';

/** Permissions: docs/01, section 4 (read: everyone, acknowledge/resolve: Admin/DevOps). */
@ApiTags('Alerts')
@ApiBearerAuth()
@Controller('alerts')
export class AlertsController {
  constructor(private readonly alertsService: AlertsService) {}

  @Get()
  findAll(@Query() query: AlertsQueryDto) {
    return this.alertsService.findAll(query);
  }

  // Declared before ':id' routes so "evaluate" is never read as an id.
  @Post('evaluate')
  @Roles(Role.ADMIN, Role.DEVOPS)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Vérifier les règles maintenant (sans attendre le scheduler)',
  })
  evaluate(@Query() query: EvaluateQueryDto) {
    return this.alertsService.evaluate(query.serverId);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.alertsService.findOne(id);
  }

  @Patch(':id/acknowledge')
  @Roles(Role.ADMIN, Role.DEVOPS)
  acknowledge(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.alertsService.acknowledge(id, user.id);
  }

  @Patch(':id/resolve')
  @Roles(Role.ADMIN, Role.DEVOPS)
  resolve(@Param('id', ParseUUIDPipe) id: string) {
    return this.alertsService.resolve(id);
  }
}
