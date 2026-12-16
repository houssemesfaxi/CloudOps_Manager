import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { AlertRulesService } from './alert-rules.service';
import {
  AlertRulesQueryDto,
  CreateAlertRuleDto,
  UpdateAlertRuleDto,
} from './dto/alert-rules.dto';

/** Permissions: docs/01, section 4 (read: everyone, configure: Admin/DevOps). */
@ApiTags('Alert rules')
@ApiBearerAuth()
@Controller('alert-rules')
export class AlertRulesController {
  constructor(private readonly rulesService: AlertRulesService) {}

  @Get()
  findAll(@Query() query: AlertRulesQueryDto) {
    return this.rulesService.findAll(query);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.rulesService.findOne(id);
  }

  @Post()
  @Roles(Role.ADMIN, Role.DEVOPS)
  create(@Body() dto: CreateAlertRuleDto) {
    return this.rulesService.create(dto);
  }

  @Patch(':id')
  @Roles(Role.ADMIN, Role.DEVOPS)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAlertRuleDto,
  ) {
    return this.rulesService.update(id, dto);
  }

  @Delete(':id')
  @Roles(Role.ADMIN, Role.DEVOPS)
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.rulesService.remove(id);
  }
}
