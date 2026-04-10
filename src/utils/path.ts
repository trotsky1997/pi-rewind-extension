import { constants } from "node:fs";
import { access, realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";

export function stripToolPathPrefix(rawPath: string): string {
  return rawPath.startsWith("@") ? rawPath.slice(1) : rawPath;
}

export function isNotFoundError(error: unknown): boolean {
  return Boolean(
    error
    && typeof error === "object"
    && "code" in error
    && (error as { code?: string }).code === "ENOENT",
  );
}

export async function toCanonicalAbsolutePath(cwd: string, rawPath: string): Promise<string> {
  const cleaned = stripToolPathPrefix(rawPath.trim());
  const resolved = isAbsolute(cleaned) ? cleaned : resolve(cwd, cleaned);

  try {
    await access(resolved, constants.F_OK);
    return await realpath(resolved);
  } catch (error) {
    if (isNotFoundError(error)) return resolved;
    throw error;
  }
}

export function toTrackingPath(cwd: string, absolutePath: string): string {
  const rel = relative(cwd, absolutePath);
  if (!rel.startsWith("..") && !isAbsolute(rel)) {
    return rel || absolutePath;
  }
  return absolutePath;
}

export function fromTrackingPath(cwd: string, trackingPath: string): string {
  return isAbsolute(trackingPath) ? trackingPath : resolve(cwd, trackingPath);
}

export function formatTimestamp(value: string | number | Date): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "unknown time";
  return date.toISOString().replace("T", " ").slice(0, 16);
}

export function truncateText(text: string, maxLength: number = 72): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}
