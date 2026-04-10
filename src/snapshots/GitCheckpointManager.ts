import type {
	ExtensionAPI,
	ExtensionContext,
} from "@mariozechner/pi-coding-agent";
import type { GitCheckpoint } from "../models/schemas.js";
import { isNotFoundError } from "../utils/path.js";

type PendingBashCapture = {
	userEntryId: string;
	repoRoot: string;
	untrackedBefore: Set<string>;
};

export class GitCheckpointManager {
	private readonly pendingCaptures = new Map<string, PendingBashCapture>();

	constructor(private readonly pi: ExtensionAPI) {}

	async captureBeforeBash(
		ctx: ExtensionContext,
		toolCallId: string,
		userEntryId: string,
		existingCheckpoint?: GitCheckpoint,
	): Promise<GitCheckpoint | null> {
		const repoRoot = await this.findRepoRoot(ctx);
		if (!repoRoot) return null;
		const matchingExisting =
			existingCheckpoint?.repoRoot === repoRoot ? existingCheckpoint : undefined;

		const untrackedBefore = new Set(await this.listUntrackedFiles(repoRoot));
		this.pendingCaptures.set(toolCallId, {
			userEntryId,
			repoRoot,
			untrackedBefore,
		});

		if (matchingExisting) {
			return matchingExisting;
		}

		const ref = await this.createRestoreRef(repoRoot);
		if (!ref) return null;

		return {
			repoRoot,
			ref,
			untrackedCreated: [],
			capturedAt: Date.now(),
		};
	}

	async captureAfterBash(
		toolCallId: string,
	): Promise<{ userEntryId: string; repoRoot: string; untrackedCreated: string[] } | null> {
		const pending = this.pendingCaptures.get(toolCallId);
		this.pendingCaptures.delete(toolCallId);
		if (!pending) return null;

		const untrackedAfter = await this.listUntrackedFiles(pending.repoRoot);
		const untrackedCreated = untrackedAfter.filter(
			(path) => !pending.untrackedBefore.has(path),
		);
		return {
			userEntryId: pending.userEntryId,
			repoRoot: pending.repoRoot,
			untrackedCreated,
		};
	}

	async restoreCheckpoint(
		_ctx: ExtensionContext,
		checkpoint: GitCheckpoint,
	): Promise<void> {
		await this.deleteUntrackedFiles(
			checkpoint.repoRoot,
			checkpoint.untrackedCreated,
		);

		const restore = await this.pi.exec(
			"git",
			["restore", `--source=${checkpoint.ref}`, "--worktree", "--", "."],
			{ cwd: checkpoint.repoRoot, timeout: 30_000 },
		);

		if (restore.code !== 0) {
			throw new Error(
				restore.stderr.trim() || `git restore failed in ${checkpoint.repoRoot}`,
			);
		}
	}

	clearPending(): void {
		this.pendingCaptures.clear();
	}

	private async findRepoRoot(ctx: ExtensionContext): Promise<string | null> {
		const result = await this.pi.exec("git", ["rev-parse", "--show-toplevel"], {
			cwd: ctx.cwd,
			timeout: 10_000,
		});

		if (result.code !== 0) {
			return null;
		}

		const repoRoot = result.stdout.trim();
		return repoRoot || null;
	}

	private async createRestoreRef(repoRoot: string): Promise<string | null> {
		const stash = await this.pi.exec("git", ["stash", "create"], {
			cwd: repoRoot,
			timeout: 20_000,
		});
		const stashRef = stash.stdout.trim();
		if (stashRef) return stashRef;

		const head = await this.pi.exec("git", ["rev-parse", "--verify", "HEAD"], {
			cwd: repoRoot,
			timeout: 10_000,
		});
		const headRef = head.stdout.trim();
		return head.code === 0 && headRef ? headRef : null;
	}

	private async listUntrackedFiles(repoRoot: string): Promise<string[]> {
		const result = await this.pi.exec(
			"git",
			["ls-files", "--others", "--exclude-standard", "-z"],
			{ cwd: repoRoot, timeout: 20_000 },
		);

		if (result.code !== 0 || !result.stdout) {
			return [];
		}

		return result.stdout
			.split("\0")
			.map((entry) => entry.trim())
			.filter(Boolean);
	}

	private async deleteUntrackedFiles(
		repoRoot: string,
		relativePaths: readonly string[],
	): Promise<void> {
		if (relativePaths.length === 0) return;

		const fs = await import("node:fs/promises");
		const path = await import("node:path");

		for (const relativePath of relativePaths) {
			const absolutePath = path.join(repoRoot, relativePath);
			try {
				await fs.unlink(absolutePath);
			} catch (error) {
				if (!isNotFoundError(error)) {
					throw error;
				}
			}
		}
	}
}
