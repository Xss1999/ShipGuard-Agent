import { Injectable } from "@nestjs/common";
import { SourceIssue } from "@shipguard/shared";
import { SourceProvider } from "./source-provider.port";

@Injectable()
export class LinearSourceProvider implements SourceProvider {
  readonly type = "linear" as const;

  async fetchIssue(_repoFullName: string, _issueNumber: number): Promise<SourceIssue> {
    throw new Error("Linear integration is not yet implemented");
  }
}
