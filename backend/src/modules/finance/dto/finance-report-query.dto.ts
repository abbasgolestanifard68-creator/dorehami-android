import { Type } from "class-transformer";
import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  Min,
} from "class-validator";

const DATE_FORMAT = /^\\d{4}-\\d{2}-\\d{2}$/;

export class FinanceReportFiltersDto {
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(DATE_FORMAT)
  day?: string;

  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(DATE_FORMAT)
  startDate?: string;

  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(DATE_FORMAT)
  endDate?: string;

  @IsOptional()
  @IsUUID()
  acquisitionLinkId?: string;

  @IsOptional()
  @IsIn(["pending", "paid", "partially_refunded", "refunded", "failed", "cancelled"])
  orderStatus?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,64}$/)
  productCode?: string;
}

export class AdminFinanceReportFiltersDto extends FinanceReportFiltersDto {
  @IsOptional()
  @IsUUID()
  managerId?: string;
}

export class AdminFinanceLedgerQueryDto extends AdminFinanceReportFiltersDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export class ManagerFinanceLedgerQueryDto extends FinanceReportFiltersDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}
