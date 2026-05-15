import { Global, Module } from "@nestjs/common";
import { GitHubSourceProvider } from "./github-source-provider";
import { JiraClient } from "./jira-client";
import { JiraSourceProvider } from "./jira-source-provider";
import { LinearClient } from "./linear-client";
import { LinearSourceProvider } from "./linear-source-provider";
import { SOURCE_PROVIDER_REGISTRY, SourceProviderRegistry } from "./source-provider.port";

@Global()
@Module({
  providers: [
    GitHubSourceProvider,
    {
      provide: JiraClient,
      useFactory: () => {
        const instanceUrl = process.env.JIRA_INSTANCE_URL?.trim() ?? "";
        const userEmail = process.env.JIRA_USER_EMAIL?.trim() ?? "";
        const apiToken = process.env.JIRA_API_TOKEN?.trim() ?? "";
        return new JiraClient({ instanceUrl, userEmail, apiToken });
      },
    },
    JiraSourceProvider,
    {
      provide: LinearClient,
      useFactory: () => {
        const apiKey = process.env.LINEAR_API_KEY?.trim();
        if (!apiKey) return null;
        return new LinearClient(apiKey);
      },
    },
    LinearSourceProvider,
    {
      provide: SOURCE_PROVIDER_REGISTRY,
      useFactory: (github: GitHubSourceProvider, jira: JiraSourceProvider, linear: LinearSourceProvider) => {
        const registry = new SourceProviderRegistry();
        registry.register(github);
        registry.register(jira);
        registry.register(linear);
        return registry;
      },
      inject: [GitHubSourceProvider, JiraSourceProvider, LinearSourceProvider],
    },
  ],
  exports: [SOURCE_PROVIDER_REGISTRY, GitHubSourceProvider, JiraSourceProvider, LinearSourceProvider],
})
export class IntegrationsModule {}
