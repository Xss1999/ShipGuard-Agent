import { Injectable } from "@nestjs/common";
import { SourceIssue } from "@shipguard/shared";
import { SourceProvider } from "./source-provider.port";

@Injectable()
export class JiraSourceProvider implements SourceProvider {
  readonly type = "jira" as const;

  async fetchIssue(_repoFullName: string, _issueNumber: number): Promise<SourceIssue> {
    throw new Error("Jira integration is not yet implemented");
  }
}
