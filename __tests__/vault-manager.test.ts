import { promises as fs } from "fs";
import path from "path";
import os from "os";
import { VaultManager, detectVaultType, validateLocalPath } from "../src/vault-manager.js";
import { FIXTURES_VAULT_PATH } from "./test-utils.js";
import { MCPVaultReaderError } from "../src/error-handler.js";

const TEST_VAULT_PATH = FIXTURES_VAULT_PATH;

export async function runVaultManagerTests(): Promise<{ passed: number; failed: number }> {
  const counts = { passed: 0, failed: 0 };

  console.log("\n  Vault Manager Tests");

  // Test detectVaultType
  await (async () => {
    try {
      assertEqual(detectVaultType("https://github.com/user/repo"), "github");
      assertEqual(detectVaultType("http://github.com/user/repo"), "github");
      assertEqual(detectVaultType("git@github.com:user/repo.git"), "github");
      assertEqual(detectVaultType("https://github.com/user/repo.git"), "github");
      assertEqual(detectVaultType("/home/user/vault"), "local");
      assertEqual(detectVaultType("./relative/path"), "local");
      assertEqual(detectVaultType("~/Documents/vault"), "local");

      console.log("    ✓ detectVaultType - correctly identifies GitHub vs local sources");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ detectVaultType - correctly identifies GitHub vs local sources: ${err}`);
      counts.failed++;
    }
  })();

  // Test validateLocalPath with valid directory
  await (async () => {
    try {
      await validateLocalPath(TEST_VAULT_PATH);
      console.log("    ✓ validateLocalPath - accepts valid directory");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ validateLocalPath - accepts valid directory: ${err}`);
      counts.failed++;
    }
  })();

  // Test validateLocalPath with non-existent directory
  await (async () => {
    try {
      let threw = false;
      try {
        await validateLocalPath("/non/existent/path/that/does/not/exist");
      } catch {
        threw = true;
      }
      assert(threw, "Should throw for non-existent path");
      console.log("    ✓ validateLocalPath - rejects non-existent directory");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ validateLocalPath - rejects non-existent directory: ${err}`);
      counts.failed++;
    }
  })();

  // Test VaultManager initialize with temp config
  await (async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-vault-test-"));
    const originalEnv = process.env.VAULT_CONFIG_DIR;

    try {
      process.env.VAULT_CONFIG_DIR = tmpDir;
      const manager = new VaultManager();
      await manager.initialize();

      const config = manager.getConfig();
      assert(Array.isArray(config.vaults), "Config should have vaults array");
      assertEqual(config.vaults.length, 0, "Should start with no vaults");

      const configPath = path.join(tmpDir, "config.json");
      const exists = await fs.access(configPath).then(() => true).catch(() => false);
      assert(exists, "Should create config.json file");

      console.log("    ✓ VaultManager.initialize - creates config dir and empty config");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ VaultManager.initialize - creates config dir and empty config: ${err}`);
      counts.failed++;
    } finally {
      process.env.VAULT_CONFIG_DIR = originalEnv;
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  })();

  // Test VaultManager addVault with local path
  await (async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-vault-test-"));
    const originalEnv = process.env.VAULT_CONFIG_DIR;

    try {
      process.env.VAULT_CONFIG_DIR = tmpDir;
      const manager = new VaultManager();
      await manager.initialize();

      const vaultConfig = await manager.addVault(TEST_VAULT_PATH, "test-vault");

      assertEqual(vaultConfig.name, "test-vault");
      assertEqual(vaultConfig.type, "local");
      assert(vaultConfig.noteCount > 0, "Should have indexed notes");
      assert(vaultConfig.tagCount > 0, "Should have indexed tags");
      assert(vaultConfig.lastSync !== null, "Should have lastSync set");

      const index = manager.getVaultIndex("test-vault");
      assert(index !== undefined, "Should have index in memory");
      assert(index!.notes.size > 0, "Index should have notes");

      console.log("    ✓ VaultManager.addVault - adds local vault and indexes it");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ VaultManager.addVault - adds local vault and indexes it: ${err}`);
      counts.failed++;
    } finally {
      process.env.VAULT_CONFIG_DIR = originalEnv;
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  })();

  // Test VaultManager addVault duplicate name
  await (async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-vault-test-"));
    const originalEnv = process.env.VAULT_CONFIG_DIR;

    try {
      process.env.VAULT_CONFIG_DIR = tmpDir;
      const manager = new VaultManager();
      await manager.initialize();

      await manager.addVault(TEST_VAULT_PATH, "test-vault");

      let threw = false;
      try {
        await manager.addVault(TEST_VAULT_PATH, "test-vault");
      } catch (err) {
        threw = err instanceof MCPVaultReaderError;
      }
      assert(threw, "Should throw MCPVaultReaderError for duplicate name");

      console.log("    ✓ VaultManager.addVault - rejects duplicate vault name");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ VaultManager.addVault - rejects duplicate vault name: ${err}`);
      counts.failed++;
    } finally {
      process.env.VAULT_CONFIG_DIR = originalEnv;
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  })();

  // Test VaultManager removeVault
  await (async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-vault-test-"));
    const originalEnv = process.env.VAULT_CONFIG_DIR;

    try {
      process.env.VAULT_CONFIG_DIR = tmpDir;
      const manager = new VaultManager();
      await manager.initialize();

      await manager.addVault(TEST_VAULT_PATH, "test-vault");
      assert(manager.getVaultIndex("test-vault") !== undefined, "Vault should exist before removal");

      await manager.removeVault("test-vault");
      assert(manager.getVaultIndex("test-vault") === undefined, "Vault should not exist after removal");
      assert(manager.getVaultConfig("test-vault") === undefined, "Vault config should be removed");

      console.log("    ✓ VaultManager.removeVault - removes vault from config and indexes");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ VaultManager.removeVault - removes vault from config and indexes: ${err}`);
      counts.failed++;
    } finally {
      process.env.VAULT_CONFIG_DIR = originalEnv;
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  })();

  // Test VaultManager removeVault non-existent
  await (async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-vault-test-"));
    const originalEnv = process.env.VAULT_CONFIG_DIR;

    try {
      process.env.VAULT_CONFIG_DIR = tmpDir;
      const manager = new VaultManager();
      await manager.initialize();

      let threw = false;
      try {
        await manager.removeVault("non-existent");
      } catch (err) {
        threw = err instanceof MCPVaultReaderError;
      }
      assert(threw, "Should throw MCPVaultReaderError for non-existent vault");

      console.log("    ✓ VaultManager.removeVault - throws for non-existent vault");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ VaultManager.removeVault - throws for non-existent vault: ${err}`);
      counts.failed++;
    } finally {
      process.env.VAULT_CONFIG_DIR = originalEnv;
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  })();

  // Test VaultManager syncVault
  await (async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-vault-test-"));
    const originalEnv = process.env.VAULT_CONFIG_DIR;

    try {
      process.env.VAULT_CONFIG_DIR = tmpDir;
      const manager = new VaultManager();
      await manager.initialize();

      await manager.addVault(TEST_VAULT_PATH, "test-vault");
      const stats = await manager.syncVault("test-vault");

      assert(typeof stats.added === "number", "Should return added count");
      assert(typeof stats.removed === "number", "Should return removed count");
      assert(typeof stats.updated === "number", "Should return updated count");

      const config = manager.getVaultConfig("test-vault");
      assert(config!.lastSync !== null, "Should update lastSync");

      console.log("    ✓ VaultManager.syncVault - syncs local vault and returns stats");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ VaultManager.syncVault - syncs local vault and returns stats: ${err}`);
      counts.failed++;
    } finally {
      process.env.VAULT_CONFIG_DIR = originalEnv;
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  })();

  // Test VaultManager syncVault non-existent
  await (async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-vault-test-"));
    const originalEnv = process.env.VAULT_CONFIG_DIR;

    try {
      process.env.VAULT_CONFIG_DIR = tmpDir;
      const manager = new VaultManager();
      await manager.initialize();

      let threw = false;
      try {
        await manager.syncVault("non-existent");
      } catch (err) {
        threw = err instanceof MCPVaultReaderError;
      }
      assert(threw, "Should throw MCPVaultReaderError for non-existent vault");

      console.log("    ✓ VaultManager.syncVault - throws for non-existent vault");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ VaultManager.syncVault - throws for non-existent vault: ${err}`);
      counts.failed++;
    } finally {
      process.env.VAULT_CONFIG_DIR = originalEnv;
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  })();

  // Test VaultManager getAllIndexes
  await (async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-vault-test-"));
    const originalEnv = process.env.VAULT_CONFIG_DIR;

    try {
      process.env.VAULT_CONFIG_DIR = tmpDir;
      const manager = new VaultManager();
      await manager.initialize();

      await manager.addVault(TEST_VAULT_PATH, "vault1");
      const allIndexes = manager.getAllIndexes();

      assert(allIndexes.size === 2, "Should have vault1 and memory vault indexes");
      assert(allIndexes.has("vault1"), "Should contain vault1");
      assert(allIndexes.has("__memory__"), "Should contain memory vault index");

      console.log("    ✓ VaultManager.getAllIndexes - returns all indexes");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ VaultManager.getAllIndexes - returns all indexes: ${err}`);
      counts.failed++;
    } finally {
      process.env.VAULT_CONFIG_DIR = originalEnv;
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  })();

  // Test addVault rejects reserved __memory__ name
  await (async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-vault-test-"));
    const originalEnv = process.env.VAULT_CONFIG_DIR;

    try {
      process.env.VAULT_CONFIG_DIR = tmpDir;
      const manager = new VaultManager();
      await manager.initialize();

      let threw = false;
      try {
        await manager.addVault(TEST_VAULT_PATH, "__memory__");
      } catch (err) {
        threw = err instanceof MCPVaultReaderError;
      }
      assert(threw, "Should reject reserved memory vault name on addVault");

      console.log("    ✓ VaultManager.addVault - rejects reserved __memory__ name");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ VaultManager.addVault reserved name: ${err}`);
      counts.failed++;
    } finally {
      process.env.VAULT_CONFIG_DIR = originalEnv;
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  })();

  // Test addVault rejects hyphenated source and branch names
  await (async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-vault-test-"));
    const originalEnv = process.env.VAULT_CONFIG_DIR;

    try {
      process.env.VAULT_CONFIG_DIR = tmpDir;
      const manager = new VaultManager();
      await manager.initialize();

      let threwSource = false;
      try {
        await manager.addVault("-unsafe-source", "hyphen-source");
      } catch (err) {
        threwSource = err instanceof MCPVaultReaderError;
      }
      assert(threwSource, "Should reject vault source starting with hyphen");

      let threwBranch = false;
      try {
        await manager.addVault(TEST_VAULT_PATH, "hyphen-branch", "-unsafe-branch");
      } catch (err) {
        threwBranch = err instanceof MCPVaultReaderError;
      }
      assert(threwBranch, "Should reject vault branch starting with hyphen");

      console.log("    ✓ VaultManager.addVault - rejects source/branch starting with hyphen");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ VaultManager.addVault hyphen verification: ${err}`);
      counts.failed++;
    } finally {
      process.env.VAULT_CONFIG_DIR = originalEnv;
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  })();

  // Test removeVault rejects __memory__
  await (async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-vault-test-"));
    const originalEnv = process.env.VAULT_CONFIG_DIR;

    try {
      process.env.VAULT_CONFIG_DIR = tmpDir;
      const manager = new VaultManager();
      await manager.initialize();

      let threw = false;
      try {
        await manager.removeVault("__memory__");
      } catch (err) {
        threw = err instanceof MCPVaultReaderError;
      }
      assert(threw, "Should reject removeVault on memory vault");

      console.log("    ✓ VaultManager.removeVault - rejects __memory__");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ VaultManager.removeVault __memory__: ${err}`);
      counts.failed++;
    } finally {
      process.env.VAULT_CONFIG_DIR = originalEnv;
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  })();

  // Test syncVault reindexes memory vault
  await (async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-vault-test-"));
    const originalEnv = process.env.VAULT_CONFIG_DIR;

    try {
      process.env.VAULT_CONFIG_DIR = tmpDir;
      const manager = new VaultManager();
      await manager.initialize();

      const stats = await manager.syncVault("__memory__");
      assert(typeof stats.added === "number", "Memory sync should return added count");
      assert(typeof stats.removed === "number", "Memory sync should return removed count");
      assert(typeof stats.updated === "number", "Memory sync should return updated count");
      assert(manager.getMemoryVaultIndex() !== undefined, "Memory index should remain available after sync");

      console.log("    ✓ VaultManager.syncVault - reindexes __memory__ vault");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ VaultManager.syncVault __memory__: ${err}`);
      counts.failed++;
    } finally {
      process.env.VAULT_CONFIG_DIR = originalEnv;
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  })();

  // Test setMemoryPath rolls back config and index on failure
  await (async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-vault-test-"));
    const originalEnv = process.env.VAULT_CONFIG_DIR;

    try {
      process.env.VAULT_CONFIG_DIR = tmpDir;
      const manager = new VaultManager();
      await manager.initialize();

      const originalPath = manager.getMemoryConfig().path;
      const originalIndex = manager.getMemoryVaultIndex();
      assert(originalIndex !== undefined, "Memory index should exist before failed path change");

      let threw = false;
      try {
        const blockingFile = path.join(tmpDir, "blocking-file");
        await fs.writeFile(blockingFile, "not a directory", "utf-8");
        await manager.setMemoryPath(blockingFile);
      } catch {
        threw = true;
      }
      assert(threw, "setMemoryPath should fail when target path is not a directory");

      assertEqual(manager.getMemoryConfig().path, originalPath, "Path should roll back after failure");
      assert(manager.getMemoryVaultIndex() !== undefined, "Memory index should be restored after failure");
      assertEqual(
        manager.getMemoryVaultIndex()!.notes.size,
        originalIndex!.notes.size,
        "Restored memory index should match previous state"
      );

      console.log("    ✓ VaultManager.setMemoryPath - rolls back on index failure");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ VaultManager.setMemoryPath rollback: ${err}`);
      counts.failed++;
    } finally {
      process.env.VAULT_CONFIG_DIR = originalEnv;
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  })();

  console.log(`\n  Vault Manager: ${counts.passed} passed, ${counts.failed} failed`);
  return { passed: counts.passed, failed: counts.failed };
}

function assert(condition: boolean, message?: string): void {
  if (!condition) {
    throw new Error(message || "Assertion failed");
  }
}

function assertEqual<T>(actual: T, expected: T, message?: string): void {
  if (actual !== expected) {
    throw new Error(message || `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}
