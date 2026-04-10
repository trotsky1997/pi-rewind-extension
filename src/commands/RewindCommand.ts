import type { ExtensionCommandContext, SessionEntry } from "@mariozechner/pi-coding-agent";
import type { SnapshotManager } from "../snapshots/SnapshotManager.js";
import type { RestorePlan } from "../snapshots/SnapshotReducer.js";
import { buildUserPreview, isUserMessageEntry, type UserMessageEntry } from "../utils/messages.js";
import { formatTimestamp } from "../utils/path.js";

type RewindChoice = {
  label: string;
  entry: UserMessageEntry;
};

export class RewindCommand {
  constructor(private readonly snapshotManager: SnapshotManager) {}

  async execute(args: string, ctx: ExtensionCommandContext): Promise<void> {
    if (!ctx.hasUI) {
      ctx.ui.notify("/rewind requires interactive mode.", "warning");
      return;
    }

    await ctx.waitForIdle();

    const branch = ctx.sessionManager.getBranch();
    const choices = this.buildChoices(branch, args);
    if (choices.length === 0) {
      ctx.ui.notify(
        args.trim()
          ? `No rewindable prompts matched: ${args.trim()}`
          : "Nothing to rewind to yet.",
        "info",
      );
      return;
    }

    const selectedLabel = await ctx.ui.select("Rewind to before...", choices.map((choice) => choice.label));
    if (!selectedLabel) {
      ctx.ui.notify("Rewind cancelled.", "info");
      return;
    }

    const selected = choices.find((choice) => choice.label === selectedLabel);
    if (!selected) {
      ctx.ui.notify("The selected rewind target was not found.", "error");
      return;
    }

    const restorePlan = this.snapshotManager.buildRestorePlan(branch, selected.entry.id);
    const shouldRestoreCode = await this.chooseRestoreMode(restorePlan, ctx);
    if (shouldRestoreCode === null) {
      ctx.ui.notify("Rewind cancelled.", "info");
      return;
    }

    const result = await ctx.navigateTree(selected.entry.id, { summarize: false });
    if (result.cancelled) {
      ctx.ui.notify("Rewind cancelled.", "info");
      return;
    }

    if (shouldRestoreCode) {
      try {
        await this.snapshotManager.restorePlan(restorePlan, ctx);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        ctx.ui.notify(
          `Conversation rewound, but restoring tracked files failed: ${message}`,
          "error",
        );
        return;
      }
    }

    const restoredText = shouldRestoreCode
      ? ` and restored ${this.describeRestoredCode(restorePlan)}`
      : "";
    ctx.ui.notify(`Rewound to before: ${buildUserPreview(selected.entry, 48)}${restoredText}.`, "info");
  }

  private buildChoices(branch: readonly SessionEntry[], rawFilter: string): RewindChoice[] {
    const filter = rawFilter.trim().toLowerCase();

    return branch
      .filter(isUserMessageEntry)
      .map((entry, index, entries) => ({
        entry,
        label: `${entries.length - index}. ${formatTimestamp(entry.timestamp)}  ${buildUserPreview(entry)}`,
      }))
      .reverse()
      .filter((choice) => {
        if (!filter) return true;
        const haystack = `${choice.label} ${buildUserPreview(choice.entry, 200)}`.toLowerCase();
        return haystack.includes(filter);
      });
  }

  private async chooseRestoreMode(
    restorePlan: RestorePlan,
    ctx: ExtensionCommandContext,
  ): Promise<boolean | null> {
    if (restorePlan.distinctPaths.length === 0 && restorePlan.gitCheckpointCount === 0) {
      return false;
    }

    const filePart = restorePlan.distinctPaths.length === 1
      ? "1 tracked path"
      : `${restorePlan.distinctPaths.length} tracked paths`;
    const gitPart = restorePlan.gitCheckpointCount === 1
      ? "1 git checkpoint"
      : `${restorePlan.gitCheckpointCount} git checkpoints`;
    const codeSummary = restorePlan.gitCheckpointCount > 0
      ? `${filePart}, ${gitPart}`
      : filePart;

    const choice = await ctx.ui.select(
      "Restore code checkpoints too? Git covers repo-tracked bash changes; snapshots cover edit/write paths and new untracked bash files.",
      [
        `Restore conversation and code (${codeSummary})`,
        "Restore conversation only",
        "Cancel",
      ],
    );

    if (!choice || choice === "Cancel") return null;
    return choice.startsWith("Restore conversation and code");
  }

  private describeRestoredCode(restorePlan: RestorePlan): string {
    const parts: string[] = [];

    if (restorePlan.gitCheckpointCount > 0) {
      parts.push(
        restorePlan.gitCheckpointCount === 1
          ? "1 git checkpoint"
          : `${restorePlan.gitCheckpointCount} git checkpoints`,
      );
    }

    if (restorePlan.operations.length > 0) {
      parts.push(
        restorePlan.operations.length === 1
          ? "1 file snapshot"
          : `${restorePlan.operations.length} file snapshots`,
      );
    }

    return parts.join(" + ") || "code checkpoints";
  }
}
