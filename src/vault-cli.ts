import { Command } from "commander";
import readline from "readline";
import path from "path";
import { VaultManager } from "./vault-manager.js";
import { MEMORY_VAULT_NAME } from "./types.js";

/**
 * Helper para perguntar confirmação no terminal (stdin/stdout) nativamente.
 */
function askConfirmation(query: string): Promise<boolean> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    rl.question(query, (answer) => {
      rl.close();
      const ans = answer.trim().toLowerCase();
      resolve(ans === "y" || ans === "yes" || ans === "s" || ans === "sim");
    });
  });
}

/**
 * Formata e imprime uma tabela em formato texto no console.
 */
function printTable(headers: string[], rows: string[][]): void {
  // Calcula a largura máxima necessária para cada coluna
  const colWidths = headers.map((h, i) => {
    const maxVal = rows.reduce((max, row) => Math.max(max, row[i]?.length || 0), 0);
    return Math.max(h.length, maxVal);
  });

  // Imprime cabeçalho
  const headerLine = headers.map((h, i) => h.padEnd(colWidths[i])).join(" | ");
  console.log(headerLine);
  console.log(colWidths.map((w) => "-".repeat(w)).join("-+-"));

  // Imprime as linhas
  rows.forEach((row) => {
    const rowLine = row.map((val, i) => val.padEnd(colWidths[i])).join(" | ");
    console.log(rowLine);
  });
}

/**
 * Registra todos os subcommandos relacionados à gestão de vaults sob o comando pai.
 * 
 * @param program Instância do programa Commander
 */
export function registerVaultCommands(program: Command): void {
  const vaultCmd = program
    .command("vault")
    .description("Gerenciamento de vaults locais e remotas");

  // Subcomando: vault add <source> [name] [-b branch] [-s subpath]
  vaultCmd
    .command("add <source> [name]")
    .description("Adiciona e indexa uma nova vault (caminho local ou URL do GitHub)")
    .option("-b, --branch <branch>", "Branch específica do Git a ser clonada (apenas para GitHub)", "main")
    .option("-s, --subpath <subpath>", "Sub-caminho relativo dentro do repositório/diretório que contém a wiki")
    .action(async (source: string, name: string | undefined, options: { branch: string; subpath?: string }) => {
      try {
        const manager = new VaultManager();
        // I1: Apenas carrega a configuração rápida
        await manager.loadConfig();
        const config = await manager.addVault(source, name, options.branch, options.subpath);
        console.log(
          `✓ Vault '${config.name}' adicionada com sucesso (${config.noteCount} notas, ${config.tagCount} tags, ${config.linkCount} links)`
        );
      } catch (error) {
        console.error(`✗ Erro ao adicionar vault: ${error instanceof Error ? error.message : String(error)}`);
        process.exit(1);
      }
    });

  // Subcomando: vault remove <name> [-f]
  vaultCmd
    .command("remove <name>")
    .description("Remove uma vault cadastrada do índice")
    .option("-f, --force", "Força a remoção sem solicitar confirmação", false)
    .action(async (name: string, options: { force: boolean }) => {
      try {
        const manager = new VaultManager();
        // I1: Apenas carrega a configuração rápida
        await manager.loadConfig();
        
        const vault = manager.getVaultConfig(name);
        if (!vault) {
          console.error(`✗ Erro: Vault '${name}' não encontrada.`);
          process.exit(1);
        }

        if (!options.force) {
          // I2: Impede travamento silencioso em ambientes não-TTY (Docker/CI)
          if (!process.stdin.isTTY) {
            console.error(
              "✗ Erro: Confirmação necessária em ambiente não interativo (não-TTY). Por favor, execute o comando com a opção '--force' para ignorar."
            );
            process.exit(1);
          }

          const typeMsg = vault.type === "github" 
            ? "ATENÇÃO: A pasta clonada com os arquivos de markdown locais será DELETADA do disco."
            : "Obs: Os arquivos físicos locais no diretório original NÃO serão removidos.";
          
          console.log(typeMsg);
          const confirm = await askConfirmation(`Tem certeza de que deseja remover a vault '${name}'? (s/N): `);
          if (!confirm) {
            console.log("Operação cancelada.");
            process.exit(0);
          }
        }

        await manager.removeVault(name);
        console.log(`✓ Vault '${name}' removida com sucesso.`);
      } catch (error) {
        console.error(`✗ Erro ao remover vault: ${error instanceof Error ? error.message : String(error)}`);
        process.exit(1);
      }
    });

  // Subcomando: vault list
  vaultCmd
    .command("list")
    .description("Lista todas as vaults registradas e suas estatísticas")
    .action(async () => {
      try {
        const manager = new VaultManager();
        // I1: Carrega apenas a configuração sem indexar nenhuma nota (desempenho O(1))
        await manager.loadConfig();
        const config = manager.getConfig();

        const headers = ["Nome", "Origem", "Tipo", "Status", "Notas", "Tags", "Último Sync"];
        const rows = config.vaults.map((v) => [
          v.name + (v.offline ? " (Offline)" : ""), // I4: Indicador amigável offline
          v.source,
          v.type,
          v.offline ? "Offline" : "Online", // I4: Status detalhado
          v.noteCount.toString(),
          v.tagCount.toString(),
          v.lastSync ? new Date(v.lastSync).toLocaleString() : "Nunca",
        ]);

        if (config.memoryVault.enabled) {
          const memoryIndex = await manager.getOrBuildIndex(MEMORY_VAULT_NAME);
          const stats = memoryIndex?.config;
          rows.push([
            MEMORY_VAULT_NAME,
            config.memoryVault.path,
            "memory",
            "Online",
            (stats?.noteCount ?? 0).toString(),
            (stats?.tagCount ?? 0).toString(),
            stats?.lastSync ? new Date(stats.lastSync).toLocaleString() : "Nunca",
          ]);
        }

        if (rows.length === 0) {
          console.log("Nenhuma vault registrada. Use 'mcp-vault-reader vault add <source>' para adicionar.");
          return;
        }

        printTable(headers, rows);
      } catch (error) {
        console.error(`✗ Erro ao listar vaults: ${error instanceof Error ? error.message : String(error)}`);
        process.exit(1);
      }
    });

  // Subcomando: vault sync [name]
  vaultCmd
    .command("sync [name]")
    .description("Sincroniza e atualiza os arquivos das vaults cadastradas e reconstrói o índice")
    .action(async (name: string | undefined) => {
      try {
        const manager = new VaultManager();
        // I1: Carrega apenas a configuração rápida
        await manager.loadConfig();

        if (name) {
          console.log(`Sincronizando vault '${name}'...`);
          const stats = await manager.syncVault(name);
          console.log(
            `✓ Sincronização concluída. Notas Adicionadas: ${stats.added}, Removidas: ${stats.removed}, Atualizadas: ${stats.updated}`
          );
        } else {
          console.log("Sincronizando todas as vaults cadastradas...");
          const allStats = await manager.syncAll();
          for (const [vName, stats] of Object.entries(allStats)) {
            console.log(
              `✓ Vault '${vName}' - Adicionadas: ${stats.added}, Removidas: ${stats.removed}, Atualizadas: ${stats.updated}`
            );
          }
        }
      } catch (error) {
        console.error(`✗ Erro ao sincronizar: ${error instanceof Error ? error.message : String(error)}`);
        process.exit(1);
      }
    });

  // Subcomando: vault info <name>
  vaultCmd
    .command("info <name>")
    .description("Exibe estatísticas detalhadas e informações conceituais sobre uma vault")
    .action(async (name: string) => {
      try {
        const manager = new VaultManager();
        // I1: Apenas carrega a configuração
        await manager.loadConfig();
        
        const vault = manager.getVaultConfig(name);
        if (!vault) {
          console.error(`✗ Erro: Vault '${name}' não está cadastrada.`);
          process.exit(1);
        }

        // I1: Indexa sob demanda EXCLUSIVAMENTE a vault consultada
        console.log(`Indexando vault '${name}' para auditoria de informações...`);
        const index = await manager.getOrBuildIndex(name);

        if (!index) {
          console.error(`✗ Erro: Falha ao ler ou indexar a vault '${name}' (ela está offline).`);
          process.exit(1);
        }

        console.log(`=== Estatísticas da Vault: ${vault.name} ===`);
        console.log(`Status:         ${vault.offline ? "OFFLINE" : "ONLINE"}`); // I4
        console.log(`Tipo:         ${vault.type}`);
        console.log(`Fonte original: ${vault.source}`);
        console.log(`Caminho Local:  ${vault.localPath}`);
        if (vault.subPath) {
          console.log(`Sub-caminho:    ${vault.subPath}`);
        }
        if (vault.type === "github" && vault.branch) { // C4: branch pode ser null
          console.log(`Branch:         ${vault.branch}`);
        }
        console.log(`Notas:        ${vault.noteCount}`);
        console.log(`Tags Únicas:  ${vault.tagCount}`);
        console.log(`Links Totais: ${vault.linkCount}`);
        console.log(`Diretórios:   ${index.folders.length}`);
        console.log(`Último Sync:  ${vault.lastSync ? new Date(vault.lastSync).toLocaleString() : "Nunca"}`);
        console.log();

        // 1. Extrai as Top 10 tags ordenadas por ocorrências de notas
        const tagCounts = Array.from(index.tags.entries())
          .map(([tag, noteSet]) => ({ tag, count: noteSet.size }))
          .sort((a, b) => b.count - a.count)
          .slice(0, 10);

        if (tagCounts.length > 0) {
          console.log("--- Top 10 Tags ---");
          tagCounts.forEach(({ tag, count }, idx) => {
            console.log(`${(idx + 1).toString().padStart(2)}. #${tag} (${count} notas)`);
          });
          console.log();
        }

        // 2. Extrai as Top 10 Notas com mais backlinks (mais referenciadas na rede)
        const noteRefCounts = Array.from(index.notes.values())
          .map((note) => {
            const count = index.backlinks.get(note.path)?.size || 0;
            return { title: note.title, path: note.path, count };
          })
          .sort((a, b) => b.count - a.count)
          .slice(0, 10);

        const hasReferencedNotes = noteRefCounts.some((n) => n.count > 0);
        if (hasReferencedNotes) {
          console.log("--- Top 10 Notas Mais Referenciadas (Backlinks) ---");
          noteRefCounts.forEach(({ title, path: notePath, count }, idx) => {
            console.log(
              `${(idx + 1).toString().padStart(2)}. ${title} [${path.basename(notePath)}] (${count} referências)`
            );
          });
          console.log();
        }
      } catch (error) {
        console.error(`✗ Erro ao extrair metadados da vault: ${error instanceof Error ? error.message : String(error)}`);
        process.exit(1);
      }
    });
}
