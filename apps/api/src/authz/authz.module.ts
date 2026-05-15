import { Global, Module } from "@nestjs/common";
import {
  GITHUB_REPO_PERMISSION_CHECKER,
  GitHubAppRepoPermissionChecker,
} from "./github-repo-permission-checker";

@Global()
@Module({
  providers: [
    {
      provide: GITHUB_REPO_PERMISSION_CHECKER,
      useClass: GitHubAppRepoPermissionChecker,
    },
  ],
  exports: [GITHUB_REPO_PERMISSION_CHECKER],
})
export class AuthzModule {}
