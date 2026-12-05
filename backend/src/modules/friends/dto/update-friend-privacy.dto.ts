import { IsIn } from "class-validator";

export class UpdateFriendPrivacyDto {
  @IsIn(["everyone", "friends_of_friends", "nobody"])
  friendRequestVisibility!: "everyone" | "friends_of_friends" | "nobody";
}
