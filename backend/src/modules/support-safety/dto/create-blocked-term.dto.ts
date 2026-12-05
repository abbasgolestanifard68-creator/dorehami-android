import { IsString, MaxLength, MinLength } from "class-validator";

export class CreateBlockedTermDto {
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  term!: string;
}
