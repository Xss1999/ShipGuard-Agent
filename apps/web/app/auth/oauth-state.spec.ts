import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildPublicWebUrl,
  buildGitHubAuthorizeUrl,
  codeChallenge,
  isSafeReturnTo,
  randomOauthValue
} from "./oauth-state";

describe("GitHub OAuth state and PKCE helpers", () => {
  it("creates a PKCE code challenge from a verifier", async () => {
    const challenge = await codeChallenge("abcdefghijklmnopqrstuvwxyz0123456789abcdefghi");
    assert.match(challenge, /^[A-Za-z0-9_-]+$/);
    assert.equal(challenge.includes("="), false);
  });

  it("generates random OAuth values and filters unsafe return URLs", () => {
    assert.equal(randomOauthValue().length >= 43, true);
    assert.equal(isSafeReturnTo("/reports/report_123"), true);
    assert.equal(isSafeReturnTo("https://evil.example/reports/report_123"), false);
    assert.equal(isSafeReturnTo("//evil.example/reports/report_123"), false);
  });

  it("builds the GitHub App OAuth authorize URL", async () => {
    const url = await buildGitHubAuthorizeUrl({
      clientId: "client_123",
      redirectUri: "https://shipguard.example/auth/github/callback",
      state: "state_123",
      codeVerifier: "abcdefghijklmnopqrstuvwxyz0123456789abcdefghi"
    });

    assert.equal(url.origin, "https://github.com");
    assert.equal(url.pathname, "/login/oauth/authorize");
    assert.equal(url.searchParams.get("client_id"), "client_123");
    assert.equal(
      url.searchParams.get("redirect_uri"),
      "https://shipguard.example/auth/github/callback"
    );
    assert.equal(url.searchParams.get("state"), "state_123");
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.ok(url.searchParams.get("code_challenge"));
  });

  it("builds app redirects from the configured public web URL", () => {
    const url = buildPublicWebUrl(
      "/reports/report_123",
      "https://shipguard.example/",
      "https://localhost:3000"
    );

    assert.equal(url.href, "https://shipguard.example/reports/report_123");
  });
});
