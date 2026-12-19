import {
  Body,
  Controller,
  Get,
  Post,
  Req,
  UseGuards,
  ValidationPipe,
} from "@nestjs/common";
import { IsOptional, IsString, IsUUID, MaxLength, MinLength } from "class-validator";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { CapabilitiesGuard } from "../authorization/capabilities.guard";
import { RequireCapabilities } from "../authorization/require-capabilities.decorator";
import { AcquisitionReferralService } from "./acquisition-referral.service";

class AttributeReferralDto {
  @IsString()
  @MinLength(6)
  @MaxLength(32)
  code!: string;
}

class CreateAcquisitionLinkDto {
  @IsUUID()
  managerUserId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  label?: string;
}

@Controller("referrals")
@UseGuards(AccessTokenGuard)
export class ReferralAttributionController {
  constructor(private readonly referrals: AcquisitionReferralService) {}

  @Post("attribute")
  attribute(
    @Req() request: AuthenticatedRequest,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: AttributeReferralDto,
  ) {
    return this.referrals.attributeSelf(request.auth!.userId, body.code);
  }
}

@Controller("acquisition-wallet/links")
@UseGuards(AccessTokenGuard, CapabilitiesGuard)
export class ManagerAcquisitionLinksController {
  constructor(private readonly referrals: AcquisitionReferralService) {}

  @Get()
  @RequireCapabilities("acquisition.link.read_own")
  list(@Req() request: AuthenticatedRequest) {
    return this.referrals.listMyLinks(request.auth!.userId);
  }
}

@Controller("admin/acquisition-links")
@UseGuards(AccessTokenGuard, CapabilitiesGuard)
export class AdminAcquisitionLinksController {
  constructor(private readonly referrals: AcquisitionReferralService) {}

  @Post()
  @RequireCapabilities("access.roles.manage")
  create(
    @Req() request: AuthenticatedRequest,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: CreateAcquisitionLinkDto,
  ) {
    return this.referrals.createLink(request.auth!.userId, body.managerUserId, body.label);
  }
}
