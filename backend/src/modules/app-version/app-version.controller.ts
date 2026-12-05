import { Controller, Get, Inject, Query, ValidationPipe } from "@nestjs/common";
import { ApiOperation, ApiQuery, ApiTags } from "@nestjs/swagger";
import { ConfigService } from "@nestjs/config";
import { VersionPolicyQueryDto } from "./version-policy.dto";

function compareVersions(left: string, right: string): number {
  const a = left.split(".").map(Number);
  const b = right.split(".").map(Number);
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] > b[index] ? 1 : -1;
  }
  return 0;
}

@ApiTags("App version")
@Controller("app")
export class AppVersionController {
  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  @Get("version-policy")
  @ApiOperation({ summary: "Read server-enforced minimum app version" })
  @ApiQuery({ name: "platform", enum: ["android", "ios"], required: true })
  @ApiQuery({ name: "version", example: "0.7.0", required: true })
  getPolicy(@Query(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, expectedType: VersionPolicyQueryDto })) query: VersionPolicyQueryDto) {
    const minimumSupportedVersion = this.config.get<string>("MIN_SUPPORTED_APP_VERSION", "0.1.0");
    const latestVersion = this.config.get<string>("LATEST_APP_VERSION", "0.1.0");
    const storeUrl = query.platform === "android"
      ? this.config.get<string>("ANDROID_STORE_URL") || null
      : this.config.get<string>("IOS_STORE_URL") || null;
    return {
      minimumSupportedVersion,
      latestVersion,
      updateRequired: compareVersions(query.version, minimumSupportedVersion) < 0,
      storeUrl,
      message: null,
    };
  }
}
