import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  LoggingLevel,
  SetLevelRequestSchema,
  ListToolsRequestSchema,
  CallToolRequestSchema,
  CallToolResult,
} from "@modelcontextprotocol/sdk/types.js";
import { VaultManager } from "./vault-manager.js";
import {
  AppConfig,
  MEMORY_VAULT_NAME,
  SearchResult,
  VAULT_SEARCH_TOOL,
  VAULT_READ_NOTE_TOOL,
  VAULT_GET_BACKLINKS_TOOL,
  VAULT_GET_GRAPH_TOOL,
  VAULT_GET_RELATED_TOOL,
  VAULT_FOLLOW_LINK_TOOL,
  VAULT_LIST_VAULTS_TOOL,
  VAULT_LIST_NOTES_TOOL,
  VAULT_GET_TAGS_TOOL,
  VAULT_GET_DAILY_NOTES_TOOL,
  VAULT_SYNC_TOOL,
  MEMORY_WRITE_NOTE_TOOL,
  MEMORY_DELETE_NOTE_TOOL,
  MEMORY_SEARCH_TOOL,
  MEMORY_LIST_TOOL,
  MEMORY_STATUS_TOOL,
  MemoryVaultConfig,
  VaultIndex,
  isSearchArgs,
  isReadNoteArgs,
  isGetBacklinksArgs,
  isGetGraphArgs,
  isGetRelatedArgs,
  isFollowLinkArgs,
  isListNotesArgs,
  isGetTagsArgs,
  isGetDailyNotesArgs,
  isSyncArgs,
  isListVaultsArgs,
  isMemoryWriteNoteArgs,
  isMemoryDeleteNoteArgs,
  isMemorySearchArgs,
  isMemoryListArgs,
  isMemoryStatusArgs,
} from "./types.js";
import { search, mergeSearchResults } from "./search-engine.js";
import { getBacklinks, getRelatedNotes, getGraph, resolveWikilink } from "./graph.js";
import { setLogLevel } from "./logging.js";
import { registerResources } from "./resources.js";
import { createHttpServer, startHttpServer } from "./http-server.js";
import {
  createVaultNotFoundError,
  createNoteNotFoundError,
  createMemoryDisabledError,
  MCPVaultReaderError,
} from "./error-handler.js";
import { writeMemoryNote, deleteMemoryNote } from "./memory-manager.js";
import { packageVersion } from "./version.js";

// ==========================================
// FORMATADORES DE RESPOSTA
// ==========================================

type ResponseFormat = "text" | "json";

function formatResponse(format: ResponseFormat | undefined, textContent: string, jsonContent: unknown): CallToolResult {
  const text = format === "json" ? JSON.stringify(jsonContent, null, 2) : textContent;
  return { content: [{ type: "text", text }] };
}

function formatError(message: string): CallToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}

function refreshMemoryVaultStats(index: VaultIndex): void {
  index.config.noteCount = index.notes.size;
  index.config.tagCount = index.tags.size;
  index.config.linkCount = Array.from(index.notes.values()).reduce(
    (acc, note) => acc + note.links.length,
    0
  );
  index.config.lastSync = new Date().toISOString();
}

type MemoryVaultContext =
  | { ok: true; index: VaultIndex; config: MemoryVaultConfig }
  | { ok: false; result: CallToolResult };

function requireMemoryVault(vaultManager: VaultManager): MemoryVaultContext {
  if (!vaultManager.isMemoryEnabled()) {
    return { ok: false, result: formatError(createMemoryDisabledError().message) };
  }

  const index = vaultManager.getMemoryVaultIndex();
  if (!index) {
    return { ok: false, result: formatError("Memory vault index not available.") };
  }

  return { ok: true, index, config: vaultManager.getMemoryConfig() };
}

function formatMemorySearchResults(results: SearchResult[]): string {
  return results
    .map(
      (r) =>
        `• ${r.title}  [${r.path}]  score=${r.score.toFixed(3)}\n` +
        `  tags: ${r.tags.map((t) => "#" + t).join(" ") || "(none)"}\n` +
        `  ${r.snippet}`
    )
    .join("\n\n");
}

// ==========================================
// HANDLERS DAS FERRAMENTAS
// ==========================================

function searchHandler(vaultManager: VaultManager, args: unknown): CallToolResult {
  if (!isSearchArgs(args)) return formatError("Invalid arguments for vault_search.");
  const { query, vault_name, limit, fuzzy, response_format } = args;
  const indexes = vault_name
    ? (() => {
        const idx = vaultManager.getVaultIndex(vault_name);
        return idx ? [[vault_name, idx] as const] : [];
      })()
    : Array.from(vaultManager.getAllIndexes().entries());

  if (vault_name && indexes.length === 0) {
    return formatError(`Vault '${vault_name}' is not registered.`);
  }

  const perVault: SearchResult[][] = indexes.map(([, idx]) =>
    search(idx.searchIndex, query, { limit, fuzzy, prefix: true })
  );
  const merged = mergeSearchResults(perVault, limit ?? 20);

  const text = merged
    .map(
      (r) =>
        `• ${r.title}  [${r.path}]  score=${r.score.toFixed(3)}\n` +
        `  tags: ${r.tags.map((t) => "#" + t).join(" ") || "(none)"}\n` +
        `  ${r.snippet}`
    )
    .join("\n\n");

  return formatResponse(response_format, text || "No results.", merged);
}

function readNoteHandler(vaultManager: VaultManager, args: unknown): CallToolResult {
  if (!isReadNoteArgs(args)) return formatError("Invalid arguments for vault_read_note.");
  const { path, vault_name, response_format } = args;
  const idx = vaultManager.getVaultIndex(vault_name);
  if (!idx) return formatError(`Vault '${vault_name}' is not registered.`);
  const note = idx.notes.get(path);
  if (!note) return formatError(createNoteNotFoundError(path, vault_name).message);
  const payload = { path: note.path, title: note.title, content: note.content, tags: note.tags, headings: note.headings };
  const text = `# ${note.title}\n\nPath: ${note.path}\nTags: ${note.tags.map((t) => "#" + t).join(" ")}\n\n---\n\n${note.content}`;
  return formatResponse(response_format, text, payload);
}

function getBacklinksHandler(vaultManager: VaultManager, args: unknown): CallToolResult {
  if (!isGetBacklinksArgs(args)) return formatError("Invalid arguments for vault_get_backlinks.");
  const { path, vault_name, response_format } = args;
  const idx = vaultManager.getVaultIndex(vault_name);
  if (!idx) return formatError(`Vault '${vault_name}' is not registered.`);
  if (!idx.notes.has(path)) return formatError(createNoteNotFoundError(path, vault_name).message);
  const entries = getBacklinks(idx, path);
  const text =
    entries.length === 0
      ? `No backlinks found for '${path}'.`
      : entries.map((e) => `← ${e.title}  [${e.path}]\n    ${e.context}`).join("\n\n");
  return formatResponse(response_format, text, entries);
}

function getGraphHandler(vaultManager: VaultManager, args: unknown): CallToolResult {
  if (!isGetGraphArgs(args)) return formatError("Invalid arguments for vault_get_graph.");
  const { vault_name, depth, center, max_nodes, response_format } = args;
  const idx = vaultManager.getVaultIndex(vault_name);
  if (!idx) return formatError(`Vault '${vault_name}' is not registered.`);
  const data = getGraph(idx, { depth, center, maxNodes: max_nodes });
  const text =
    `Nodes: ${data.nodes.length}  Edges: ${data.edges.length}` +
    (center ? `\nCenter: ${center}, depth: ${depth ?? 2}` : "");
  return formatResponse(response_format, text, data);
}

function getRelatedHandler(vaultManager: VaultManager, args: unknown): CallToolResult {
  if (!isGetRelatedArgs(args)) return formatError("Invalid arguments for vault_get_related.");
  const { path, vault_name, response_format } = args;
  const idx = vaultManager.getVaultIndex(vault_name);
  if (!idx) return formatError(`Vault '${vault_name}' is not registered.`);
  if (!idx.notes.has(path)) return formatError(createNoteNotFoundError(path, vault_name).message);
  const related = getRelatedNotes(idx, path);
  const text =
    related.length === 0
      ? `No related notes for '${path}'.`
      : related.map((r) => `• ${r.title}  [${r.path}]  (${r.relation}, score=${r.score})`).join("\n");
  return formatResponse(response_format, text, related);
}

function followLinkHandler(vaultManager: VaultManager, args: unknown): CallToolResult {
  if (!isFollowLinkArgs(args)) return formatError("Invalid arguments for vault_follow_link.");
  const { path, link, vault_name, response_format } = args;
  const idx = vaultManager.getVaultIndex(vault_name);
  if (!idx) return formatError(`Vault '${vault_name}' is not registered.`);
  const resolved = resolveWikilink(idx, path, link);
  if (!resolved) {
    return formatError(`Could not resolve link '${link}' from note '${path}'.`);
  }
  const payload = { path: resolved.path, title: resolved.title, content: resolved.content };
  const text = `→ ${resolved.title}\nPath: ${resolved.path}\n\n---\n\n${resolved.content}`;
  return formatResponse(response_format, text, payload);
}

function listVaultsHandler(vaultManager: VaultManager, args: unknown): CallToolResult {
  if (!isListVaultsArgs(args)) return formatError("Invalid arguments for vault_list_vaults.");
  const cfg: AppConfig = vaultManager.getConfig();
  const rows: Array<{
    name: string;
    type: string;
    source: string;
    offline: boolean;
    noteCount: number;
    tagCount: number;
    linkCount: number;
    lastSync: string | null;
  }> = cfg.vaults.map((v) => ({
    name: v.name,
    type: v.type,
    source: v.source,
    offline: v.offline,
    noteCount: v.noteCount,
    tagCount: v.tagCount,
    linkCount: v.linkCount,
    lastSync: v.lastSync,
  }));

  if (vaultManager.isMemoryEnabled()) {
    const memoryIndex = vaultManager.getMemoryVaultIndex();
    const memoryConfig = vaultManager.getMemoryConfig();
    const memoryStats = memoryIndex?.config;
    rows.push({
      name: MEMORY_VAULT_NAME,
      type: "memory",
      source: memoryConfig.path,
      offline: false,
      noteCount: memoryStats?.noteCount ?? memoryIndex?.notes.size ?? 0,
      tagCount: memoryStats?.tagCount ?? memoryIndex?.tags.size ?? 0,
      linkCount: memoryStats?.linkCount ?? 0,
      lastSync: memoryStats?.lastSync ?? null,
    });
  }
  const text =
    rows.length === 0
      ? "No vaults registered."
      : rows
          .map(
            (v) =>
              `• ${v.name}${v.offline ? " (OFFLINE)" : ""}\n` +
              `  type: ${v.type}  notes: ${v.noteCount}  tags: ${v.tagCount}  links: ${v.linkCount}\n` +
              `  source: ${v.source}\n` +
              `  lastSync: ${v.lastSync ? new Date(v.lastSync).toLocaleString() : "never"}`
          )
          .join("\n\n");
  return formatResponse(args.response_format, text, rows);
}

function listNotesHandler(vaultManager: VaultManager, args: unknown): CallToolResult {
  if (!isListNotesArgs(args)) return formatError("Invalid arguments for vault_list_notes.");
  const { vault_name, folder, tag, limit, response_format } = args;
  const idx = vaultManager.getVaultIndex(vault_name);
  if (!idx) return formatError(`Vault '${vault_name}' is not registered.`);

  let notes = Array.from(idx.notes.values());

  if (folder) {
    const folderNorm = folder.endsWith("/") ? folder : folder + "/";
    notes = notes.filter((n) => n.path.startsWith(folderNorm) || n.path === folder);
  }

  if (tag) {
    const tagNorm = tag.toLowerCase();
    const tagPaths = idx.tags.get(tagNorm);
    const pathSet = tagPaths ?? new Set<string>();
    notes = notes.filter((n) => pathSet.has(n.path));
  }

  if (limit && notes.length > limit) {
    notes = notes.slice(0, limit);
  }

  const text =
    notes.length === 0
      ? "No notes matched."
      : notes.map((n) => `• ${n.title}  [${n.path}]`).join("\n");
  return formatResponse(response_format, text, notes.map((n) => ({ path: n.path, title: n.title, tags: n.tags })));
}

function getTagsHandler(vaultManager: VaultManager, args: unknown): CallToolResult {
  if (!isGetTagsArgs(args)) return formatError("Invalid arguments for vault_get_tags.");
  const { vault_name, response_format } = args;
  const idx = vaultManager.getVaultIndex(vault_name);
  if (!idx) return formatError(`Vault '${vault_name}' is not registered.`);

  const tags = Array.from(idx.tags.entries())
    .map(([tag, paths]) => ({ tag, count: paths.size }))
    .sort((a, b) => b.count - a.count);

  const text = tags.length === 0 ? "No tags found." : tags.map((t) => `#${t.tag}  (${t.count})`).join("\n");
  return formatResponse(response_format, text, tags);
}

function getDailyNotesHandler(vaultManager: VaultManager, args: unknown): CallToolResult {
  if (!isGetDailyNotesArgs(args)) return formatError("Invalid arguments for vault_get_daily_notes.");
  const { vault_name, date, limit, response_format } = args;
  const idx = vaultManager.getVaultIndex(vault_name);
  if (!idx) return formatError(`Vault '${vault_name}' is not registered.`);

  const dailyPattern = /^\d{4}-\d{2}-\d{2}/;
  let candidates = Array.from(idx.notes.values()).filter(
    (n) => dailyPattern.test(n.path) || dailyPattern.test(n.title)
  );

  if (date) {
    candidates = candidates.filter((n) => n.path.includes(date) || n.title.includes(date));
  }

  candidates.sort((a, b) => b.path.localeCompare(a.path));
  if (limit && candidates.length > limit) candidates = candidates.slice(0, limit);

  const text =
    candidates.length === 0
      ? "No daily notes found."
      : candidates.map((n) => `• ${n.title}  [${n.path}]`).join("\n");
  return formatResponse(response_format, text, candidates.map((n) => ({ path: n.path, title: n.title })));
}

async function memoryWriteNoteHandler(vaultManager: VaultManager, args: unknown): Promise<CallToolResult> {
  if (!isMemoryWriteNoteArgs(args)) {
    return formatError("Invalid arguments for memory_write_note.");
  }

  const mem = requireMemoryVault(vaultManager);
  if (!mem.ok) return mem.result;

  try {
    const note = await writeMemoryNote(
      mem.config.path,
      args.path,
      args.content,
      { title: args.title, tags: args.tags, source: args.source },
      mem.index
    );
    refreshMemoryVaultStats(mem.index);
    return formatResponse(undefined, `✓ Note written: ${note.path} (${note.title})`, {
      path: note.path,
      title: note.title,
    });
  } catch (err) {
    const msg = err instanceof MCPVaultReaderError ? err.message : String(err);
    return formatError(msg);
  }
}

async function memoryDeleteNoteHandler(vaultManager: VaultManager, args: unknown): Promise<CallToolResult> {
  if (!isMemoryDeleteNoteArgs(args)) {
    return formatError("Invalid arguments for memory_delete_note.");
  }

  const mem = requireMemoryVault(vaultManager);
  if (!mem.ok) return mem.result;

  try {
    await deleteMemoryNote(mem.config.path, args.path, mem.index);
    refreshMemoryVaultStats(mem.index);
    return formatResponse(undefined, `✓ Note deleted: ${args.path}`, { path: args.path });
  } catch (err) {
    const msg = err instanceof MCPVaultReaderError ? err.message : String(err);
    return formatError(msg);
  }
}

function memorySearchHandler(vaultManager: VaultManager, args: unknown): CallToolResult {
  if (!isMemorySearchArgs(args)) {
    return formatError("Invalid arguments for memory_search.");
  }

  const mem = requireMemoryVault(vaultManager);
  if (!mem.ok) return mem.result;

  let results = search(mem.index.searchIndex, args.query, {
    limit: args.limit,
    fuzzy: args.fuzzy,
    prefix: true,
  });

  if (args.tag) {
    const tagNorm = args.tag.toLowerCase();
    results = results.filter((r) => r.tags.map((t) => t.toLowerCase()).includes(tagNorm));
  }

  const text = formatMemorySearchResults(results);
  return formatResponse(undefined, text || "No results.", results);
}

function memoryListHandler(vaultManager: VaultManager, args: unknown): CallToolResult {
  if (!isMemoryListArgs(args)) {
    return formatError("Invalid arguments for memory_list.");
  }

  const mem = requireMemoryVault(vaultManager);
  if (!mem.ok) return mem.result;

  let notes = Array.from(mem.index.notes.values());

  if (args.folder) {
    const folderNorm = args.folder.endsWith("/") ? args.folder : args.folder + "/";
    notes = notes.filter((n) => n.path.startsWith(folderNorm) || n.path === args.folder);
  }

  if (args.tag) {
    const tagNorm = args.tag.toLowerCase();
    const tagPaths = mem.index.tags.get(tagNorm);
    const pathSet = tagPaths ?? new Set<string>();
    notes = notes.filter((n) => pathSet.has(n.path));
  }

  if (args.limit && notes.length > args.limit) {
    notes = notes.slice(0, args.limit);
  }

  const text =
    notes.length === 0
      ? "No notes matched."
      : notes.map((n) => `• ${n.title}  [${n.path}]`).join("\n");

  return formatResponse(
    undefined,
    text,
    notes.map((n) => ({ path: n.path, title: n.title, tags: n.tags }))
  );
}

function memoryStatusHandler(vaultManager: VaultManager, args: unknown): CallToolResult {
  if (!isMemoryStatusArgs(args)) {
    return formatError("Invalid arguments for memory_status.");
  }

  const config = vaultManager.getMemoryConfig();
  const index = vaultManager.getMemoryVaultIndex();
  const stats = index?.config;

  const noteCount = stats?.noteCount ?? index?.notes.size ?? 0;
  const tagCount = stats?.tagCount ?? index?.tags.size ?? 0;
  const linkCount =
    stats?.linkCount ??
    (index
      ? Array.from(index.notes.values()).reduce((acc, note) => acc + note.links.length, 0)
      : 0);

  const text = [
    "🧠 Memory Vault Status",
    `Enabled: ${config.enabled}`,
    `Path: ${config.path}`,
    `Notes: ${noteCount}`,
    `Tags: ${tagCount}`,
    `Links: ${linkCount}`,
  ].join("\n");

  return formatResponse(undefined, text, {
    enabled: config.enabled,
    path: config.path,
    noteCount,
    tagCount,
    linkCount,
  });
}

async function syncHandler(vaultManager: VaultManager, args: unknown): Promise<CallToolResult> {
  if (!isSyncArgs(args)) return formatError("Invalid arguments for vault_sync.");
  const { vault_name, response_format } = args;

  try {
    const stats = vault_name
      ? { [vault_name]: await vaultManager.syncVault(vault_name) }
      : await vaultManager.syncAll();
    const text = Object.entries(stats)
      .map(([name, s]) => `${name}: +${s.added} added, -${s.removed} removed, ~${s.updated} updated`)
      .join("\n");
    return formatResponse(response_format, text || "Nothing to sync.", stats);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (vault_name && /not registered/i.test(msg)) {
      return formatError(createVaultNotFoundError(vault_name).message);
    }
    return formatError(`Sync failed: ${msg}`);
  }
}

// ==========================================
// DISPATCHER
// ==========================================

type ToolDispatcher = (vm: VaultManager, args: unknown) => CallToolResult | Promise<CallToolResult>;

const TOOL_DISPATCHERS: Record<string, ToolDispatcher> = {
  [VAULT_SEARCH_TOOL.name]: searchHandler,
  [VAULT_READ_NOTE_TOOL.name]: readNoteHandler,
  [VAULT_GET_BACKLINKS_TOOL.name]: getBacklinksHandler,
  [VAULT_GET_GRAPH_TOOL.name]: getGraphHandler,
  [VAULT_GET_RELATED_TOOL.name]: getRelatedHandler,
  [VAULT_FOLLOW_LINK_TOOL.name]: followLinkHandler,
  [VAULT_LIST_VAULTS_TOOL.name]: listVaultsHandler,
  [VAULT_LIST_NOTES_TOOL.name]: listNotesHandler,
  [VAULT_GET_TAGS_TOOL.name]: getTagsHandler,
  [VAULT_GET_DAILY_NOTES_TOOL.name]: getDailyNotesHandler,
  [VAULT_SYNC_TOOL.name]: syncHandler,
};

const ALL_TOOLS = [
  VAULT_SEARCH_TOOL,
  VAULT_READ_NOTE_TOOL,
  VAULT_GET_BACKLINKS_TOOL,
  VAULT_GET_GRAPH_TOOL,
  VAULT_GET_RELATED_TOOL,
  VAULT_FOLLOW_LINK_TOOL,
  VAULT_LIST_VAULTS_TOOL,
  VAULT_LIST_NOTES_TOOL,
  VAULT_GET_TAGS_TOOL,
  VAULT_GET_DAILY_NOTES_TOOL,
  VAULT_SYNC_TOOL,
];

const MEMORY_TOOLS = [
  MEMORY_WRITE_NOTE_TOOL,
  MEMORY_DELETE_NOTE_TOOL,
  MEMORY_SEARCH_TOOL,
  MEMORY_LIST_TOOL,
  MEMORY_STATUS_TOOL,
];

const MEMORY_TOOL_DISPATCHERS: Record<string, ToolDispatcher> = {
  [MEMORY_WRITE_NOTE_TOOL.name]: memoryWriteNoteHandler,
  [MEMORY_DELETE_NOTE_TOOL.name]: memoryDeleteNoteHandler,
  [MEMORY_SEARCH_TOOL.name]: memorySearchHandler,
  [MEMORY_LIST_TOOL.name]: memoryListHandler,
  [MEMORY_STATUS_TOOL.name]: memoryStatusHandler,
};

function getActiveTools(vaultManager: VaultManager) {
  return vaultManager.isMemoryEnabled() ? [...ALL_TOOLS, ...MEMORY_TOOLS] : ALL_TOOLS;
}

function getActiveToolDispatchers(_vaultManager: VaultManager): Record<string, ToolDispatcher> {
  return { ...TOOL_DISPATCHERS, ...MEMORY_TOOL_DISPATCHERS };
}

/**
 * Invoca um handler de tool diretamente — exposto para testes de integração.
 */
export async function callToolForTest(
  vaultManager: VaultManager,
  toolName: string,
  args: unknown
): Promise<CallToolResult> {
  const dispatcher = getActiveToolDispatchers(vaultManager)[toolName];
  if (!dispatcher) {
    return formatError(`Unknown tool: ${toolName}`);
  }
  const safeArgs = args && typeof args === "object" ? args : {};
  return await dispatcher(vaultManager, safeArgs);
}

/**
 * Retorna a listagem de tools como o handler ListTools — exposto para testes E2E.
 */
export function listToolsForTest(vaultManager: VaultManager) {
  return getActiveTools(vaultManager);
}

// ==========================================
// CRIAÇÃO DO SERVIDOR MCP
// ==========================================

/**
 * Cria uma nova instância de McpServer com tools, resources e logging registrados.
 * Cada sessão HTTP recebe uma instância própria via factory.
 */
export function createMcpServer(vaultManager: VaultManager): McpServer {
  const server = new McpServer(
    {
      name: "mcp-vault-reader",
      version: packageVersion,
    },
    {
      capabilities: {
        logging: {},
        resources: {},
        tools: {},
      },
    }
  );

  // Associa a referência do servidor MCP para habilitar logs via protocolo (C1)
  vaultManager.setMcpServer(server);

  // Handler de mudança de nível de log
  server.server.setRequestHandler(SetLevelRequestSchema, async (request) => {
    const level = request.params.level as LoggingLevel;
    setLogLevel(level);
    return {};
  });

  // Listagem das tools (11 vault + 5 memory quando habilitada)
  server.server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: getActiveTools(vaultManager),
  }));

  // Dispatcher de chamada
  server.server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    const dispatcher = getActiveToolDispatchers(vaultManager)[name];
    if (!dispatcher) {
      return formatError(`Unknown tool: ${name}`);
    }
    // Validação mínima: garantir que arguments é um objeto
    const safeArgs = args && typeof args === "object" ? args : {};
    return await dispatcher(vaultManager, safeArgs);
  });

  // Registrar resources
  registerResources(server, vaultManager);

  return server;
}

// ==========================================
// MAIN ENTRY POINT
// ==========================================

/**
 * Inicializa o VaultManager, configura o servidor MCP, e conecta via stdio ou HTTP.
 */
export async function main(): Promise<void> {
  const vaultManager = new VaultManager();
  await vaultManager.initialize();

  if (process.env.VAULT_SYNC_ON_START === "true" || process.env.VAULT_SYNC_ON_START === "1") {
    await vaultManager.syncAll();
  }

  const httpPortEnv = process.env.MCP_HTTP_PORT;
  if (httpPortEnv) {
    const port = parseInt(httpPortEnv, 10);
    if (Number.isNaN(port) || port < 0 || port > 65535) {
      throw new Error(`Invalid MCP_HTTP_PORT: ${httpPortEnv}`);
    }
    const host = process.env.MCP_HTTP_HOST || "127.0.0.1"; // I1: Bind host via MCP_HTTP_HOST
    const app = createHttpServer(() => createMcpServer(vaultManager));
    const handle = await startHttpServer(app, port, host);
    console.error(
      `[mcp-vault-reader] HTTP server listening on http://${handle.address.host}:${handle.address.port}`
    );
    console.error(`[mcp-vault-reader] MCP endpoint: http://${handle.address.host}:${handle.address.port}/mcp`);
    console.error(`[mcp-vault-reader] Health: http://${handle.address.host}:${handle.address.port}/health`);

    const shutdown = async () => {
      console.error("[mcp-vault-reader] Shutting down HTTP server...");
      await handle.close();
      process.exit(0);
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
    return;
  }

  const server = createMcpServer(vaultManager);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
