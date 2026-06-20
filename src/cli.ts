#!/usr/bin/env node
import { Command } from "commander";
import { main } from "./index.js";
import { registerVaultCommands } from "./vault-cli.js";
import { registerMemoryCommands } from "./memory-cli.js";
import { registerSetupCommands } from "./setup-cli.js";
import { packageVersion } from "./version.js";

const program = new Command();

program
  .name("mcp-vault-reader")
  .description("MCP server for Markdown/Zettelkasten-style vaults (GitHub or local, compatible with Obsidian)")
  .version(packageVersion);

registerVaultCommands(program);
registerMemoryCommands(program);
registerSetupCommands(program);

program
  .command("serve")
  .description("Start the MCP server (stdio by default, or HTTP if MCP_HTTP_PORT is set)")
  .action(async () => {
    await main();
  });

program.action(async () => {
  // Default: se nenhum subcomando, inicia o server
  await main();
});

// Global error handlers
process.on("uncaughtException", (err) => {
  console.error("[mcp-vault-reader] Uncaught exception:", err);
  process.exit(1);
});

process.on("unhandledRejection", (reason) => {
  console.error("[mcp-vault-reader] Unhandled rejection:", reason);
  process.exit(1);
});

program.parseAsync(process.argv).catch((err) => {
  console.error("[mcp-vault-reader] CLI error:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
