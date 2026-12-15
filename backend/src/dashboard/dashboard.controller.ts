import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { DashboardService } from './dashboard.service';
import {
  DashboardChartsQueryDto,
  DashboardFilterDto,
} from './dto/dashboard.dto';

/** Permissions: docs/01, section 4 (dashboard: every role, read only). */
@ApiTags('Dashboard')
@ApiBearerAuth()
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('summary')
  @ApiOperation({
    summary: 'Compteurs : projets, serveurs, applications, alertes',
  })
  getSummary(@Query() query: DashboardFilterDto) {
    return this.dashboardService.getSummary(query);
  }

  @Get('charts')
  @ApiOperation({
    summary:
      'CPU/RAM moyens dans le temps, alertes par gravité, serveurs par fournisseur',
  })
  getCharts(@Query() query: DashboardChartsQueryDto) {
    return this.dashboardService.getCharts(query);
  }
}
