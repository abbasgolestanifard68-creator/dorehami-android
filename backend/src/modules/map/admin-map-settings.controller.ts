import {
  Body,
  Controller,
  Get,
  Put,
  Req,
  UseGuards,
  ValidationPipe,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { CapabilitiesGuard } from "../authorization/capabilities.guard";
import { RequireCapabilities } from "../authorization/require-capabilities.decorator";
import { MapService } from "./map.service";
import { UpdateMapRadiusDto } from "./dto/update-map-radius.dto";

@ApiTags("Admin Map Settings")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard, CapabilitiesGuard)
@Controller("admin/map-settings")
export class AdminMapSettingsController {
  constructor(private readonly map: MapService) {}

  @Get("radius")
  @RequireCapabilities("map.radius.manage")
  getRadius() {
    return this.map.getRadiusSettings();
  }

  @Put("radius")
  @RequireCapabilities("map.radius.manage")
  updateRadius(
    @Req() request: AuthenticatedRequest,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: UpdateMapRadiusDto,
  ) {
    return this.map.updateRadius(body.radiusMeters, request.auth!.userId);
  }
}
