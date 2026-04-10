import {
  isBashToolResult,
  isToolCallEventType,
  type ExtensionAPI,
  type ExtensionContext,
  type ToolCallEvent,
  type ToolResultEvent,
} from "@mariozechner/pi-coding-agent";
import { RewindCommand } from "../commands/RewindCommand.js";
import { SnapshotManager } from "../snapshots/SnapshotManager.js";

export class RewindExtension {
  private readonly snapshotManager: SnapshotManager;
  private readonly rewindCommand: RewindCommand;

  constructor(private readonly pi: ExtensionAPI) {
    this.snapshotManager = new SnapshotManager(pi);
    this.rewindCommand = new RewindCommand(this.snapshotManager);
  }

  register(): void {
    this.pi.registerCommand("rewind", {
      description: "Restore the conversation to before an earlier prompt, with optional tracked file snapshot restore",
      handler: async (args, ctx) => this.rewindCommand.execute(args, ctx),
    });

    this.pi.on("session_start", async (_event, ctx) => {
      this.snapshotManager.rebuildFromBranch(ctx);
    });

    this.pi.on("session_tree", async (_event, ctx) => {
      this.snapshotManager.rebuildFromBranch(ctx);
    });

    this.pi.on("tool_call", async (event, ctx) => {
      await this.handleToolCall(event, ctx);
    });

    this.pi.on("tool_result", async (event) => {
      await this.handleToolResult(event);
    });

    this.pi.on("agent_end", async () => {
      this.snapshotManager.clearPendingBashCaptures();
    });
  }

  private async handleToolCall(event: ToolCallEvent, ctx: ExtensionContext): Promise<void> {
    if (isToolCallEventType("bash", event)) {
      await this.snapshotManager.captureBeforeBash(ctx, event.toolCallId);
      return;
    }

    if (isToolCallEventType("edit", event)) {
      await this.snapshotManager.captureBeforeMutation(ctx, event.input.path);
      return;
    }

    if (isToolCallEventType("write", event)) {
      await this.snapshotManager.captureBeforeMutation(ctx, event.input.path);
    }
  }

  private async handleToolResult(event: ToolResultEvent): Promise<void> {
    if (!isBashToolResult(event)) return;
    await this.snapshotManager.captureAfterBash(event.toolCallId);
  }
}
