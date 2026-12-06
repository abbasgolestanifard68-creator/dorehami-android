import { ArrayMaxSize, ArrayUnique, IsArray, IsString, Matches, MaxLength, MinLength } from "class-validator";

export class CreateGroupConversationDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  title!: string;

  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(99)
  @IsString({ each: true })
  @Matches(/^[A-Za-z0-9_]{3,30}$/, { each: true })
  memberUsernames!: string[];
}
