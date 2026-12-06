import { IsIn, IsString, Length } from "class-validator";

export class DecideAppealDto {
  @IsIn(["upheld", "overturned"])
  status!: "upheld" | "overturned";

  @IsString()
  @Length(5, 240)
  reason!: string;
}
