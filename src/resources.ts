import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { VaultManager } from "./vault-manager.js";

const CONFIG_RESOURCE_URI = "config://server-config";
const HELP_RESOURCE_URI = "help://usage-guide";

/**
 * Markdown de guia de uso exposto como resource help://usage-guide.
 * Documenta as tools disponíveis e exemplos de configuração.
 */
const USAGE_GUIDE_MARKDOWN = `# mcp-vault-reader — Usage Guide

This MCP server exposes your Markdown/Zettelkasten-style vaults (compatible with Obsidian) through up to 16 tools and 2 resources.

## Read-Only Vault Tools (11)

| Tool | Purpose |
|------|---------|
| \`vault_search\` | Full-text search across one or all vaults (includes memory vault when enabled). |
| \`vault_read_note\` | Read a note's content by relative path. |
| \`vault_get_backlinks\` | List notes that link TO a given note. |
| \`vault_get_graph\` | Get the link graph (local or global). |
| \`vault_get_related\` | Find notes related by links, backlinks, or tags. |
| \`vault_follow_link\` | Resolve a wikilink from a source note. |
| \`vault_list_vaults\` | List all registered vaults (includes \`__memory__\` when enabled). |
| \`vault_list_notes\` | List notes with folder/tag filters. |
| \`vault_get_tags\` | List all unique tags. |
| \`vault_get_daily_notes\` | Retrieve daily notes (YYYY-MM-DD format). |
| \`vault_sync\` | Sync one or all vaults (git pull + reindex). |

## Memory Vault Tools (5, when enabled)

The **Memory Vault** (\`__memory__\`) is a local, private vault for persistent LLM knowledge across sessions.
These tools appear in \`ListTools\` only when the memory vault is enabled.

| Tool | Purpose |
|------|---------|
| \`memory_write_note\` | Create or update a markdown note in the memory vault. |
| \`memory_delete_note\` | Delete a note from the memory vault. |
| \`memory_search\` | Search stored knowledge in the memory vault. |
| \`memory_list\` | List memory notes with optional folder/tag filters. |
| \`memory_status\` | Show memory vault status and statistics. |

### Memory Tool Examples

\`\`\`json
// Store user preference
memory_write_note({
  "path": "preferences/coding-style.md",
  "title": "Coding Style",
  "content": "# Coding Style\\n\\nPrefer functional patterns.\\n\\n#typescript",
  "tags": ["preferences", "typescript"],
  "source": "user preference"
})

// Recall from previous session
memory_search({ "query": "coding style", "limit": 5 })

// Read via standard vault tools
vault_read_note({ "vault_name": "__memory__", "path": "preferences/coding-style.md" })
\`\`\`

Default path: \`~/.mcp-vault-reader/memory/\`. Notes use YAML frontmatter and support wikilinks/tags.

## Resources

- \`config://server-config\` — Current server configuration (JSON, includes \`memoryVault\`).
- \`help://usage-guide\` — This document.

## CLI Management

\`\`\`bash
# Vault management (read-only external vaults)
mcp-vault-reader vault add <source> [name] [-b branch]
mcp-vault-reader vault list
mcp-vault-reader vault info <name>
mcp-vault-reader vault sync [name]
mcp-vault-reader vault remove <name> [-f]

# Memory vault (persistent write storage)
mcp-vault-reader memory status
mcp-vault-reader memory enable
mcp-vault-reader memory disable
mcp-vault-reader memory path
mcp-vault-reader memory path ~/custom/memory-dir
\`\`\`

- \`<source>\` can be a GitHub URL (\`https://github.com/user/repo\`) or an absolute local path.
- For local vaults, files are read in-place without copying.
- The name \`__memory__\` is reserved; use \`memory disable\` instead of \`vault remove\`.

## Environment Variables

| Variable | Purpose | Default |
|----------|---------|---------|
| \`VAULT_CONFIG_DIR\` | Directory for \`config.json\` | \`~/.mcp-vault-reader\` |
| \`VAULT_MEMORY_ENABLED\` | Enable/disable memory vault (overrides config) | \`true\` |
| \`VAULT_MEMORY_PATH\` | Memory vault directory (overrides config) | \`~/.mcp-vault-reader/memory\` |
| \`VAULT_SYNC_ON_START\` | Run sync on startup | \`false\` |
| \`MCP_HTTP_PORT\` | Enable HTTP transport on port | (stdio only) |
| \`MCP_HTTP_AUTH_TOKEN\` | Bearer token required for HTTP | (no auth) |
| \`MCP_HTTP_ALLOWED_ORIGINS\` | Comma-separated CORS origins | (none) |
| \`MCP_HTTP_ALLOWED_HOSTS\` | Comma-separated allowed Host headers | \`127.0.0.1,localhost\` |
| \`MCP_HTTP_RATE_LIMIT_MAX\` | Max requests per window | \`100\` |
| \`MCP_HTTP_RATE_LIMIT_WINDOW_MS\` | Rate limit window (ms) | \`60000\` |
| \`MCP_HTTP_HARDEN\` | Enable all security protections | \`false\` |
| \`MCP_HTTP_HOST_VALIDATION\` | Enable Host header validation | \`false\` |
`;

/**
 * Serializa a configuração atual do VaultManager como JSON formatado.
 */
function buildConfigResource(vaultManager: VaultManager): string {
  const config = vaultManager.getConfig();
  return JSON.stringify(config, null, 2);
}

/**
 * Registra os resources estáticos no servidor MCP.
 * O server deve ter capabilities.resources habilitadas.
 */
export function registerResources(server: McpServer, vaultManager: VaultManager): void {
  server.resource(
    "server-config",
    CONFIG_RESOURCE_URI,
    async (uri: URL) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: buildConfigResource(vaultManager),
        },
      ],
    })
  );

  server.resource(
    "usage-guide",
    HELP_RESOURCE_URI,
    async (uri: URL) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "text/markdown",
          text: USAGE_GUIDE_MARKDOWN,
        },
      ],
    })
  );
}
