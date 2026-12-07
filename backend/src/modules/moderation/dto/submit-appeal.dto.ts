import { IsString, Length } from "class-validator";

export class SubmitAppealDto {
  @IsString()
  @Length(10, 1000)
  reason!: string;
}
