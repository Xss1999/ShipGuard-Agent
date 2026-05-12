export const SOURCE_PROVIDER_REGISTRY = Symbol("SOURCE_PROVIDER_REGISTRY");

export interface SourceProvider {
  type: "github" | "jira" | "linear";
  fetchIssue(repoFullName: string, issueNumber: number): Promise<import("@shipguard/shared").SourceIssue>;
  postComment?(repoFullName: string, issueNumber: number, comment: string): Promise<void>;
}

export class SourceProviderRegistry {
  private readonly providers = new Map<string, SourceProvider>();

  get(type: string): SourceProvider | undefined {
    return this.providers.get(type);
  }

  register(provider: SourceProvider): void {
    this.providers.set(provider.type, provider);
  }
}
