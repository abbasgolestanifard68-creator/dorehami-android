import { IsIn } from "class-validator";

export class UpdateMessagePrivacyDto {
  @IsIn(["everyone", "friends_only", "nobody"])
  privateMessageVisibility!: "everyone" | "friends_only" | "nobody";
}
