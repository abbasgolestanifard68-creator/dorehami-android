import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { SubscriptionsModule } from "../subscriptions/subscriptions.module";
import { MapController } from "./map.controller";
import { MapService } from "./map.service";

@Module({
  imports: [AuthModule, SubscriptionsModule],
  controllers: [MapController],
  providers: [MapService],
})
export class MapModule {}
