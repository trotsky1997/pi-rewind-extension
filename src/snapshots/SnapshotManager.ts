import type { ExtensionAPI, ExtensionContext, SessionEntry } from "@mariozechner/pi-coding-agent";
import {
  cloneTurnSnapshot,
  createEmptyTurnSnapshot,
  type TurnSnapshot,
} from "../models/schemas.js";
import { getCurrentUserEntry } from "../utils/messages.js";
import { toCanonicalAbsolutePath, toTrackingPath } from "../utils/path.js";
import {
  buildRestorePlan,
  reduceSnapshotsFromBranch,
  type RestorePlan,
} from "./SnapshotReducer.js";
import { GitCheckpointManager } from "./GitCheckpointManager.js";
import { SnapshotStore } from "./SnapshotStore.js";

export class SnapshotManager {
  private readonly snapshots = new Map<string, TurnSnapshot>();

  constructor(
    private readonly pi: ExtensionAPI,
    private readonly snapshotStore: SnapshotStore = new SnapshotStore(),
    private readonly gitCheckpointManager: GitCheckpointManager = new GitCheckpointManager(pi),
    private readonly snapshotEntryType: string = "pi-rewind-turn-snapshot",
  ) {}

  rebuildFromBranch(ctx: ExtensionContext): void {
    this.snapshots.clear();
    for (const [userEntryId, snapshot] of reduceSnapshotsFromBranch(
      ctx.sessionManager.getBranch(),
      this.snapshotEntryType,
    )) {
      this.snapshots.set(userEntryId, snapshot);
    }
  }

  async captureBeforeMutation(ctx: ExtensionContext, rawPath: string): Promise<void> {
    const branch = ctx.sessionManager.getBranch();
    const userEntry = getCurrentUserEntry(branch);
    if (!userEntry) return;

    const absolutePath = await toCanonicalAbsolutePath(ctx.cwd, rawPath);
    const trackingPath = toTrackingPath(ctx.cwd, absolutePath);
    const existingSnapshot = this.getOrCreateSnapshot(userEntry.id);

    if (existingSnapshot.files.some((file) => file.path === trackingPath)) {
      return;
    }

    const capturedFile = await this.snapshotStore.captureFile(ctx, absolutePath);
    existingSnapshot.files.push(capturedFile);
    existingSnapshot.updatedAt = Date.now();

    this.snapshots.set(userEntry.id, existingSnapshot);
    this.pi.appendEntry(this.snapshotEntryType, existingSnapshot);
  }

  async captureBeforeBash(ctx: ExtensionContext, toolCallId: string): Promise<void> {
    const branch = ctx.sessionManager.getBranch();
    const userEntry = getCurrentUserEntry(branch);
    if (!userEntry) return;

    const snapshot = this.getOrCreateSnapshot(userEntry.id);
    const existingCheckpoint = snapshot.gitCheckpoints.at(-1);
    const checkpoint = await this.gitCheckpointManager.captureBeforeBash(
      ctx,
      toolCallId,
      userEntry.id,
      existingCheckpoint,
    );
    if (!checkpoint) return;

    if (!existingCheckpoint) {
      snapshot.gitCheckpoints.push(checkpoint);
      snapshot.updatedAt = Date.now();
      this.persistSnapshot(snapshot);
    }
  }

  async captureAfterBash(toolCallId: string): Promise<void> {
    const result = await this.gitCheckpointManager.captureAfterBash(toolCallId);
    if (!result || result.untrackedCreated.length === 0) return;

    const snapshot = this.getOrCreateSnapshot(result.userEntryId);
    const checkpoint = snapshot.gitCheckpoints.find(
      (candidate) => candidate.repoRoot === result.repoRoot,
    );
    if (!checkpoint) return;

    const merged = new Set(checkpoint.untrackedCreated);
    for (const relativePath of result.untrackedCreated) {
      merged.add(relativePath);
    }
    checkpoint.untrackedCreated = [...merged];
    snapshot.updatedAt = Date.now();
    this.persistSnapshot(snapshot);
  }

  buildRestorePlan(branch: readonly SessionEntry[], targetUserEntryId: string): RestorePlan {
    return buildRestorePlan(branch, this.snapshots, targetUserEntryId);
  }

  async restorePlan(plan: RestorePlan, ctx: ExtensionContext): Promise<void> {
    for (const operation of plan.gitOperations) {
      await this.gitCheckpointManager.restoreCheckpoint(ctx, operation.checkpoint);
    }

    for (const operation of plan.operations) {
      await this.snapshotStore.restoreFile(ctx, operation.file);
    }
  }

  clearPendingBashCaptures(): void {
    this.gitCheckpointManager.clearPending();
  }

  private getOrCreateSnapshot(userEntryId: string): TurnSnapshot {
    return this.snapshots.get(userEntryId)
      ? cloneTurnSnapshot(this.snapshots.get(userEntryId)!)
      : createEmptyTurnSnapshot(userEntryId);
  }

  private persistSnapshot(snapshot: TurnSnapshot): void {
    this.snapshots.set(snapshot.userEntryId, snapshot);
    this.pi.appendEntry(this.snapshotEntryType, snapshot);
  }
}
