/**
 * Custom errors and factory functions for mcp-vault-reader
 */

export class MCPVaultReaderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MCPVaultReaderError';
  }
}

export function createVaultNotFoundError(name: string): MCPVaultReaderError {
  return new MCPVaultReaderError(`🗄️ Vault Not Found: Vault '${name}' is not registered or cannot be found.`);
}

export function createNoteNotFoundError(path: string, vaultName: string): MCPVaultReaderError {
  return new MCPVaultReaderError(`📄 Note Not Found: Note '${path}' was not found in vault '${vaultName}'.`);
}

export function createGitCloneError(url: string, error: unknown): MCPVaultReaderError {
  const errorMsg = error instanceof Error ? error.message : String(error);
  return new MCPVaultReaderError(`📥 Git Clone Error: Failed to clone repository from '${url}'. Details: ${errorMsg}`);
}

export function createGitPullError(repoPath: string, error: unknown): MCPVaultReaderError {
  const errorMsg = error instanceof Error ? error.message : String(error);
  return new MCPVaultReaderError(`📥 Git Pull Error: Failed to pull updates in '${repoPath}'. Details: ${errorMsg}`);
}

export function createIndexError(vaultName: string, error: unknown): MCPVaultReaderError {
  const errorMsg = error instanceof Error ? error.message : String(error);
  return new MCPVaultReaderError(`🔍 Index Error: Failed to index vault '${vaultName}'. Details: ${errorMsg}`);
}

export function createWikilinkResolutionError(link: string, fromPath: string): MCPVaultReaderError {
  return new MCPVaultReaderError(`🔗 Wikilink Error: Could not resolve wikilink '${link}' from note '${fromPath}'.`);
}

export function createConfigError(message: string): MCPVaultReaderError {
  return new MCPVaultReaderError(`🔧 Configuration Error: ${message}`);
}

export function createMemoryPathTraversalError(notePath: string): MCPVaultReaderError {
  return new MCPVaultReaderError(
    `🛡️ Memory Path Error: Path '${notePath}' attempts to traverse outside the memory vault directory.`
  );
}

export function createMemoryInvalidPathError(notePath: string): MCPVaultReaderError {
  return new MCPVaultReaderError(
    `📄 Memory Path Error: Path '${notePath}' is not a valid markdown file path. Must end in .md.`
  );
}

export function createMemoryDisabledError(): MCPVaultReaderError {
  return new MCPVaultReaderError(
    "🧠 Memory Vault Error: The persistent memory vault is disabled. Enable it via CLI: mcp-vault-reader memory enable"
  );
}

export function createMemoryNoteNotFoundError(notePath: string): MCPVaultReaderError {
  return new MCPVaultReaderError(
    `📄 Memory Note Not Found: Note '${notePath}' was not found in the memory vault.`
  );
}
