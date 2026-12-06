import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Req, UseGuards, ValidationPipe } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { CapabilityGuard } from "../../common/security/capability.guard";
import { RequireCapabilities } from "../../common/security/require-capabilities.decorator";
import { AcquisitionLinkService } from "./acquisition-link.service";
import { CreateAcquisitionLinkDto, DisableAcquisitionLinkDto } from "./dto/acquisition-link.dto";

@ApiTags("Acquisition Links - Owner")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard, CapabilityGuard)
@RequireCapabilities("growth.acquisition_links.manage")
@Controller("admin/acquisition-links")
export class AcquisitionLinkController {
  constructor(private readonly links: AcquisitionLinkService) {}

  @Get()
  list() { return this.links.list(); }

  @Post()
  create(
    @Req() request: AuthenticatedRequest,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })) body: CreateAcquisitionLinkDto,
  ) {
    return this.links.create(request.auth!.userId, body);
  }

  @Post(":linkId/disable")
  disable(
    @Req() request: AuthenticatedRequest,
    @Param("linkId", new ParseUUIDPipe()) linkId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })) body: DisableAcquisitionLinkDto,
  ) {
    return this.links.disable(request.auth!.userId, linkId, body.reason);
  }
}
