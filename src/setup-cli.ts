import { Command } from "commander";
import readline from "readline";
import path from "path";
import os from "os";
import fs from "fs/promises";

interface ClientConfigTarget {
  name: string;
  id: string;
  key: "mcpServers" | "servers";
  getPath: () => string;
}

/**
 * Helper para perguntar confirmação no terminal.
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
      resolve(ans === "y" || ans === "yes" || ans === "s" || ans === "sim" || ans === "");
    });
  });
}

/**
 * Retorna a lista de alvos configuráveis de clientes MCP.
 */
function getTargets(): ClientConfigTarget[] {
  const home = os.homedir();
  const isWin = process.platform === "win32";
  const isMac = process.platform === "darwin";

  const getAppData = () => process.env.APPDATA || path.join(home, "AppData", "Roaming");

  return [
    {
      name: "Claude Desktop",
      id: "claude-desktop",
      key: "mcpServers",
      getPath: () => {
        if (isWin) {
          return path.join(getAppData(), "Claude", "claude_desktop_config.json");
        } else if (isMac) {
          return path.join(home, "Library", "Application Support", "Claude", "claude_desktop_config.json");
        } else {
          return path.join(home, ".config", "Claude", "claude_desktop_config.json");
        }
      }
    },
    {
      name: "Claude Code CLI",
      id: "claude-code",
      key: "mcpServers",
      getPath: () => path.join(home, ".claude.json")
    },
    {
      name: "Cursor (Global)",
      id: "cursor",
      key: "mcpServers",
      getPath: () => path.join(home, ".cursor", "mcp.json")
    },
    {
      name: "VS Code Cline",
      id: "cline",
      key: "mcpServers",
      getPath: () => {
        if (isWin) {
          return path.join(getAppData(), "Code", "User", "globalStorage", "saoudrizwan.claude-dev", "settings", "cline_mcp_settings.json");
        } else if (isMac) {
          return path.join(home, "Library", "Application Support", "Code", "User", "globalStorage", "saoudrizwan.claude-dev", "settings", "cline_mcp_settings.json");
        } else {
          return path.join(home, ".config", "Code", "User", "globalStorage", "saoudrizwan.claude-dev", "settings", "cline_mcp_settings.json");
        }
      }
    },
    {
      name: "VS Code Roo Code",
      id: "roo-code",
      key: "mcpServers",
      getPath: () => {
        if (isWin) {
          return path.join(getAppData(), "Code", "User", "globalStorage", "rooveterinaryinc.roo-cline", "settings", "mcp_settings.json");
        } else if (isMac) {
          return path.join(home, "Library", "Application Support", "Code", "User", "globalStorage", "rooveterinaryinc.roo-cline", "settings", "mcp_settings.json");
        } else {
          return path.join(home, ".config", "Code", "User", "globalStorage", "rooveterinaryinc.roo-cline", "settings", "mcp_settings.json");
        }
      }
    },
    {
      name: "VS Code GitHub Copilot",
      id: "copilot",
      key: "servers",
      getPath: () => {
        if (isWin) {
          return path.join(getAppData(), "Code", "User", "mcp.json");
        } else if (isMac) {
          return path.join(home, "Library", "Application Support", "Code", "User", "mcp.json");
        } else {
          return path.join(home, ".config", "Code", "User", "mcp.json");
        }
      }
    }
  ];
}

/**
 * Registra os comandos de auto-setup/configuração automática.
 */
export function registerSetupCommands(program: Command): void {
  program
    .command("init")
    .description("Configura o mcp-vault-reader nos seus clientes de LLM (Claude, Cursor, Cline, Roo Code, Copilot)")
    .option("-g, --global", "Configura para chamar o comando global 'mcp-vault-reader' em vez de npx")
    .option("-l, --local", "Configura para chamar o build local deste projeto (útil para desenvolvimento)")
    .option("-r, --remove", "Remove a configuração do mcp-vault-reader dos arquivos JSON dos clientes")
    .option("-f, --force", "Executa a ação sem solicitar confirmações interativas")
    .option("-c, --client <client>", "Especifica um cliente para configurar (opções: claude-desktop, claude-code, cursor, cline, roo-code, copilot, ou 'all')", "all")
    .action(async (options: { global?: boolean; local?: boolean; remove?: boolean; force?: boolean; client: string }) => {
      try {
        console.log("⚡ Inicializando a configuração automática de clientes MCP...");

        // Definindo o comando do servidor MCP a ser injetado
        let serverCommand = "npx";
        let serverArgs = ["-y", "mcp-vault-reader"];

        if (options.global) {
          serverCommand = "mcp-vault-reader";
          serverArgs = [];
        } else if (options.local) {
          // Resolve o cli.js compilado a partir da pasta atual
          const localPath = path.resolve(process.cwd(), "dist", "cli.js");
          serverCommand = "node";
          serverArgs = [localPath];

          // Verifica se o dist/cli.js existe
          try {
            await fs.access(localPath);
          } catch {
            console.warn(`⚠️  Aviso: O arquivo local em '${localPath}' não foi encontrado. Certifique-se de rodar 'npm run build' primeiro.`);
          }
        }

        const allTargets = getTargets();
        const selectedTargets = options.client === "all"
          ? allTargets
          : allTargets.filter(t => t.id.includes(options.client.toLowerCase()) || options.client.toLowerCase() === t.id);

        if (selectedTargets.length === 0) {
          console.error(`✗ Erro: Cliente especificado '${options.client}' é inválido.\n` +
            `   Opções válidas: claude-desktop, claude-code, cursor, cline, roo-code, copilot, all.`);
          process.exit(1);
        }

        let changesMade = 0;

        for (const target of selectedTargets) {
          const configPath = target.getPath();
          const dirPath = path.dirname(configPath);

          // Para arquivos no nível de root do home (como ~/.claude.json),
          // o diretório pai é o próprio homedir, que sempre existe.
          // Mas nós checamos a existência do arquivo em si se for claude-code.
          // Para outros, checamos se a pasta do aplicativo/extensão existe.
          if (target.id === "claude-code") {
            // Se for Claude Code, configuramos apenas se o arquivo ~/.claude.json
            // já existir ou se o usuário pediu especificamente (não em 'all')
            try {
              await fs.access(configPath);
            } catch {
              if (options.client === "all") {
                // Se estamos fazendo 'all', só criamos ~/.claude.json se o Claude Code estiver de fato em uso
                continue;
              }
            }
          } else {
            try {
              await fs.access(dirPath);
            } catch {
              // Se a pasta não existe, pulamos, pois o cliente correspondente não está instalado
              if (options.client !== "all") {
                console.log(`- ${target.name}: Diretório '${dirPath}' não existe. Pulando.`);
              }
              continue;
            }
          }

          console.log(`\n🔎 Analisando configuração de ${target.name}...`);
          console.log(`   Caminho: ${configPath}`);

          const key = target.key;
          let configObj: Record<string, Record<string, { command: string; args: string[] }>> = {};
          let fileExists = false;

          try {
            const content = await fs.readFile(configPath, "utf-8");
            configObj = JSON.parse(content) as Record<string, Record<string, { command: string; args: string[] }>>;
            fileExists = true;
          } catch (err: unknown) {
            const error = err as NodeJS.ErrnoException;
            if (error.code !== "ENOENT") {
              console.error(`   ✗ Erro ao ler arquivo de configuração de ${target.name}: ${error.message}`);
              continue;
            }
          }

          if (!configObj[key]) {
            configObj[key] = {};
          }

          const existingServer = configObj[key]["mcp-vault-reader"];

          if (options.remove) {
            if (!existingServer) {
              console.log(`   - Já não estava configurado. Nada a fazer.`);
              continue;
            }

            if (!options.force) {
              const confirm = await askConfirmation(`   Tem certeza que deseja REMOVER o mcp-vault-reader de ${target.name}? (S/n): `);
              if (!confirm) {
                console.log(`   - Operação cancelada.`);
                continue;
              }
            }

            delete configObj[key]["mcp-vault-reader"];
            
            // Se o arquivo resultante ficou vazio e não existia antes, ou queremos mantê-lo limpo
            if (Object.keys(configObj).length === 0 && !fileExists) {
              // Não cria um arquivo vazio
            } else {
              await fs.writeFile(configPath, JSON.stringify(configObj, null, 2), "utf-8");
            }
            console.log(`   ✓ Configuração removida com sucesso de ${target.name}.`);
            changesMade++;
          } else {
            // Verificar se as configurações atuais já são iguais
            if (
              existingServer &&
              existingServer.command === serverCommand &&
              JSON.stringify(existingServer.args) === JSON.stringify(serverArgs)
            ) {
              console.log(`   - Já está configurado corretamente com: ${serverCommand} ${serverArgs.join(" ")}`);
              continue;
            }

            if (!options.force) {
              const actionName = existingServer ? "ATUALIZAR" : "ADICIONAR";
              const confirm = await askConfirmation(
                `   Deseja ${actionName} a configuração do mcp-vault-reader no ${target.name}?\n` +
                `   Comando a ser injetado: ${serverCommand} ${serverArgs.join(" ")}\n` +
                `   Confirmar? (S/n): `
              );
              if (!confirm) {
                console.log(`   - Operação cancelada.`);
                continue;
              }
            }

            // Injeta a configuração do servidor
            configObj[key]["mcp-vault-reader"] = {
              command: serverCommand,
              args: serverArgs
            };

            // Certifica de criar diretórios se não existirem
            await fs.mkdir(dirPath, { recursive: true });
            await fs.writeFile(configPath, JSON.stringify(configObj, null, 2), "utf-8");
            console.log(`   ✓ Configuração gravada com sucesso em ${target.name}!`);
            changesMade++;
          }
        }

        console.log("\n==========================================");
        if (changesMade > 0) {
          const actionWord = options.remove ? "removidas" : "aplicadas";
          console.log(`🎉 Sucesso! Configurações ${actionWord} em ${changesMade} cliente(s) MCP.`);
          if (!options.remove) {
            console.log("ℹ️  Importante: Certifique-se de REINICIAR seus clientes de LLM (Cursor, Claude, VS Code) para que as alterações entrem em vigor.");
          }
        } else {
          console.log("ℹ️  Nenhuma alteração foi realizada (clientes já configurados ou pastas não encontradas).");
        }
        console.log("==========================================");

      } catch (error) {
        console.error(`✗ Erro durante a configuração automática: ${error instanceof Error ? error.message : String(error)}`);
        process.exit(1);
      }
    });
}
