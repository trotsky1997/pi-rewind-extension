import { describe, expect, it } from "bun:test";
import type { SessionEntry } from "@mariozechner/pi-coding-agent";
import { buildRestorePlan, reduceSnapshotsFromBranch } from "../src/snapshots/SnapshotReducer.js";
import type { TurnSnapshot } from "../src/models/schemas.js";

function userEntry(id: string, timestamp: string, content: string): SessionEntry {
  return {
    type: "message",
    id,
    parentId: null,
    timestamp,
    message: {
      role: "user",
      content,
      timestamp: Date.now(),
    },
  } as unknown as SessionEntry;
}

function snapshotEntry(snapshot: TurnSnapshot): SessionEntry {
  return {
    type: "custom",
    id: `${snapshot.userEntryId}-snapshot-${snapshot.files.length}`,
    parentId: snapshot.userEntryId,
    timestamp: new Date(snapshot.updatedAt).toISOString(),
    customType: "pi-rewind-turn-snapshot",
    data: snapshot,
  } as unknown as SessionEntry;
}

describe("reduceSnapshotsFromBranch", () => {
  it("keeps the latest snapshot update for a user turn", () => {
    const first: TurnSnapshot = {
      version: 1,
      userEntryId: "u1",
      files: [{ path: "src/a.ts", backupId: "a-v1" }],
      gitCheckpoints: [],
      updatedAt: 1,
    };
    const second: TurnSnapshot = {
      version: 1,
      userEntryId: "u1",
      files: [
        { path: "src/a.ts", backupId: "a-v1" },
        { path: "src/b.ts", backupId: "b-v1" },
      ],
      gitCheckpoints: [],
      updatedAt: 2,
    };

    const snapshots = reduceSnapshotsFromBranch(
      [snapshotEntry(first), snapshotEntry(second)],
      "pi-rewind-turn-snapshot",
    );

    expect(snapshots.get("u1")?.files.map((file) => file.path)).toEqual([
      "src/a.ts",
      "src/b.ts",
    ]);
  });
});

describe("buildRestorePlan", () => {
  it("restores later user turns in reverse order", () => {
    const branch = [
      userEntry("u1", "2026-04-10T12:00:00.000Z", "first"),
      userEntry("u2", "2026-04-10T12:01:00.000Z", "second"),
      userEntry("u3", "2026-04-10T12:02:00.000Z", "third"),
    ];
    const snapshots = new Map<string, TurnSnapshot>([
      [
        "u2",
        {
          version: 1,
          userEntryId: "u2",
          files: [{ path: "src/b.ts", backupId: "b-pre-u2" }],
          gitCheckpoints: [],
          updatedAt: 2,
        },
      ],
      [
        "u3",
        {
          version: 1,
          userEntryId: "u3",
          files: [{ path: "src/a.ts", backupId: "a-pre-u3" }],
          gitCheckpoints: [],
          updatedAt: 3,
        },
      ],
    ]);

    const plan = buildRestorePlan(branch, snapshots, "u2");

    expect(plan.snapshotUserEntryIds).toEqual(["u2", "u3"]);
    expect(plan.operations.map((operation) => `${operation.userEntryId}:${operation.file.path}`)).toEqual([
      "u3:src/a.ts",
      "u2:src/b.ts",
    ]);
    expect(plan.distinctPaths).toEqual(["src/a.ts", "src/b.ts"]);
  });

  it("includes git checkpoints before non-git file overlays", () => {
    const branch = [
      userEntry("u1", "2026-04-10T12:00:00.000Z", "first"),
      userEntry("u2", "2026-04-10T12:01:00.000Z", "second"),
    ];
    const snapshots = new Map<string, TurnSnapshot>([
      [
        "u2",
        {
          version: 1,
          userEntryId: "u2",
          files: [{ path: "src/edit.ts", backupId: "edit-pre-u2" }],
          gitCheckpoints: [
            {
              repoRoot: "/repo",
              ref: "abc123",
              untrackedCreated: ["generated.txt"],
              capturedAt: 2,
            },
          ],
          updatedAt: 2,
        },
      ],
    ]);

    const plan = buildRestorePlan(branch, snapshots, "u2");

    expect(plan.gitOperations.map((operation) => operation.checkpoint.ref)).toEqual(["abc123"]);
    expect(plan.operations.map((operation) => operation.file.path)).toEqual(["src/edit.ts"]);
    expect(plan.distinctPaths).toEqual(["src/edit.ts", "generated.txt"]);
    expect(plan.gitCheckpointCount).toBe(1);
  });

  it("throws when the target is not on the active branch", () => {
    const branch = [userEntry("u1", "2026-04-10T12:00:00.000Z", "first")];
    expect(() => buildRestorePlan(branch, new Map(), "missing")).toThrow(
      "The selected message is no longer on the active branch.",
    );
  });
});
