import { IsIn, IsString, MaxLength, MinLength } from "class-validator";

export class SearchUsersDto {
  @IsIn(["username", "phone"])
  type!: "username" | "phone";

  @IsString()
  @MinLength(3)
  @MaxLength(64)
  value!: string;
}
