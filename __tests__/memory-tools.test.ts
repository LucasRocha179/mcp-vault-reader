import { promises as fs } from "fs";
import path from "path";
import os from "os";
import { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { VaultManager } from "../src/vault-manager.js";
import { callToolForTest } from "../src/index.js";
import { FIXTURES_VAULT_PATH } from "./test-utils.js";
import { MCPVaultReaderError } from "../src/error-handler.js";
import { MEMORY_VAULT_NAME } from "../src/types.js";

function assert(condition: boolean, message?: string): void {
  if (!condition) throw new Error(message || "Assertion failed");
}

function getResultText(result: CallToolResult): string {
  const block = result.content[0];
  return block?.type === "text" ? block.text : "";
}

interface TestContext {
  tmpDir: string;
  memoryPath: string;
  manager: VaultManager;
  originalConfigDir: string | undefined;
  originalMemoryPath: string | undefined;
  originalMemoryEnabled: string | undefined;
}

async function createTestContext(withFixtureVault = false): Promise<TestContext> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-memory-tools-"));
  const memoryPath = path.join(tmpDir, "memory");
  await fs.mkdir(memoryPath, { recursive: true });

  const originalConfigDir = process.env.VAULT_CONFIG_DIR;
  const originalMemoryPath = process.env.VAULT_MEMORY_PATH;
  const originalMemoryEnabled = process.env.VAULT_MEMORY_ENABLED;

  process.env.VAULT_CONFIG_DIR = tmpDir;
  process.env.VAULT_MEMORY_PATH = memoryPath;
  delete process.env.VAULT_MEMORY_ENABLED;

  const manager = new VaultManager();
  await manager.initialize();

  if (withFixtureVault) {
    await manager.addVault(FIXTURES_VAULT_PATH, "test-vault");
  }

  return {
    tmpDir,
    memoryPath,
    manager,
    originalConfigDir,
    originalMemoryPath,
    originalMemoryEnabled,
  };
}

async function cleanupContext(ctx: TestContext): Promise<void> {
  if (ctx.originalConfigDir === undefined) {
    delete process.env.VAULT_CONFIG_DIR;
  } else {
    process.env.VAULT_CONFIG_DIR = ctx.originalConfigDir;
  }
  if (ctx.originalMemoryPath === undefined) {
    delete process.env.VAULT_MEMORY_PATH;
  } else {
    process.env.VAULT_MEMORY_PATH = ctx.originalMemoryPath;
  }
  if (ctx.originalMemoryEnabled === undefined) {
    delete process.env.VAULT_MEMORY_ENABLED;
  } else {
    process.env.VAULT_MEMORY_ENABLED = ctx.originalMemoryEnabled;
  }
  await fs.rm(ctx.tmpDir, { recursive: true, force: true });
}

async function runTest(
  name: string,
  fn: () => Promise<void>,
  counts: { passed: number; failed: number }
): Promise<void> {
  try {
    await fn();
    console.log(`    ✓ ${name}`);
    counts.passed++;
  } catch (err) {
    console.log(`    ✗ ${name}: ${err}`);
    counts.failed++;
  }
}

export async function runMemoryToolsTests(): Promise<{ passed: number; failed: number }> {
  const counts = { passed: 0, failed: 0 };

  console.log("\n  Memory Tools Tests");

  await runTest("memory_write_note - creates note and returns confirmation", async () => {
    const ctx = await createTestContext();
    try {
      const result = await callToolForTest(ctx.manager, "memory_write_note", {
        path: "prefs/theme.md",
        content: "# Theme\n\nDark mode preferred.",
        title: "Theme Prefs",
        tags: ["prefs"],
      });

      assert(!result.isError, getResultText(result));
      assert(getResultText(result).includes("prefs/theme.md"), "Should confirm path");

      const fileExists = await fs
        .access(path.join(ctx.memoryPath, "prefs", "theme.md"))
        .then(() => true)
        .catch(() => false);
      assert(fileExists, "Note file should exist on disk");
    } finally {
      await cleanupContext(ctx);
    }
  }, counts);

  await runTest("memory_write_note - updates existing note", async () => {
    const ctx = await createTestContext();
    try {
      await callToolForTest(ctx.manager, "memory_write_note", {
        path: "update-test.md",
        content: "version 1",
        title: "Update Test",
      });

      const result = await callToolForTest(ctx.manager, "memory_write_note", {
        path: "update-test.md",
        content: "version 2",
        title: "Update Test",
      });

      assert(!result.isError, getResultText(result));

      const raw = await fs.readFile(path.join(ctx.memoryPath, "update-test.md"), "utf-8");
      assert(raw.includes("version 2"), "File should contain updated content");
      assert(raw.includes("created:"), "Should preserve created timestamp");
      assert(raw.includes("updated:"), "Should add updated timestamp");
    } finally {
      await cleanupContext(ctx);
    }
  }, counts);

  await runTest("memory_delete_note - removes note", async () => {
    const ctx = await createTestContext();
    try {
      await callToolForTest(ctx.manager, "memory_write_note", {
        path: "to-delete.md",
        content: "temporary",
      });

      const result = await callToolForTest(ctx.manager, "memory_delete_note", {
        path: "to-delete.md",
      });

      assert(!result.isError, getResultText(result));
      assert(getResultText(result).includes("to-delete.md"), "Should confirm deletion");

      const fileGone = await fs
        .access(path.join(ctx.memoryPath, "to-delete.md"))
        .then(() => false)
        .catch(() => true);
      assert(fileGone, "File should be removed");
    } finally {
      await cleanupContext(ctx);
    }
  }, counts);

  await runTest("memory_search - finds written note", async () => {
    const ctx = await createTestContext();
    try {
      await callToolForTest(ctx.manager, "memory_write_note", {
        path: "search-target.md",
        content: "UniqueMemorySearchToken xyz",
        title: "Search Target",
      });

      const result = await callToolForTest(ctx.manager, "memory_search", {
        query: "UniqueMemorySearchToken",
      });

      assert(!result.isError, getResultText(result));
      assert(getResultText(result).includes("search-target.md"), "Should find written note");
    } finally {
      await cleanupContext(ctx);
    }
  }, counts);

  await runTest("memory_search - filters by tag", async () => {
    const ctx = await createTestContext();
    try {
      await callToolForTest(ctx.manager, "memory_write_note", {
        path: "tagged-a.md",
        content: "alpha content",
        tags: ["alpha"],
      });
      await callToolForTest(ctx.manager, "memory_write_note", {
        path: "tagged-b.md",
        content: "alpha beta content",
        tags: ["beta"],
      });

      const result = await callToolForTest(ctx.manager, "memory_search", {
        query: "alpha",
        tag: "alpha",
      });

      assert(!result.isError, getResultText(result));
      const text = getResultText(result);
      assert(text.includes("tagged-a.md"), "Should include alpha-tagged note");
      assert(!text.includes("tagged-b.md"), "Should exclude beta-tagged note");
    } finally {
      await cleanupContext(ctx);
    }
  }, counts);

  await runTest("memory_list - lists notes with folder and tag filters", async () => {
    const ctx = await createTestContext();
    try {
      await callToolForTest(ctx.manager, "memory_write_note", {
        path: "projects/app.md",
        content: "app notes",
        tags: ["project"],
      });
      await callToolForTest(ctx.manager, "memory_write_note", {
        path: "misc/other.md",
        content: "other notes",
        tags: ["misc"],
      });

      const result = await callToolForTest(ctx.manager, "memory_list", {
        folder: "projects",
        tag: "project",
      });

      assert(!result.isError, getResultText(result));
      const text = getResultText(result);
      assert(text.includes("projects/app.md"), "Should list project note");
      assert(!text.includes("misc/other.md"), "Should exclude note outside folder");
    } finally {
      await cleanupContext(ctx);
    }
  }, counts);

  await runTest("memory_status - returns correct stats", async () => {
    const ctx = await createTestContext();
    try {
      await callToolForTest(ctx.manager, "memory_write_note", {
        path: "status-a.md",
        content: "one",
        tags: ["status"],
      });
      await callToolForTest(ctx.manager, "memory_write_note", {
        path: "status-b.md",
        content: "two",
        tags: ["status"],
      });

      const result = await callToolForTest(ctx.manager, "memory_status", {});

      assert(!result.isError, getResultText(result));
      const text = getResultText(result);
      assert(text.includes("Enabled: true"), "Should report enabled");
      assert(text.includes(ctx.memoryPath), "Should report path");
      assert(text.includes("Notes: 2"), "Should report note count");
    } finally {
      await cleanupContext(ctx);
    }
  }, counts);

  await runTest("memory handlers - return error when memory vault is disabled", async () => {
    const ctx = await createTestContext();
    try {
      await ctx.manager.setMemoryEnabled(false);

      const writeResult = await callToolForTest(ctx.manager, "memory_write_note", {
        path: "blocked.md",
        content: "nope",
      });
      assert(writeResult.isError === true, "write should error");
      assert(
        getResultText(writeResult).includes("disabled"),
        "write should mention disabled vault"
      );

      const searchResult = await callToolForTest(ctx.manager, "memory_search", {
        query: "anything",
      });
      assert(searchResult.isError === true, "search should error");
      assert(getResultText(searchResult).includes("disabled"), "search should mention disabled");

      const deleteResult = await callToolForTest(ctx.manager, "memory_delete_note", {
        path: "blocked.md",
      });
      assert(deleteResult.isError === true, "delete should error");

      const listResult = await callToolForTest(ctx.manager, "memory_list", {});
      assert(listResult.isError === true, "list should error");
    } finally {
      await cleanupContext(ctx);
    }
  }, counts);

  await runTest("vault_search without vault_name includes memory vault notes", async () => {
    const ctx = await createTestContext(true);
    try {
      await callToolForTest(ctx.manager, "memory_write_note", {
        path: "cross-vault.md",
        content: "CrossVaultUniqueToken marker",
        title: "Cross Vault Note",
      });

      const result = await callToolForTest(ctx.manager, "vault_search", {
        query: "CrossVaultUniqueToken",
      });

      assert(!result.isError, getResultText(result));
      assert(getResultText(result).includes("cross-vault.md"), "Should find memory vault note");
    } finally {
      await cleanupContext(ctx);
    }
  }, counts);

  await runTest("vault_read_note with __memory__ reads memory note", async () => {
    const ctx = await createTestContext();
    try {
      await callToolForTest(ctx.manager, "memory_write_note", {
        path: "readable.md",
        content: "Readable body content",
        title: "Readable Note",
        tags: ["readable"],
      });

      const result = await callToolForTest(ctx.manager, "vault_read_note", {
        vault_name: MEMORY_VAULT_NAME,
        path: "readable.md",
      });

      assert(!result.isError, getResultText(result));
      const text = getResultText(result);
      assert(text.includes("Readable Note"), "Should include title");
      assert(text.includes("Readable body content"), "Should include body");
    } finally {
      await cleanupContext(ctx);
    }
  }, counts);

  await runTest("VaultManager.addVault rejects reserved __memory__ name", async () => {
    const ctx = await createTestContext();
    try {
      let threw = false;
      try {
        await ctx.manager.addVault(FIXTURES_VAULT_PATH, MEMORY_VAULT_NAME);
      } catch (err) {
        threw = err instanceof MCPVaultReaderError;
      }
      assert(threw, "addVault should reject reserved memory vault name");
    } finally {
      await cleanupContext(ctx);
    }
  }, counts);

  console.log(`\n  Memory Tools: ${counts.passed} passed, ${counts.failed} failed`);
  return counts;
}