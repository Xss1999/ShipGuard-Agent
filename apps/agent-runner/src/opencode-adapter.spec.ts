import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { OpenCodeCliAdapter } from "./opencode-adapter";

describe("OpenCodeCliAdapter", () => {
  it(
    "returns a timeout result for long-running OpenCode processes",
    { skip: process.platform === "win32" },
    async () => {
      const root = await mkdtemp(join(tmpdir(), "shipguard-opencode-test-"));
      try {
        const command = join(root, "hang-opencode.sh");
        await writeFile(
          command,
          ["#!/bin/sh", "sleep 30 &", "echo $! > child.pid", "wait", ""].join("\n"),
          "utf8"
        );
        await chmod(command, 0o700);

        const adapter = new OpenCodeCliAdapter(command, "shipguard-patch", undefined, 100);
        const result = await adapter.run({ cwd: root, prompt: "test" });

        assert.equal(result.exitCode, null);
        assert.match(result.stderr, /timed out after/);
        assert.ok(result.durationMs < 5_000);

        const childPid = Number(await readFile(join(root, "child.pid"), "utf8"));
        assert.throws(() => process.kill(childPid, 0), /ESRCH/);
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    }
  );
});
