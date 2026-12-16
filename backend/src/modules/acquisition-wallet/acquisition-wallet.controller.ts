import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
  ValidationPipe,
} from "@nestjs/common";
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from "class-validator";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { CapabilitiesGuard } from "../authorization/capabilities.guard";
import { RequireCapabilities } from "../authorization/require-capabilities.decorator";
import { AcquisitionWalletService } from "./acquisition-wallet.service";
import { PayoutDestinationService } from "./payout-destination.service";

class CreatePayoutDestinationDto {
  @IsString()
  @MaxLength(40)
  sheba!: string;

  @IsString()
  @MaxLength(160)
  holderName!: string;
}

class CreateWithdrawalDto {
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  amountIrr!: number;

  @IsUUID()
  payoutDestinationId!: string;
}

class ReviewWithdrawalDto {
  @IsIn(["approved", "rejected"])
  decision!: "approved" | "rejected";

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

class MarkWithdrawalPaidDto {
  @IsString()
  @MaxLength(160)
  transferReference!: string;
}

@Controller("acquisition-wallet")
@UseGuards(AccessTokenGuard, CapabilitiesGuard)
export class AcquisitionWalletController {
  constructor(
    private readonly wallet: AcquisitionWalletService,
    private readonly destinations: PayoutDestinationService,
  ) {}

  @Get("me")
  @RequireCapabilities("acquisition.wallet.read_own")
  getMine(@Req() request: AuthenticatedRequest) {
    return this.wallet.getWallet(request.auth!.userId);
  }

  @Get("withdrawals")
  @RequireCapabilities("acquisition.wallet.read_own")
  listMine(@Req() request: AuthenticatedRequest) {
    return this.wallet.listWithdrawals(request.auth!.userId);
  }

  @Post("withdrawals")
  @RequireCapabilities("acquisition.wallet.withdraw_own")
  create(
    @Req() request: AuthenticatedRequest,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: CreateWithdrawalDto,
  ) {
    return this.wallet.createWithdrawal(
      request.auth!.userId,
      body.amountIrr,
      body.payoutDestinationId,
      idempotencyKey ?? "",
    );
  }

  @Post("withdrawals/:withdrawalId/cancel")
  @RequireCapabilities("acquisition.wallet.withdraw_own")
  cancel(
    @Req() request: AuthenticatedRequest,
    @Param("withdrawalId", new ParseUUIDPipe()) withdrawalId: string,
  ) {
    return this.wallet.cancelWithdrawal(request.auth!.userId, withdrawalId);
  }
}

@Controller("admin/finance/acquisition-withdrawals")
@UseGuards(AccessTokenGuard, CapabilitiesGuard)
export class AdminAcquisitionWithdrawalsController {
  constructor(private readonly wallet: AcquisitionWalletService) {}

  @Get()
  @RequireCapabilities("finance.payout.review")
  list() {
    return this.wallet.listFinanceQueue();
  }

  @Post(":withdrawalId/review")
  @RequireCapabilities("finance.payout.review")
  review(
    @Req() request: AuthenticatedRequest,
    @Param("withdrawalId", new ParseUUIDPipe()) withdrawalId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: ReviewWithdrawalDto,
  ) {
    return this.wallet.reviewWithdrawal(request.auth!.userId, withdrawalId, body.decision, body.reason);
  }

  @Post(":withdrawalId/paid")
  @RequireCapabilities("finance.payout.execute")
  markPaid(
    @Req() request: AuthenticatedRequest,
    @Param("withdrawalId", new ParseUUIDPipe()) withdrawalId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: MarkWithdrawalPaidDto,
  ) {
    return this.wallet.markWithdrawalPaid(request.auth!.userId, withdrawalId, body.transferReference);
  }
}
