import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Put,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
  ValidationPipe,
} from "@nestjs/common";
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from "class-validator";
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

class UpdateWalletPolicyDto {
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  minimumWithdrawalIrr!: number;

  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  maximumWithdrawalIrr!: number;

  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  monthlyLimitIrr!: number;

  @IsInt()
  @Min(0)
  @Max(90)
  settlementHoldDays!: number;
}


class SetWithdrawalsEnabledDto {
  @IsBoolean()
  enabled!: boolean;

  @IsString()
  @IsIn(["ENABLE_DOREHAMI_WITHDRAWALS", "DISABLE_DOREHAMI_WITHDRAWALS"])
  confirmationPhrase!: string;

  @IsOptional()
  @IsBoolean()
  bankVerificationProcedureConfirmed?: boolean;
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

  @Get("payout-destinations")
  @RequireCapabilities("acquisition.wallet.read_own")
  listDestinations(@Req() request: AuthenticatedRequest) {
    return this.destinations.list(request.auth!.userId);
  }

  @Post("payout-destinations")
  @RequireCapabilities("acquisition.wallet.withdraw_own")
  createDestination(
    @Req() request: AuthenticatedRequest,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: CreatePayoutDestinationDto,
  ) {
    return this.destinations.create(request.auth!.userId, body.sheba, body.holderName);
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
  constructor(
    private readonly wallet: AcquisitionWalletService,
    private readonly destinations: PayoutDestinationService,
  ) {}

  @Get("payout-destinations")
  @RequireCapabilities("finance.payout.destination.verify")
  listPendingDestinations() {
    return this.destinations.listPendingForFinance();
  }

  @Post("payout-destinations/:destinationId/verify")
  @RequireCapabilities("finance.payout.destination.verify")
  verifyDestination(
    @Req() request: AuthenticatedRequest,
    @Param("destinationId", new ParseUUIDPipe()) destinationId: string,
  ) {
    return this.destinations.verify(request.auth!.userId, destinationId);
  }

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

@Controller("admin/finance/acquisition-wallet-policy")
@UseGuards(AccessTokenGuard, CapabilitiesGuard)
export class AdminAcquisitionWalletPolicyController {
  constructor(
    private readonly wallet: AcquisitionWalletService,
    private readonly destinations: PayoutDestinationService,
  ) {}


  @Put("withdrawals-state")
  @RequireCapabilities("finance.wallet.policy.manage")
  setWithdrawalsState(
    @Req() request: AuthenticatedRequest,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: SetWithdrawalsEnabledDto,
  ) {
    const expectedPhrase = body.enabled ? "ENABLE_DOREHAMI_WITHDRAWALS" : "DISABLE_DOREHAMI_WITHDRAWALS";
    if (body.confirmationPhrase !== expectedPhrase) {
      throw new BadRequestException({ code: "WITHDRAWAL_CONFIRMATION_PHRASE_INVALID", message: "The confirmation phrase does not match the requested action." });
    }
    if (body.enabled) this.destinations.assertEncryptionConfigured();
    return this.wallet.setWithdrawalsEnabled(request.auth!.userId, body.enabled, body.bankVerificationProcedureConfirmed === true);
  }

  @Get()
  @RequireCapabilities("finance.wallet.policy.manage")
  getPolicy() {
    return this.wallet.getPolicy();
  }

  @Put()
  @RequireCapabilities("finance.wallet.policy.manage")
  updatePolicy(
    @Req() request: AuthenticatedRequest,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: UpdateWalletPolicyDto,
  ) {
    return this.wallet.updatePolicy(request.auth!.userId, body);
  }
}
