import { Module } from "@nestjs/common";
import { FeatureFlagService } from "./feature-flag.service";
import { LaunchDarklyProvider, NoOpFeatureFlagProvider } from "./launchdarkly-provider";
import { FEATURE_FLAG_PROVIDER } from "./feature-flag.provider";

@Module({
  providers: [
    FeatureFlagService,
    {
      provide: FEATURE_FLAG_PROVIDER,
      useFactory: () => {
        const sdkKey = process.env.LAUNCHDARKLY_SDK_KEY?.trim();
        if (sdkKey) {
          return new LaunchDarklyProvider(sdkKey, process.env.LAUNCHDARKLY_ENVIRONMENT ?? "production");
        }
        return new NoOpFeatureFlagProvider();
      }
    }
  ],
  exports: [FeatureFlagService, FEATURE_FLAG_PROVIDER]
})
export class FeatureFlagModule {}
