import { execFile as cbExecFile } from "child_process";
import { promisify } from "util";
import { simpleGit } from "simple-git";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createGitCloneError, createGitPullError, MCPVaultReaderError } from "./error-handler.js";
import { logMessage } from "./logging.js";

const execFile = promisify(cbExecFile);

/**
 * Função utilitária de log que delega as mensagens ao protocolo MCP (caso conectado)
 * ou realiza saída padrão/erro no console (para uso via linha de comando/CLI).
 */
function log(
  mcpServer: McpServer | undefined,
  level: "debug" | "info" | "warning" | "error",
  message: string,
  data?: unknown
): void {
  if (mcpServer) {
    logMessage(mcpServer, level, message, data);
  } else {
    const formattedData = data !== undefined ? ` | ${JSON.stringify(data)}` : "";
    console.error(`[${level.toUpperCase()}] ${message}${formattedData}`);
  }
}

/**
 * Clona um repositório git remoto para o caminho de destino local.
 * Utiliza execFile seguro com array de argumentos para impedir injeção de shell.
 * 
 * @param url URL do repositório GitHub (ex: 'https://github.com/user/repo')
 * @param destPath Caminho absoluto do diretório físico de destino no disco
 * @param branch Branch do repositório a ser clonada (opcional, null se padrão)
 * @param mcpServer Instância opcional do servidor MCP para logs estruturados
 */
export async function cloneRepo(
  url: string,
  destPath: string,
  branch?: string | null,
  mcpServer?: McpServer
): Promise<void> {
  const env = {
    ...process.env,
    GIT_TERMINAL_PROMPT: "0", // Impede prompts interativos no terminal
  };

  log(mcpServer, "info", `Iniciando clonagem do repositório remoto: ${url} para ${destPath}`);

  // 1. Tentativa via GitHub CLI (gh repo clone)
  try {
    log(mcpServer, "debug", `Tentando clonar via GitHub CLI (gh)...`);
    const args = ["repo", "clone", url, destPath];
    if (branch) {
      args.push("--", "-b", branch, "--depth", "1");
    } else {
      // Se a branch não for especificada, deixa o gh decidir e clonar a branch padrão do remote
      args.push("--", "--depth", "1");
    }

    await execFile("gh", args, {
      env,
      timeout: 60000, // Timeout de 60 segundos
    });
    log(mcpServer, "info", `Clonagem concluída com sucesso via GitHub CLI (gh).`);
    return;
  } catch (ghError) {
    log(
      mcpServer,
      "warning",
      `Falha na clonagem via gh. Detalhes: ${ghError instanceof Error ? ghError.message : String(ghError)}. Iniciando fallback com git clone...`
    );
  }

  // 2. Fallback via git clone --depth 1
  try {
    log(mcpServer, "debug", `Tentando clonar via comando git...`);
    const args = ["clone", "--depth", "1"];
    if (branch) {
      args.push("--branch", branch);
    }
    args.push("--", url, destPath);

    await execFile("git", args, {
      env,
      timeout: 60000, // Timeout de 60 segundos
    });
    log(mcpServer, "info", `Clonagem via git clone concluída com sucesso.`);
  } catch (gitError) {
    log(mcpServer, "error", `Erro fatal ao tentar clonar o repositório por ambos os métodos (gh e git).`);
    throw createGitCloneError(url, gitError);
  }
}

/**
 * Executa git pull com estratégia fast-forward no repositório local.
 * Realiza checkout defensivo da branch desejada para garantir que o repositório seja atualizado na branch certa.
 * 
 * @param repoPath Caminho absoluto do repositório local
 * @param branch Branch desejada da vault
 * @param mcpServer Instância opcional do servidor MCP para logs estruturados
 * @returns Objeto com o status de atualização
 */
export async function pullRepo(
  repoPath: string,
  branch?: string | null,
  mcpServer?: McpServer
): Promise<{ updated: boolean }> {
  const env = {
    ...process.env,
    GIT_TERMINAL_PROMPT: "0",
  };

  log(mcpServer, "info", `Buscando atualizações (git pull) em: ${repoPath} (branch: ${branch || "default"})`);

  try {
    const git = simpleGit({
      baseDir: repoPath,
      timeout: { block: 60000 },
    });

    // Checkout defensivo da branch antes de realizar o pull
    if (branch) {
      log(mcpServer, "debug", `Fazendo checkout defensivo da branch '${branch}'...`);
      await git.env(env).checkout(branch);
    }

    const pullResult = await git.env(env).pull(["--ff-only"]);

    // Determina se novos dados foram integrados localmente
    const updated = pullResult.files.length > 0;

    log(mcpServer, "info", `Atualização concluída em '${repoPath}'. Repositório atualizado: ${updated}`);
    return { updated };
  } catch (error) {
    log(mcpServer, "error", `Falha ao executar pull no repositório localizado em '${repoPath}'.`);
    throw createGitPullError(repoPath, error);
  }
}

/**
 * Lê e retorna informações básicas sobre o estado atual do repositório Git.
 * 
 * @param repoPath Caminho absoluto do repositório local
 * @param mcpServer Instância opcional do servidor MCP para logs estruturados
 */
export async function getRepoInfo(
  repoPath: string,
  mcpServer?: McpServer
): Promise<{ branch: string; lastCommit: string; remoteUrl: string }> {
  log(mcpServer, "debug", `Consultando metadados do repositório em: ${repoPath}`);

  try {
    const git = simpleGit({
      baseDir: repoPath,
      timeout: { block: 15000 }, // Timeout rápido para leitura de metadados
    });

    // 1. Branch ativa
    const branchResult = await git.branchLocal();
    const branch = branchResult.current || "unknown";

    // 2. Último commit
    const logResult = await git.log({ maxCount: 1 });
    const lastCommit = logResult.latest
      ? `${logResult.latest.hash.substring(0, 7)} - ${logResult.latest.message}`
      : "No commits found";

    // 3. URL do repositório remoto (origin)
    const remotes = await git.getRemotes(true);
    const origin = remotes.find((r) => r.name === "origin");
    
    // Ajuste de segurança M4 para evitar null pointer
    const remoteUrl = origin ? (origin.refs.fetch ?? "unknown") : "unknown";

    return {
      branch,
      lastCommit,
      remoteUrl,
    };
  } catch (error) {
    log(mcpServer, "error", `Falha ao extrair metadados do repositório em '${repoPath}'.`);
    throw new MCPVaultReaderError(
      `Failed to read repository metadata at '${repoPath}': ${error instanceof Error ? error.message : String(error)}`
    );
  }
}
