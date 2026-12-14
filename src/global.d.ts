/// <reference types="vite/client" />
import type { VimmiApi } from "../electron/preload";
import type { CanvasApi, CardsApi, ClaudeConnectApi } from "../shared/types";

declare global {
  interface Window {
    /** `claude` only in the Rust desktop app: connecting Vimmi to Claude Code / Claude Desktop (MCP). */
    /** `cards` in the desktop and web apps (not the old Electron build). */
    vimmi: VimmiApi & { claude?: ClaudeConnectApi; cards?: CardsApi; canvas?: CanvasApi };
  }
}
