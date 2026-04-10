import type { ExtensionContext } from "@mariozechner/pi-coding-agent";
import { withFileMutationQueue } from "@mariozechner/pi-coding-agent";
import { randomUUID } from "node:crypto";
import { chmod, copyFile, mkdir, stat, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { SnapshotFile } from "../models/schemas.js";
import {
  fromTrackingPath,
  isNotFoundError,
  toCanonicalAbsolutePath,
  toTrackingPath,
} from "../utils/path.js";

export class SnapshotStore {
  constructor(
    private readonly rootSegments: readonly string[] = [".pi", "rewind-extension", "snapshots"],
  ) {}

  async captureFile(ctx: ExtensionContext, rawPath: string): Promise<SnapshotFile> {
    const absolutePath = await toCanonicalAbsolutePath(ctx.cwd, rawPath);
    const trackingPath = toTrackingPath(ctx.cwd, absolutePath);

    try {
      const fileStat = await stat(absolutePath);
      const backupId = randomUUID();
      const backupPath = join(this.getSessionRoot(ctx), backupId);
      await mkdir(dirname(backupPath), { recursive: true });
      await copyFile(absolutePath, backupPath);
      await chmod(backupPath, fileStat.mode);
      return { path: trackingPath, backupId, mode: fileStat.mode };
    } catch (error) {
      if (isNotFoundError(error)) {
        return { path: trackingPath, backupId: null };
      }
      throw error;
    }
  }

  async restoreFile(ctx: ExtensionContext, snapshotFile: SnapshotFile): Promise<void> {
    const absolutePath = fromTrackingPath(ctx.cwd, snapshotFile.path);

    await withFileMutationQueue(absolutePath, async () => {
      if (snapshotFile.backupId === null) {
        try {
          await unlink(absolutePath);
        } catch (error) {
          if (!isNotFoundError(error)) throw error;
        }
        return;
      }

      const backupPath = join(this.getSessionRoot(ctx), snapshotFile.backupId);
      await mkdir(dirname(absolutePath), { recursive: true });
      await copyFile(backupPath, absolutePath);
      if (snapshotFile.mode !== undefined) {
        await chmod(absolutePath, snapshotFile.mode);
      }
    });
  }

  private getSessionRoot(ctx: ExtensionContext): string {
    return join(ctx.cwd, ...this.rootSegments, ctx.sessionManager.getSessionId());
  }
}
