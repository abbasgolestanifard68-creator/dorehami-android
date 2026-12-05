import { IsString, Matches, MaxLength, MinLength } from "class-validator";

export class SendFriendRequestDto {
  @IsString()
  @MinLength(3)
  @MaxLength(32)
  @Matches(/^[a-zA-Z0-9_.-]+$/)
  username!: string;
}
