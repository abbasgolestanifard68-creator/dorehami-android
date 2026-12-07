import { IsIn, IsString, IsUUID, Length } from "class-validator";

export class AssignManagedRoleDto {
  @IsUUID()
  userId!: string;

  @IsIn(["finance_manager", "acquisition_manager", "moderator"])
  roleKey!: "finance_manager" | "acquisition_manager" | "moderator";

  @IsString()
  @Length(5, 240)
  reason!: string;
}

export class RevokeManagedRoleDto {
  @IsString()
  @Length(5, 240)
  reason!: string;
}
