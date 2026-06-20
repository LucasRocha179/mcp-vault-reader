import { promises as fs } from "fs";
import path from "path";
import os from "os";
import fg from "fast-glob";
import {
  AppConfig,
  isMemoryVaultName,
  MEMORY_VAULT_NAME,
  MemoryVaultConfig,
  VaultConfig,
  VaultIndex,
} from "./types.js";
import { buildIndex } from "./indexer.js";
import { cloneRepo, pullRepo } from "./git.js";
import {
  createVaultNotFoundError,
  createConfigError,
  MCPVaultReaderError,
} from "./error-handler.js";
import { logMessage } from "./logging.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

/**
 * Detecta se a fonte informada para a vault representa um repositório GitHub
 * ou um caminho de diretório local físico.
 */
export function detectVaultType(source: string): "github" | "local" {
  const isGithub =
    source.startsWith("git@") ||
    source.startsWith("http://github.com") ||
    source.startsWith("https://github.com") ||
    source.endsWith(".git");

  return isGithub ? "github" : "local";
}

/**
 * Valida a integridade de um caminho de diretório local físico no disco,
 * garantindo que ele exista e que o processo possua permissão de leitura.
 */
export async function validateLocalPath(localPath: string): Promise<void> {
  try {
    const stats = await fs.stat(localPath);
    if (!stats.isDirectory()) {
      throw new Error(`Caminho '${localPath}' não é um diretório.`);
    }
    await fs.readdir(localPath);
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    throw new Error(`Diretório local inválido ou sem permissão de leitura: ${errorMsg}`);
  }
}

/**
 * Orquestrador central que gerencia o ciclo de vida do estado do servidor,
 * controle de configuração e índices em memória das vaults markdown conectadas.
 */
export class VaultManager {
  private config: AppConfig = { vaults: [], memoryVault: { enabled: true, path: "" } };
  private indexes: Map<string, VaultIndex> = new Map();
  private configDir: string;
  private mcpServer?: McpServer;

  constructor() {
    const homeDir = os.homedir();
    const defaultDir = path.join(homeDir, ".mcp-vault-reader");
    this.configDir = process.env.VAULT_CONFIG_DIR || defaultDir;
  }

  /**
   * Associa a instância do servidor MCP ativa para envio de mensagens de logs estruturadas.
   */
  public setMcpServer(mcpServer: McpServer): void {
    this.mcpServer = mcpServer;
  }

  /**
   * Retorna os defaults da memory vault para o diretório de configuração atual.
   */
  private defaultMemoryVaultConfig(): MemoryVaultConfig {
    return {
      enabled: true,
      path: path.join(this.configDir, "memory"),
    };
  }

  /**
   * Aplica overrides de ambiente sobre a configuração da memory vault carregada.
   */
  private applyMemoryEnvOverrides(): void {
    const enabledEnv = process.env.VAULT_MEMORY_ENABLED;
    if (enabledEnv !== undefined) {
      this.config.memoryVault.enabled = enabledEnv === "true" || enabledEnv === "1";
    }

    const pathEnv = process.env.VAULT_MEMORY_PATH;
    if (pathEnv !== undefined && pathEnv.trim() !== "") {
      this.config.memoryVault.path = path.resolve(pathEnv);
    }
  }

  private createMemoryVaultInternalConfig(memoryPath: string): VaultConfig {
    const resolvedPath = path.resolve(memoryPath).split(path.sep).join("/");
    return {
      name: MEMORY_VAULT_NAME,
      type: "local",
      source: resolvedPath,
      localPath: resolvedPath,
      branch: null,
      lastSync: new Date().toISOString(),
      noteCount: 0,
      tagCount: 0,
      linkCount: 0,
      offline: false,
      subPath: null,
    };
  }

  private updateVaultStatsFromIndex(vaultConfig: VaultConfig, index: VaultIndex): void {
    vaultConfig.noteCount = index.notes.size;
    vaultConfig.tagCount = index.tags.size;
    vaultConfig.linkCount = Array.from(index.notes.values()).reduce(
      (acc, note) => acc + note.links.length,
      0
    );
    vaultConfig.lastSync = new Date().toISOString();
    vaultConfig.offline = false;
  }

  private computeSyncStats(
    oldIndex: VaultIndex | undefined,
    newIndex: VaultIndex
  ): { added: number; removed: number; updated: number } {
    let added = 0;
    let removed = 0;
    let updated = 0;

    if (oldIndex) {
      for (const [notePath, newNote] of newIndex.notes.entries()) {
        const oldNote = oldIndex.notes.get(notePath);
        if (!oldNote) {
          added++;
        } else if (newNote.hash !== oldNote.hash) {
          updated++;
        }
      }

      for (const notePath of oldIndex.notes.keys()) {
        if (!newIndex.notes.has(notePath)) {
          removed++;
        }
      }
    } else {
      added = newIndex.notes.size;
    }

    return { added, removed, updated };
  }

  private async initializeMemoryVault(): Promise<void> {
    const memoryPath = path.resolve(this.config.memoryVault.path);
    this.config.memoryVault.path = memoryPath;

    await fs.mkdir(memoryPath, { recursive: true });

    const vaultConfig = this.createMemoryVaultInternalConfig(memoryPath);
    const index = await buildIndex(memoryPath, vaultConfig);
    this.updateVaultStatsFromIndex(vaultConfig, index);
    index.config = vaultConfig;

    this.indexes.set(MEMORY_VAULT_NAME, index);
    this.log("info", `Vault de memória inicializada (${index.notes.size} notas)`);
  }

  private async syncMemoryVault(): Promise<{ added: number; removed: number; updated: number }> {
    if (!this.config.memoryVault.enabled) {
      throw createVaultNotFoundError(MEMORY_VAULT_NAME);
    }

    const memoryPath = path.resolve(this.config.memoryVault.path);
    this.log("info", `Reindexando vault de memória '${MEMORY_VAULT_NAME}'...`);

    const oldIndex = this.indexes.get(MEMORY_VAULT_NAME);
    const vaultConfig = this.createMemoryVaultInternalConfig(memoryPath);
    const newIndex = await buildIndex(memoryPath, vaultConfig);
    const stats = this.computeSyncStats(oldIndex, newIndex);

    this.updateVaultStatsFromIndex(vaultConfig, newIndex);
    newIndex.config = vaultConfig;
    this.indexes.set(MEMORY_VAULT_NAME, newIndex);

    this.log(
      "info",
      `Sincronização da vault '${MEMORY_VAULT_NAME}' concluída. Notas Adicionadas: ${stats.added}, Removidas: ${stats.removed}, Atualizadas: ${stats.updated}.`
    );

    return stats;
  }

  /**
   * Normaliza uma entrada de vault lida do disco, preenchendo campos adicionados
   * em versões mais recentes do schema e descartando sentinelas legadas.
   */
  private migrateVaultConfig(raw: Record<string, unknown>): VaultConfig {
    const vault = raw as unknown as VaultConfig;
    vault.offline = typeof vault.offline === "boolean" ? vault.offline : false;
    if (vault.type === "local" && (vault.branch === "N/A" || vault.branch === undefined)) {
      vault.branch = null;
    }
    vault.subPath = typeof vault.subPath === "string" ? vault.subPath : null;
    return vault;
  }

  /**
   * Apenas carrega as configurações do config.json do disco sem disparar a indexação das vaults.
   * Útil para comandos CLI que são somente leitura de metadados (ex: vault list).
   */
  public async loadConfig(): Promise<void> {
    try {
      await fs.mkdir(this.configDir, { recursive: true });
      const configPath = path.join(this.configDir, "config.json");

      let configExists = false;
      try {
        await fs.access(configPath);
        configExists = true;
      } catch {
        configExists = false;
      }

      if (!configExists) {
        this.config = { vaults: [], memoryVault: this.defaultMemoryVaultConfig() };
        this.applyMemoryEnvOverrides();
        await this.saveConfig();
        return;
      }

      const rawJson = await fs.readFile(configPath, "utf-8");
      const parsed = JSON.parse(rawJson) as AppConfig;

      if (!parsed || !Array.isArray(parsed.vaults)) {
        throw new Error("config.json malformado: campo 'vaults' ausente ou inválido.");
      }

      const memoryVault =
        parsed.memoryVault &&
        typeof parsed.memoryVault === "object" &&
        typeof parsed.memoryVault.enabled === "boolean" &&
        typeof parsed.memoryVault.path === "string"
          ? parsed.memoryVault
          : this.defaultMemoryVaultConfig();

      this.config = {
        vaults: parsed.vaults
          .filter((v): v is VaultConfig => !!v && typeof v === "object")
          .map((v) => this.migrateVaultConfig(v as unknown as Record<string, unknown>)),
        memoryVault,
      };
      this.applyMemoryEnvOverrides();
    } catch (err) {
      throw createConfigError(
        `Failed to load config file: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  /**
   * Inicializa o diretório de configurações, carrega as configurações globais
   * e reconstrói em memória o índice de todas as vaults ativas na inicialização.
   * Usado prioritariamente na inicialização do servidor MCP.
   */
  public async initialize(): Promise<void> {
    try {
      await this.loadConfig();
      const vaultsDir = path.join(this.configDir, "vaults");
      await fs.mkdir(vaultsDir, { recursive: true });

      this.log("info", `Inicializando VaultManager. Carregadas ${this.config.vaults.length} vaults da configuração.`);

      for (const vault of this.config.vaults) {
        try {
          this.log("info", `Indexando vault '${vault.name}' na inicialização...`);
          await fs.access(vault.localPath);
          
          const indexPath = vault.subPath ? path.join(vault.localPath, vault.subPath) : vault.localPath;
          const index = await buildIndex(indexPath, vault);
          this.indexes.set(vault.name, index);
          vault.offline = false; // Marca como online com sucesso
          
          this.log(
            "info",
            `Vault '${vault.name}' indexada com sucesso (${index.notes.size} notas, ${index.tags.size} tags).`
          );
        } catch (vaultErr) {
          vault.offline = true; // Marca como offline se a indexação falhar (I4)
          this.log(
            "warning",
            `Falha ao indexar a vault '${vault.name}' no caminho '${vault.localPath}'. Ela está offline. Detalhes: ${vaultErr instanceof Error ? vaultErr.message : String(vaultErr)}`
          );
        }
      }

      if (this.config.memoryVault.enabled) {
        try {
          await this.initializeMemoryVault();
        } catch (memoryErr) {
          this.log(
            "warning",
            `Falha ao indexar a vault de memória em '${this.config.memoryVault.path}'. Detalhes: ${memoryErr instanceof Error ? memoryErr.message : String(memoryErr)}`
          );
        }
      }

      // Salva as alterações de status offline
      await this.saveConfig();
    } catch (err) {
      if (err instanceof MCPVaultReaderError) {
        throw err;
      }
      throw createConfigError(
        `Failed to initialize VaultManager environment: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  /**
   * Obtém o índice em memória de uma vault específica de forma sob demanda.
   * Se o índice em memória ainda não tiver sido carregado, executa a indexação.
   * Útil para comandos CLI (ex: vault info) que desejam auditar uma única vault sem indexar todas.
   */
  public async getOrBuildIndex(name: string): Promise<VaultIndex | undefined> {
    if (isMemoryVaultName(name)) {
      if (!this.config.memoryVault.enabled) {
        return undefined;
      }

      let memoryIndex = this.indexes.get(MEMORY_VAULT_NAME);
      if (!memoryIndex) {
        try {
          await this.initializeMemoryVault();
          memoryIndex = this.indexes.get(MEMORY_VAULT_NAME);
        } catch (err) {
          this.log(
            "warning",
            `Falha ao indexar a vault de memória sob demanda: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      }
      return memoryIndex;
    }

    let index = this.indexes.get(name);
    if (!index) {
      const vault = this.getVaultConfig(name);
      if (vault) {
        try {
          await fs.access(vault.localPath);
          const indexPath = vault.subPath ? path.join(vault.localPath, vault.subPath) : vault.localPath;
          index = await buildIndex(indexPath, vault);
          this.indexes.set(name, index);
          if (vault.offline) {
            vault.offline = false;
            await this.saveConfig();
          }
        } catch (err) {
          vault.offline = true;
          await this.saveConfig();
          this.log(
            "warning",
            `Falha ao indexar a vault '${name}' sob demanda: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      }
    }
    return index;
  }

  /**
   * Adiciona e conecta uma nova vault à aplicação.
   * 
   * @param source URL remota git do repositório ou caminho local absoluto da vault
   * @param name Nome identificador amigável. Se omitido, é derivado da fonte.
   * @param branch Branch do repositório a ser clonada (apenas para GitHub)
   */
  public async addVault(source: string, name?: string, branch?: string, subPath?: string): Promise<VaultConfig> {
    if (source.startsWith("-")) {
      throw createConfigError("A fonte da vault (URL ou caminho) não pode começar com um hífen.");
    }
    if (branch && branch.startsWith("-")) {
      throw createConfigError("O nome da branch Git não pode começar com um hífen.");
    }

    let derivedName = name;
    if (!derivedName) {
      const cleanSource = source.replace(/\/$/, "");
      const segment = cleanSource.split("/").pop() || "unnamed-vault";
      derivedName = segment.replace(/\.git$/, "");
    }

    derivedName = derivedName.toLowerCase().replace(/[^a-z0-9-_]/g, "-");

    if (isMemoryVaultName(derivedName)) {
      throw createConfigError("O nome '__memory__' é reservado para a vault de memória interna.");
    }

    const existing = this.config.vaults.find((v) => v.name === derivedName);
    if (existing) {
      throw createConfigError(`A vault com o nome '${derivedName}' já está registrada.`);
    }

    const type = detectVaultType(source);
    let localPath = "";
    
    // C4: Branch passa a ser null para vaults locais em vez do sentinela "N/A"
    const targetBranch = type === "github" ? branch || "main" : null;

    if (type === "github") {
      localPath = path.join(this.configDir, "vaults", derivedName).split(path.sep).join("/");
      this.log("info", `Clonagem da vault '${derivedName}' via git (branch: ${targetBranch || "padrão"})...`);
      await cloneRepo(source, localPath, targetBranch, this.mcpServer);
    } else {
      localPath = path.resolve(source).split(path.sep).join("/");
      this.log("info", `Validando diretório da vault local '${derivedName}'...`);
      await validateLocalPath(localPath);
    }

    // Autodetecção inteligente de subPath se não fornecido
    let targetSubPath = subPath || null;
    if (!targetSubPath) {
      const candidates = ["wiki", "docs", "notes", "vault"];
      try {
        const entries = await fs.readdir(localPath, { withFileTypes: true });
        
        // 1. Procurar .obsidian em alguma subpasta
        for (const entry of entries) {
          if (entry.isDirectory() && !entry.name.startsWith(".")) {
            const obsidianPath = path.join(localPath, entry.name, ".obsidian");
            try {
              const stat = await fs.stat(obsidianPath);
              if (stat.isDirectory()) {
                targetSubPath = entry.name;
                break;
              }
            } catch {}
          }
        }

        // 2. Procurar candidatos padrão que contenham arquivos markdown
        if (!targetSubPath) {
          for (const cand of candidates) {
            const candPath = path.join(localPath, cand);
            try {
              const stat = await fs.stat(candPath);
              if (stat.isDirectory()) {
                const mdFiles = await fg("**/*.md", { cwd: candPath, onlyFiles: true, deep: 2 });
                if (mdFiles.length > 0) {
                  targetSubPath = cand;
                  break;
                }
              }
            } catch {}
          }
        }
      } catch (err) {
        this.log("warning", `Falha ao tentar autodetectar subPath em '${localPath}': ${err}`);
      }
    }

    const vaultConfig: VaultConfig = {
      name: derivedName,
      type,
      source,
      localPath,
      branch: targetBranch,
      lastSync: new Date().toISOString(),
      noteCount: 0,
      tagCount: 0,
      linkCount: 0,
      offline: false,
      subPath: targetSubPath,
    };

    this.log("info", `Construindo índice para a nova vault '${derivedName}'...`);
    const indexPath = vaultConfig.subPath ? path.join(localPath, vaultConfig.subPath) : localPath;
    const index = await buildIndex(indexPath, vaultConfig);
    this.indexes.set(derivedName, index);

    vaultConfig.noteCount = index.notes.size;
    vaultConfig.tagCount = index.tags.size;
    vaultConfig.linkCount = Array.from(index.notes.values()).reduce(
      (acc, note) => acc + note.links.length,
      0
    );

    this.config.vaults.push(vaultConfig);
    await this.saveConfig();

    this.log(
      "info",
      `Vault '${derivedName}' adicionada com sucesso. Notas: ${vaultConfig.noteCount}, Tags: ${vaultConfig.tagCount}`
    );

    return vaultConfig;
  }

  /**
   * Remove uma vault cadastrada.
   * 
   * @param name Nome identificador da vault
   */
  public async removeVault(name: string): Promise<void> {
    if (isMemoryVaultName(name)) {
      throw createConfigError(
        "A vault de memória não pode ser removida via 'vault remove'. Use 'memory disable'."
      );
    }

    const index = this.config.vaults.findIndex((v) => v.name === name);
    if (index === -1) {
      throw createVaultNotFoundError(name);
    }

    const vault = this.config.vaults[index];

    if (vault.type === "github") {
      try {
        this.log("info", `Removendo arquivos físicos clonados no diretório '${vault.localPath}'...`);
        await fs.rm(vault.localPath, { recursive: true, force: true });
      } catch (rmErr) {
        this.log(
          "warning",
          `Falha parcial ao deletar o diretório local '${vault.localPath}': ${rmErr instanceof Error ? rmErr.message : String(rmErr)}`
        );
      }
    } else {
      this.log("info", `Desvinculando vault local '${name}'. Arquivos originais em '${vault.localPath}' permanecem intactos.`);
    }

    this.indexes.delete(name);
    this.config.vaults.splice(index, 1);
    await this.saveConfig();

    this.log("info", `Vault '${name}' removida com sucesso das configurações.`);
  }

  /**
   * Sincroniza uma vault individual executando git pull e swap atômico de índices.
   * 
   * @param name Nome identificador da vault
   */
  public async syncVault(name: string): Promise<{ added: number; removed: number; updated: number }> {
    if (isMemoryVaultName(name)) {
      return this.syncMemoryVault();
    }

    const vaultConfig = this.config.vaults.find((v) => v.name === name);
    if (!vaultConfig) {
      throw createVaultNotFoundError(name);
    }

    const oldIndex = this.indexes.get(name);

    // 1. Atualiza repositório se for GitHub (C1: passamos a branch cadastrada)
    if (vaultConfig.type === "github") {
      this.log("info", `Executando pull no repositório de '${name}' (branch: ${vaultConfig.branch || "padrão"})...`);
      await pullRepo(vaultConfig.localPath, vaultConfig.branch, this.mcpServer);
    } else {
      this.log("info", `Reindexando in-place a vault local '${name}'...`);
      await validateLocalPath(vaultConfig.localPath);
    }

    // 2. Constrói o novo índice em variável temporária
    const indexPath = vaultConfig.subPath ? path.join(vaultConfig.localPath, vaultConfig.subPath) : vaultConfig.localPath;
    const newIndex = await buildIndex(indexPath, vaultConfig);
    const stats = this.computeSyncStats(oldIndex, newIndex);

    // 3. Swap atômico de índices no Map ativo em memória
    this.indexes.set(name, newIndex);
    this.updateVaultStatsFromIndex(vaultConfig, newIndex);

    await this.saveConfig();

    this.log(
      "info",
      `Sincronização da vault '${name}' concluída. Notas Adicionadas: ${stats.added}, Removidas: ${stats.removed}, Atualizadas: ${stats.updated}.`
    );

    return stats;
  }

  /**
   * Sincroniza todas as vaults cadastradas.
   */
  public async syncAll(): Promise<Record<string, { added: number; removed: number; updated: number }>> {
    const stats: Record<string, { added: number; removed: number; updated: number }> = {};
    this.log("info", "Iniciando sincronização de todas as vaults cadastradas...");
    for (const vault of this.config.vaults) {
      try {
        stats[vault.name] = await this.syncVault(vault.name);
      } catch (err) {
        this.log(
          "error",
          `Falha ao sincronizar a vault '${vault.name}': ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    if (this.config.memoryVault.enabled) {
      try {
        stats[MEMORY_VAULT_NAME] = await this.syncMemoryVault();
      } catch (err) {
        this.log(
          "error",
          `Falha ao sincronizar a vault de memória: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    return stats;
  }

  // ==========================================
  // GETTERS DE CONFIGURAÇÃO E ÍNDICES
  // ==========================================

  public getVaultIndex(name: string): VaultIndex | undefined {
    return this.indexes.get(name);
  }

  public getAllIndexes(): Map<string, VaultIndex> {
    return this.indexes;
  }

  public getConfig(): AppConfig {
    return this.config;
  }

  public getVaultConfig(name: string): VaultConfig | undefined {
    return this.config.vaults.find((v) => v.name === name);
  }

  public getMemoryVaultIndex(): VaultIndex | undefined {
    return this.indexes.get(MEMORY_VAULT_NAME);
  }

  public getMemoryConfig(): MemoryVaultConfig {
    return this.config.memoryVault;
  }

  public isMemoryEnabled(): boolean {
    return this.config.memoryVault.enabled;
  }

  public async setMemoryEnabled(enabled: boolean): Promise<void> {
    const previousEnabled = this.config.memoryVault.enabled;
    const previousIndex = this.indexes.get(MEMORY_VAULT_NAME);

    this.config.memoryVault.enabled = enabled;

    try {
      if (enabled) {
        await this.initializeMemoryVault();
      } else {
        this.indexes.delete(MEMORY_VAULT_NAME);
      }
      await this.saveConfig();
    } catch (err) {
      this.config.memoryVault.enabled = previousEnabled;
      if (previousIndex) {
        this.indexes.set(MEMORY_VAULT_NAME, previousIndex);
      } else {
        this.indexes.delete(MEMORY_VAULT_NAME);
      }
      throw err;
    }
  }

  public async setMemoryPath(newPath: string): Promise<void> {
    const previousPath = this.config.memoryVault.path;
    const previousIndex = this.indexes.get(MEMORY_VAULT_NAME);

    this.config.memoryVault.path = path.resolve(newPath);

    try {
      if (this.config.memoryVault.enabled) {
        this.indexes.delete(MEMORY_VAULT_NAME);
        await this.initializeMemoryVault();
      }
      await this.saveConfig();
    } catch (err) {
      this.config.memoryVault.path = previousPath;
      if (previousIndex) {
        this.indexes.set(MEMORY_VAULT_NAME, previousIndex);
      } else {
        this.indexes.delete(MEMORY_VAULT_NAME);
      }
      throw err;
    }
  }

  /**
   * Escreve o arquivo físico config.json com os dados de configurações atuais formatados.
   */
  private async saveConfig(): Promise<void> {
    const configPath = path.join(this.configDir, "config.json");
    await fs.writeFile(configPath, JSON.stringify(this.config, null, 2), "utf-8");
  }

  /**
   * Centralizador de logs que desvia as mensagens para o logger do MCP ou console.
   */
  private log(level: "debug" | "info" | "warning" | "error", message: string): void {
    if (this.mcpServer) {
      logMessage(this.mcpServer, level, message);
    } else {
      console.error(`[${level.toUpperCase()}] ${message}`);
    }
  }
}
