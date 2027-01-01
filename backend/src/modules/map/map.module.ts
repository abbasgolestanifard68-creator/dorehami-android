import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { SubscriptionsModule } from "../subscriptions/subscriptions.module";
import { MapController } from "./map.controller";
import { AdminMapSettingsController } from "./admin-map-settings.controller";
import { MapService } from "./map.service";

@Module({
  imports: [AuthModule, SubscriptionsModule],
  controllers: [MapController, AdminMapSettingsController],
  providers: [MapService],
})
export class MapModule {}
