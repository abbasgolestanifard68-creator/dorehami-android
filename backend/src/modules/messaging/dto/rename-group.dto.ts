import { IsString, MaxLength, MinLength } from "class-validator";

export class RenameGroupDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  title!: string;
}