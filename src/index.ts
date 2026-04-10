import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { RewindExtension } from "./runtime/RewindExtension.js";

export default function rewindExtension(pi: ExtensionAPI): void {
  new RewindExtension(pi).register();
}
