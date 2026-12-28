import { IsOptional, IsString, MaxLength } from "class-validator";
export class StoryFeedQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(512)
  cursor?: string;
}
