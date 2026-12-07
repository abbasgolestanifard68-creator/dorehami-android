import { IsString, Matches } from "class-validator";

export class GroupMemberDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_]{3,30}$/)
  username!: string;
}