import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  createSignedSession,
  readSignedSession,
  ShipGuardSession
} from "./session";

describe("ShipGuard web session cookie", () => {
  const session: ShipGuardSession = {
    githubId: 123,
    login: "alice",
    avatarUrl: "https://avatars.githubusercontent.com/u/123",
    expiresAt: new Date(Date.now() + 60_000).toISOString()
  };

  it("signs and reads a GitHub session without storing an access token", () => {
    const cookie = createSignedSession(session, "session_secret");
    const parsed = readSignedSession(cookie, "session_secret", new Date());

    assert.deepEqual(parsed, session);
    assert.equal(cookie.includes("access_token"), false);
  });

  it("rejects tampered or expired sessions", () => {
    const cookie = createSignedSession(session, "session_secret");
    assert.equal(readSignedSession(`${cookie}tampered`, "session_secret", new Date()), null);

    const expired = createSignedSession(
      {
        ...session,
        expiresAt: new Date(Date.now() - 1_000).toISOString()
      },
      "session_secret"
    );
    assert.equal(readSignedSession(expired, "session_secret", new Date()), null);
  });
});
