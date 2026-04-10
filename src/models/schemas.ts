import { z } from "zod";

export const SnapshotFileSchema = z.object({
  path: z.string().min(1),
  backupId: z.string().min(1).nullable(),
  mode: z.number().int().nonnegative().optional(),
});

export const GitCheckpointSchema = z.object({
  repoRoot: z.string().min(1),
  ref: z.string().min(1),
  untrackedCreated: z.array(z.string().min(1)).default([]),
  capturedAt: z.number().int().nonnegative(),
});

export const TurnSnapshotSchema = z.object({
  version: z.literal(1),
  userEntryId: z.string().min(1),
  files: z.array(SnapshotFileSchema).default([]),
  gitCheckpoints: z.array(GitCheckpointSchema).default([]),
  updatedAt: z.number().int().nonnegative(),
});

export type SnapshotFile = z.infer<typeof SnapshotFileSchema>;
export type GitCheckpoint = z.infer<typeof GitCheckpointSchema>;
export type TurnSnapshot = z.infer<typeof TurnSnapshotSchema>;

export function createEmptyTurnSnapshot(userEntryId: string): TurnSnapshot {
  return {
    version: 1,
    userEntryId,
    files: [],
    gitCheckpoints: [],
    updatedAt: Date.now(),
  };
}

export function cloneTurnSnapshot(snapshot: TurnSnapshot): TurnSnapshot {
  return {
    version: snapshot.version,
    userEntryId: snapshot.userEntryId,
    files: snapshot.files.map((file) => ({ ...file })),
    gitCheckpoints: snapshot.gitCheckpoints.map((checkpoint) => ({
      ...checkpoint,
      untrackedCreated: [...checkpoint.untrackedCreated],
    })),
    updatedAt: snapshot.updatedAt,
  };
}

export function sanitizeTurnSnapshot(value: unknown): TurnSnapshot | null {
  const parsed = TurnSnapshotSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
