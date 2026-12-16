import { IsUUID } from "class-validator";

export class CreateSubscriptionOrderDto {
  @IsUUID()
  planId!: string;
}
