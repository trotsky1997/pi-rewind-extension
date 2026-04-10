import type { SessionEntry } from "@mariozechner/pi-coding-agent";
import { truncateText } from "./path.js";

export type TextBlockLike = {
  type?: string;
  text?: string;
};

export type ImageBlockLike = {
  type?: string;
};

export type UserMessageEntry = SessionEntry & {
  type: "message";
  message: {
    role: "user";
    content: unknown;
  };
};

export function isUserMessageEntry(entry: SessionEntry): entry is UserMessageEntry {
  return entry.type === "message" && entry.message.role === "user";
}

export function extractUserMessageText(content: unknown): string {
  if (typeof content === "string") {
    return content.trim();
  }

  if (!Array.isArray(content)) return "";

  const parts: string[] = [];
  for (const block of content as Array<TextBlockLike | ImageBlockLike>) {
    if (block?.type === "text" && typeof (block as TextBlockLike).text === "string") {
      const text = (block as TextBlockLike).text?.trim();
      if (text) parts.push(text);
      continue;
    }
    if (block?.type === "image") {
      parts.push("[image]");
    }
  }

  return parts.join(" ").trim();
}

export function buildUserPreview(entry: UserMessageEntry, maxLength: number = 72): string {
  const text = extractUserMessageText(entry.message.content);
  return truncateText(text || "(empty prompt)", maxLength);
}

export function getCurrentUserEntry(branch: readonly SessionEntry[]): UserMessageEntry | undefined {
  for (let index = branch.length - 1; index >= 0; index -= 1) {
    const entry = branch[index];
    if (entry && isUserMessageEntry(entry)) {
      return entry;
    }
  }
  return undefined;
}
