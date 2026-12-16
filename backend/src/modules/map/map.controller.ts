import {
  Body,
  Controller,
  Delete,
  Get,
  Patch,
  Put,
  Req,
  UseGuards,
  ValidationPipe,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { AccountRateLimitGuard, AccountThrottle } from "../../common/security/account-rate-limit.guard";
import { UpdateMapConsentDto } from "./dto/update-map-consent.dto";
import { UpdateMapLocationDto } from "./dto/update-map-location.dto";
import { MapService } from "./map.service";

@ApiTags("Map")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard, AccountRateLimitGuard)
@Controller("map")
export class MapController {
  constructor(private readonly map: MapService) {}

  private user(request: AuthenticatedRequest) {
    return request.auth!.userId;
  }

  @Get("status")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @AccountThrottle({ limit: 30, ttl: 60_000 })
  getStatus(@Req() request: AuthenticatedRequest) {
    return this.map.getStatus(this.user(request));
  }

  @Patch("consent")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @AccountThrottle({ limit: 5, ttl: 60_000 })
  updateConsent(
    @Req() request: AuthenticatedRequest,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })) body: UpdateMapConsentDto,
  ) {
    return this.map.setConsent(this.user(request), body);
  }

  @Put("location")
  @Throttle({ default: { limit: 4, ttl: 60_000 } })
  @AccountThrottle({ limit: 4, ttl: 60_000 })
  updateLocation(
    @Req() request: AuthenticatedRequest,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })) body: UpdateMapLocationDto,
  ) {
    return this.map.updateLocation(this.user(request), body);
  }

  @Delete("location")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @AccountThrottle({ limit: 10, ttl: 60_000 })
  clearLocation(@Req() request: AuthenticatedRequest) {
    return this.map.clearLocation(this.user(request));
  }

  @Get("nearby")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @AccountThrottle({ limit: 30, ttl: 60_000 })
  getNearby(@Req() request: AuthenticatedRequest) {
    return this.map.getNearby(this.user(request));
  }
}
