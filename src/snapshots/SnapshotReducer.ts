import type { SessionEntry } from "@mariozechner/pi-coding-agent";
import {
  cloneTurnSnapshot,
  sanitizeTurnSnapshot,
  type GitCheckpoint,
  type SnapshotFile,
  type TurnSnapshot,
} from "../models/schemas.js";
import { isUserMessageEntry } from "../utils/messages.js";

type CustomEntryLike = SessionEntry & {
  customType?: string;
  data?: unknown;
};

export type RestoreOperation = {
  userEntryId: string;
  file: SnapshotFile;
};

export type GitRestoreOperation = {
  userEntryId: string;
  checkpoint: GitCheckpoint;
};

export type RestorePlan = {
  targetUserEntryId: string;
  operations: RestoreOperation[];
  gitOperations: GitRestoreOperation[];
  distinctPaths: string[];
  gitCheckpointCount: number;
  snapshotUserEntryIds: string[];
};

export function reduceSnapshotsFromBranch(
  entries: readonly SessionEntry[],
  snapshotEntryType: string,
): Map<string, TurnSnapshot> {
  const snapshots = new Map<string, TurnSnapshot>();

  for (const entry of entries) {
    const customEntry = entry as CustomEntryLike;
    if (customEntry.type !== "custom" || customEntry.customType !== snapshotEntryType) {
      continue;
    }

    const snapshot = sanitizeTurnSnapshot(customEntry.data);
    if (!snapshot) continue;
    snapshots.set(snapshot.userEntryId, cloneTurnSnapshot(snapshot));
  }

  return snapshots;
}

export function buildRestorePlan(
  entries: readonly SessionEntry[],
  snapshots: ReadonlyMap<string, TurnSnapshot>,
  targetUserEntryId: string,
): RestorePlan {
  const branchUserIds = entries.filter(isUserMessageEntry).map((entry) => entry.id);
  const targetIndex = branchUserIds.indexOf(targetUserEntryId);
  if (targetIndex === -1) {
    throw new Error("The selected message is no longer on the active branch.");
  }

  const snapshotUserEntryIds = branchUserIds.slice(targetIndex).filter((entryId) => snapshots.has(entryId));
  const operations: RestoreOperation[] = [];
  const gitOperations: GitRestoreOperation[] = [];

  for (let index = snapshotUserEntryIds.length - 1; index >= 0; index -= 1) {
    const userEntryId = snapshotUserEntryIds[index]!;
    const snapshot = snapshots.get(userEntryId);
    if (!snapshot) continue;

    for (const checkpoint of snapshot.gitCheckpoints ?? []) {
      gitOperations.push({
        userEntryId,
        checkpoint: {
          ...checkpoint,
          untrackedCreated: [...checkpoint.untrackedCreated],
        },
      });
    }

    for (const file of snapshot.files) {
      operations.push({ userEntryId, file: { ...file } });
    }
  }

  return {
    targetUserEntryId,
    operations,
    gitOperations,
    distinctPaths: [
      ...new Set([
        ...operations.map((operation) => operation.file.path),
        ...gitOperations.flatMap((operation) => operation.checkpoint.untrackedCreated),
      ]),
    ],
    gitCheckpointCount: gitOperations.length,
    snapshotUserEntryIds,
  };
}
