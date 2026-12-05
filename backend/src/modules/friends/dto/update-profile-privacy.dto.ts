import { IsIn } from "class-validator";

export class UpdateProfilePrivacyDto {
  @IsIn(["everyone", "friends_only", "nobody"])
  onlineStatusVisibility!: "everyone" | "friends_only" | "nobody";

  @IsIn(["everyone", "friends_only", "nobody"])
  instagramVisibility!: "everyone" | "friends_only" | "nobody";

  @IsIn(["everyone", "friends_only", "nobody"])
  storyViewerListVisibility!: "everyone" | "friends_only" | "nobody";
}
