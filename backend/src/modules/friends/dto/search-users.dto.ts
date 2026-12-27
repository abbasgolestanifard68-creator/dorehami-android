import { IsString, MaxLength, MinLength } from "class-validator";

export class SearchUsersDto {
  @IsString()
  @MinLength(3)
  @MaxLength(30)
  value!: string;
}
