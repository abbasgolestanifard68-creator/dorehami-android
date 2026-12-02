import "reflect-metadata";
import { ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { ConfigService } from "@nestjs/config";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import helmet from "helmet";
import { AppModule } from "./app.module";
import { ApiExceptionFilter } from "./common/filters/api-exception.filter";
import { requestIdMiddleware } from "./common/http/request-id";

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  const config = app.get(ConfigService);
  app.setGlobalPrefix("v1");
  app.use(helmet());
  if (config.get<boolean>("TRUST_PROXY", false)) {
    // Set only when the service is behind a known single trusted reverse proxy.
    app.getHttpAdapter().getInstance().set("trust proxy", 1);
  }
  app.use(requestIdMiddleware);
  const allowedOrigins = (config.get<string>("CORS_ORIGINS") ?? "").split(",").map((origin) => origin.trim()).filter(Boolean);
  app.enableCors({
    origin: allowedOrigins,
    credentials: false,
    methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "Idempotency-Key"],
  });
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: false },
  }));
  app.useGlobalFilters(new ApiExceptionFilter());
  // Keep API discovery endpoints out of production deployments.
  if (config.get<string>("NODE_ENV") !== "production") {
    const swaggerConfig = new DocumentBuilder()
      .setTitle("Dorehami API")
      .setDescription("Versioned API contract. OTP delivery is not operational until a provider is configured.")
      .setVersion("1.0.0")
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup("docs", app, document, { jsonDocumentUrl: "docs/openapi.json" });
  }
  await app.listen(config.get<number>("PORT", 3000), "0.0.0.0");
}

void bootstrap();
