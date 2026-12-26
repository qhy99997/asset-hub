#!/usr/bin/env node
// Unified 3D Asset Hub MCP server (stdio, JSON-RPC 2.0)
// Combines:
//   1. codepawl/asset-gate (in-process): CC0/CC-BY 3D GLBs, Poly Haven HDRIs/PBR, ambientCG, Kenney, Quaternius
//   2. GuangminJu/fab-megascans-mcp (managed stdio child): Quixel Megascans & Fab.com library search/inspect/download
// Plus unified helpers: asset_hub_status, asset_unified_search

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { createLocalServer as createAssetGateServer } from "./vendor/asset-gate/src/stdio.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const FAB_SERVER_PATH = join(__dirname, "vendor", "fab-megascans-mcp", "dist", "server.mjs");
const SUPPORTED_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const SERVER_VERSION = "0.1.0";

const UNIFIED_INSTRUCTIONS = [
  "Unified 3D Asset Hub combining two backends in one MCP server:",
  "1) CC0 / Free GLB & HDRI (no login required, instant URLs): search_assets, get_asset, list_sources, find_elsewhere (Poly Haven, ambientCG, Kenney, Quaternius, Smithsonian, SimReady, Google Scanned Objects).",
  "2) Quixel Megascans & Fab.com library (uses user's browser session): fab_auth_status, fab_login, fab_search, fab_library, fab_inspect, fab_download, fab_cache_list.",
  "3) Unified helpers: asset_hub_status (checks both backends), asset_unified_search (queries both sources together).",
  "Routing: prefer search_assets/get_asset for HDRIs, basic PBR materials, and stylized/game-kit GLBs; prefer fab_search/fab_download for photorealistic Quixel Megascans props, vegetation, architecture, and owned Fab items. Keep every non-CC0 credit line returned by get_asset."
].join(" ");

// --- Managed child MCP client for fab-megascans-mcp ---
class StdioMcpChild {
  constructor(scriptPath, name) {
    this.scriptPath = scriptPath;
    this.name = name;
    this.proc = null;
    this.nextId = 1;
    this.pending = new Map();
    this.initPromise = null;
    this.toolsCache = null;
  }

  ensureStarted() {
    if (this.initPromise) return this.initPromise;
    this.initPromise = this._start().catch((err) => {
      this.initPromise = null;
      throw err;
    });
    return this.initPromise;
  }

  async _start() {
    if (!existsSync(this.scriptPath)) {
      throw new Error(`${this.name} entry point not found: ${this.scriptPath}`);
    }
    const child = spawn(process.execPath, [this.scriptPath], {
      stdio: ["pipe", "pipe", "pipe"],
      env: process.env,
    });
    this.proc = child;

    const rl = createInterface({ input: child.stdout, crlfDelay: Infinity });
    rl.on("line", (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      let msg;
      try {
        msg = JSON.parse(trimmed);
      } catch {
        return;
      }
      if (msg.id !== undefined && msg.id !== null && this.pending.has(msg.id)) {
        const entry = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.error) entry.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else entry.resolve(msg.result);
      }
    });

    child.stderr.on("data", (chunk) => {
      // Forward backend diagnostics to stderr without corrupting stdout JSON-RPC
      process.stderr.write(`[${this.name}] ${chunk}`);
    });

    const rejectAll = (reason) => {
      for (const [, entry] of this.pending) {
        clearTimeout(entry.timer);
        entry.reject(new Error(reason));
      }
      this.pending.clear();
      this.proc = null;
      this.initPromise = null;
      this.toolsCache = null;
    };

    child.on("exit", (code, signal) => rejectAll(`${this.name} exited (code=${code}, signal=${signal})`));
    child.on("error", (err) => rejectAll(`${this.name} error: ${err.message}`));

    await this.request("initialize", {
      protocolVersion: SUPPORTED_VERSIONS[0],
      capabilities: {},
      clientInfo: { name: "asset-hub", version: SERVER_VERSION },
    });
    this.notify("notifications/initialized", {});
  }

  notify(method, params) {
    if (!this.proc?.stdin?.writable) return;
    this.proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
  }

  request(method, params, timeoutMs = 120000) {
    return new Promise((resolve, reject) => {
      if (!this.proc?.stdin?.writable) {
        return reject(new Error(`${this.name} stdin is not writable`));
      }
      const id = this.nextId++;
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`${this.name} request '${method}' timed out after ${timeoutMs}ms`));
        }
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  }

  async listTools() {
    await this.ensureStarted();
    if (!this.toolsCache) {
      const res = await this.request("tools/list", {});
      this.toolsCache = Array.isArray(res?.tools) ? res.tools : [];
    }
    return this.toolsCache;
  }

  async callTool(name, args = {}) {
    await this.ensureStarted();
    return this.request("tools/call", { name, arguments: args });
  }

  close() {
    if (this.proc && !this.proc.killed) {
      try {
        this.proc.stdin.end();
        this.proc.kill();
      } catch {
        // ignore shutdown errors
      }
    }
  }
}

// --- Unified tools defined directly by asset-hub ---
const HUB_TOOLS = [
  {
    name: "asset_hub_status",
    description: "Check health of both backends in Asset Hub: asset-gate (free CC0/HDRI/GLB index) and fab-megascans-mcp (Fab.com / Quixel Megascans session & cache).",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "asset_unified_search",
    description: "Search across both free CC0/CC-BY asset libraries (Poly Haven, ambientCG, Kenney, Quaternius, Smithsonian, SimReady) and Fab.com / Quixel Megascans in parallel. Automatically skips or reports if Fab is not signed in.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Search query, e.g. 'mossy rock', 'brick wall', 'pine tree', 'studio hdri', 'wooden chair 0.8 m'.",
        },
        kind: {
          type: "string",
          enum: ["model", "material", "hdri", "any"],
          description: "Optional asset kind filter (default: 'any').",
        },
        limit: {
          type: "number",
          description: "Max results per backend (default: 6, max: 20).",
        },
        includeFab: {
          type: "boolean",
          description: "Whether to also query Fab.com / Quixel Megascans (default: true).",
        },
        saveThumbnails: {
          type: "boolean",
          description: "Save Fab preview thumbnails locally when available (default: false).",
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
];

function extractTextJson(mcpToolResult) {
  const firstText = mcpToolResult?.content?.find((c) => c.type === "text")?.text;
  if (!firstText) return mcpToolResult;
  try {
    return JSON.parse(firstText);
  } catch {
    return firstText;
  }
}

function mapKindToFabListingType(kind) {
  if (kind === "model") return "3d-model";
  if (kind === "material") return "material";
  if (kind === "hdri") return "hdri";
  return "all";
}

function ok(id, result) {
  return { jsonrpc: "2.0", id, result };
}

function fail(id, code, message) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

async function main() {
  const assetGate = createAssetGateServer();
  const gateToolNames = new Set(assetGate.tools.definitions.map((t) => t.name));
  const fabChild = new StdioMcpChild(FAB_SERVER_PATH, "fab-megascans-mcp");
  const fabToolNames = new Set();

  async function refreshFabToolNames() {
    const tools = await fabChild.listTools();
    fabToolNames.clear();
    for (const t of tools) fabToolNames.add(t.name);
    return tools;
  }

  async function handleUnifiedTool(name, args) {
    if (name === "asset_hub_status") {
      const cacheDir = process.env.ASSET_GATE_CACHE ?? join(homedir(), ".cache", "codepawl-asset-gate");
      const [gateRes, fabRes] = await Promise.allSettled([
        assetGate.tools.call("list_sources", {}),
        fabChild.callTool("fab_auth_status", {}),
      ]);
      const out = {
        assetGate:
          gateRes.status === "fulfilled"
            ? {
                ok: true,
                cacheDir,
                sourceCount: Array.isArray(gateRes.value?.sources) ? gateRes.value.sources.length : null,
                totalAssets: gateRes.value?.total ?? null,
              }
            : { ok: false, cacheDir, error: String(gateRes.reason?.message ?? gateRes.reason) },
        fabMegascans:
          fabRes.status === "fulfilled"
            ? { ok: !fabRes.value?.isError, status: extractTextJson(fabRes.value) }
            : { ok: false, error: String(fabRes.reason?.message ?? fabRes.reason) },
      };
      return { content: [{ type: "text", text: JSON.stringify(out, null, 2) }], isError: false };
    }

    if (name === "asset_unified_search") {
      const query = String(args?.query ?? "").trim();
      if (!query) {
        return { content: [{ type: "text", text: JSON.stringify({ error: "query is required" }) }], isError: true };
      }
      const kind = args?.kind && args.kind !== "any" ? args.kind : undefined;
      const limit = Math.max(1, Math.min(20, Number(args?.limit ?? 6)));
      const includeFab = args?.includeFab !== false;

      const gatePromise = assetGate.tools.call("search_assets", {
        query,
        ...(kind ? { kind } : {}),
        limit,
      });

      const fabPromise = includeFab
        ? fabChild.callTool("fab_search", {
            query,
            listingType: mapKindToFabListingType(kind),
            limit,
            saveThumbnails: Boolean(args?.saveThumbnails),
          })
        : Promise.resolve(null);

      const [gateRes, fabRes] = await Promise.allSettled([gatePromise, fabPromise]);
      const payload = {
        query,
        kind: kind ?? "any",
        freeLibraries:
          gateRes.status === "fulfilled"
            ? gateRes.value
            : { error: String(gateRes.reason?.message ?? gateRes.reason) },
        fabMegascans: !includeFab
          ? { skipped: true }
          : fabRes.status === "fulfilled"
            ? extractTextJson(fabRes.value)
            : { error: String(fabRes.reason?.message ?? fabRes.reason) },
      };
      return { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }], isError: false };
    }

    return null;
  }

  async function handleMessage(msg) {
    if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
      return fail(msg?.id, -32600, "Invalid request");
    }
    if (msg.id === undefined || msg.id === null) return null; // notification
    const params = msg.params ?? {};

    switch (msg.method) {
      case "initialize": {
        const asked = params.protocolVersion;
        const protocolVersion = SUPPORTED_VERSIONS.includes(asked) ? asked : SUPPORTED_VERSIONS[0];
        return ok(msg.id, {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "asset-hub", title: "Unified 3D Asset Hub", version: SERVER_VERSION },
          instructions: UNIFIED_INSTRUCTIONS,
        });
      }
      case "ping":
        return ok(msg.id, {});
      case "resources/list":
        return ok(msg.id, { resources: [] });
      case "prompts/list":
        return ok(msg.id, { prompts: [] });
      case "tools/list": {
        const gateTools = assetGate.tools.definitions;
        let fabTools = [];
        try {
          fabTools = await refreshFabToolNames();
        } catch (err) {
          process.stderr.write(`[asset-hub] warning: failed to list fab tools: ${err.message}\n`);
        }
        return ok(msg.id, { tools: [...HUB_TOOLS, ...gateTools, ...fabTools] });
      }
      case "tools/call": {
        const toolName = params.name;
        const toolArgs = params.arguments ?? {};

        if (HUB_TOOLS.some((t) => t.name === toolName)) {
          try {
            return ok(msg.id, await handleUnifiedTool(toolName, toolArgs));
          } catch (err) {
            return ok(msg.id, { content: [{ type: "text", text: String(err?.message ?? err) }], isError: true });
          }
        }

        if (gateToolNames.has(toolName)) {
          return assetGate.handle(msg);
        }

        if (fabToolNames.size === 0) {
          try {
            await refreshFabToolNames();
          } catch (err) {
            return fail(msg.id, -32603, `fab-megascans-mcp unavailable: ${err.message}`);
          }
        }

        if (fabToolNames.has(toolName)) {
          try {
            const res = await fabChild.callTool(toolName, toolArgs);
            return ok(msg.id, res);
          } catch (err) {
            return ok(msg.id, { content: [{ type: "text", text: String(err?.message ?? err) }], isError: true });
          }
        }

        return fail(msg.id, -32602, `Unknown tool: ${toolName}`);
      }
      default:
        return fail(msg.id, -32601, `Method not found: ${msg.method}`);
    }
  }

  const cleanup = () => {
    fabChild.close();
  };
  process.on("SIGINT", () => {
    cleanup();
    process.exit(0);
  });
  process.on("SIGTERM", () => {
    cleanup();
    process.exit(0);
  });

  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("close", cleanup);

  for await (const line of rl) {
    if (!line.trim()) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      process.stdout.write(JSON.stringify(fail(null, -32700, "Parse error")) + "\n");
      continue;
    }
    Promise.resolve(handleMessage(msg))
      .then((res) => {
        if (res) process.stdout.write(JSON.stringify(res) + "\n");
      })
      .catch((err) => {
        process.stderr.write(`[asset-hub] unhandled error: ${err?.stack ?? err}\n`);
      });
  }
}

main().catch((err) => {
  process.stderr.write(`[asset-hub] fatal: ${err?.stack ?? err}\n`);
  process.exit(1);
});
