import { Command } from "commander";
import { VaultManager } from "./vault-manager.js";
import { MEMORY_VAULT_NAME } from "./types.js";

/**
 * Registra os subcomandos de gestão da memory vault persistente.
 */
export function registerMemoryCommands(program: Command): void {
  const memoryCmd = program
    .command("memory")
    .description("Gerenciamento da vault de memória persistente (__memory__)");

  memoryCmd
    .command("status")
    .description("Exibe o status e estatísticas da memory vault")
    .action(async () => {
      try {
        const manager = new VaultManager();
        await manager.loadConfig();
        const config = manager.getMemoryConfig();

        console.log(`Status: ${config.enabled ? "Enabled" : "Disabled"}`);
        console.log(`Path: ${config.path}`);

        if (config.enabled) {
          const index = await manager.getOrBuildIndex(MEMORY_VAULT_NAME);
          if (index) {
            const stats = index.config;
            console.log(`Notes: ${stats.noteCount}`);
            console.log(`Tags: ${stats.tagCount}`);
            console.log(`Links: ${stats.linkCount}`);
          } else {
            console.log("Notes: 0");
            console.log("Tags: 0");
            console.log("Links: 0");
          }
        }
      } catch (error) {
        console.error(`✗ Erro ao consultar memory vault: ${error instanceof Error ? error.message : String(error)}`);
        process.exit(1);
      }
    });

  memoryCmd
    .command("enable")
    .description("Habilita a memory vault e indexa o diretório configurado")
    .action(async () => {
      try {
        const manager = new VaultManager();
        await manager.loadConfig();

        if (manager.isMemoryEnabled()) {
          console.log(`Memory vault já está habilitada em '${manager.getMemoryConfig().path}'.`);
          return;
        }

        await manager.setMemoryEnabled(true);
        console.log(`✓ Memory vault habilitada em '${manager.getMemoryConfig().path}'`);
      } catch (error) {
        console.error(`✗ Erro ao habilitar memory vault: ${error instanceof Error ? error.message : String(error)}`);
        process.exit(1);
      }
    });

  memoryCmd
    .command("disable")
    .description("Desabilita a memory vault sem apagar as notas no disco")
    .action(async () => {
      try {
        const manager = new VaultManager();
        await manager.loadConfig();
        const memoryPath = manager.getMemoryConfig().path;

        if (!manager.isMemoryEnabled()) {
          console.log(`Memory vault já está desabilitada. Notas permanecem em '${memoryPath}'.`);
          return;
        }

        await manager.setMemoryEnabled(false);
        console.log(`✓ Memory vault desabilitada. Notas permanecem em '${memoryPath}'.`);
      } catch (error) {
        console.error(`✗ Erro ao desabilitar memory vault: ${error instanceof Error ? error.message : String(error)}`);
        process.exit(1);
      }
    });

  memoryCmd
    .command("path [newPath]")
    .description("Consulta ou altera o diretório da memory vault")
    .action(async (newPath: string | undefined) => {
      try {
        const manager = new VaultManager();
        await manager.loadConfig();

        if (!newPath) {
          console.log(`Path atual: ${manager.getMemoryConfig().path}`);
          return;
        }

        await manager.setMemoryPath(newPath);
        console.log(`✓ Path da memory vault alterado para '${manager.getMemoryConfig().path}'`);
      } catch (error) {
        console.error(`✗ Erro ao alterar path da memory vault: ${error instanceof Error ? error.message : String(error)}`);
        process.exit(1);
      }
    });
}