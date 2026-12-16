import { Inject, Injectable, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PAYMENT_PROVIDERS, type PaymentProvider } from "./payment-provider.types";

@Injectable()
export class PaymentProviderRegistry {
  constructor(
    @Inject(PAYMENT_PROVIDERS) private readonly providers: PaymentProvider[],
    private readonly config: ConfigService,
  ) {}

  getDefault(): PaymentProvider {
    const key = this.config.get<string>("PAYMENT_PROVIDER");
    if (!key) {
      throw new ServiceUnavailableException({
        code: "PAYMENT_PROVIDER_NOT_CONFIGURED",
        message: "No payment provider has been selected for this environment.",
      });
    }
    return this.get(key);
  }

  get(key: string): PaymentProvider {
    const provider = this.providers.find((candidate) => candidate.key === key);
    if (!provider) {
      throw new ServiceUnavailableException({
        code: "PAYMENT_PROVIDER_NOT_CONFIGURED",
        message: "The requested payment provider is not configured.",
      });
    }
    return provider;
  }
}
