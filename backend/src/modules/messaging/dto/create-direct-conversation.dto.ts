import { IsString, Matches, MaxLength } from "class-validator";

export class CreateDirectConversationDto {
  @IsString()
  @MaxLength(30)
  @Matches(/^[A-Za-z0-9_]{3,30}$/)
  username!: string;
}
