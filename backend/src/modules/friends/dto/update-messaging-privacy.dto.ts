import { IsIn } from "class-validator";

export class UpdateMessagingPrivacyDto {
  @IsIn(["everyone", "friends_only", "nobody"])
  directMessageVisibility!: "everyone" | "friends_only" | "nobody";

  @IsIn(["everyone", "friends_only", "nobody"])
  callVisibility!: "everyone" | "friends_only" | "nobody";
}
