import {
  Controller,
  Get,
  Query,
  Req,
  UseGuards,
  ValidationPipe,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { CapabilityGuard } from "../../common/security/capability.guard";
import { RequireCapabilities } from "../../common/security/require-capabilities.decorator";
import {
  AdminFinanceLedgerQueryDto,
  AdminFinanceReportFiltersDto,
  FinanceReportFiltersDto,
  ManagerFinanceLedgerQueryDto,
} from "./dto/finance-report-query.dto";
import { FinanceReportingService } from "./finance-reporting.service";

@ApiTags("Finance - Admin")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard, CapabilityGuard)
@Controller("admin/finance")
export class AdminFinanceReportingController {
  constructor(private readonly reporting: FinanceReportingService) {}

  @Get("map-subscriptions/summary")
  @RequireCapabilities("finance.dashboard.read_all")
  getSummary(
    @Query(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    query: AdminFinanceReportFiltersDto,
  ) {
    return this.reporting.getSummary(query);
  }

  @Get("map-subscriptions/transactions")
  @RequireCapabilities("finance.transactions.read_all")
  getTransactions(
    @Query(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    query: AdminFinanceLedgerQueryDto,
  ) {
    return this.reporting.getLedger(query, query.page ?? 1, query.pageSize ?? 50);
  }

  @Get("acquisition-breakdown")
  @RequireCapabilities("finance.dashboard.read_all")
  getAcquisitionBreakdown(
    @Query(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    query: AdminFinanceReportFiltersDto,
  ) {
    return this.reporting.getAcquisitionBreakdown(query);
  }
}

@ApiTags("Finance - Acquisition Manager")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard, CapabilityGuard)
@Controller("manager/finance")
export class ManagerFinanceReportingController {
  constructor(private readonly reporting: FinanceReportingService) {}

  @Get("summary")
  @RequireCapabilities("finance.dashboard.read_self")
  getSummary(
    @Req() request: AuthenticatedRequest,
    @Query(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    query: FinanceReportFiltersDto,
  ) {
    return this.reporting.getSummary(query, request.auth!.userId);
  }

  @Get("ledger")
  @RequireCapabilities("finance.ledger.read_self")
  getLedger(
    @Req() request: AuthenticatedRequest,
    @Query(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    query: ManagerFinanceLedgerQueryDto,
  ) {
    return this.reporting.getLedger(query, query.page ?? 1, query.pageSize ?? 50, request.auth!.userId);
  }
}
