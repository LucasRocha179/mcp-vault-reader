import { promises as fs } from "fs";
import path from "path";
import os from "os";
import { execFile } from "child_process";
import { promisify } from "util";
import { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { VaultManager } from "../src/vault-manager.js";
import { callToolForTest, listToolsForTest } from "../src/index.js";
import {
  MEMORY_VAULT_NAME,
  MEMORY_WRITE_NOTE_TOOL,
  MEMORY_DELETE_NOTE_TOOL,
  MEMORY_SEARCH_TOOL,
  MEMORY_LIST_TOOL,
  MEMORY_STATUS_TOOL,
} from "../src/types.js";

const execFileAsync = promisify(execFile);
const CLI = path.join(process.cwd(), "dist", "cli.js");

const MEMORY_TOOL_NAMES = [
  MEMORY_WRITE_NOTE_TOOL.name,
  MEMORY_DELETE_NOTE_TOOL.name,
  MEMORY_SEARCH_TOOL.name,
  MEMORY_LIST_TOOL.name,
  MEMORY_STATUS_TOOL.name,
];

function assert(condition: boolean, message?: string): void {
  if (!condition) throw new Error(message || "Assertion failed");
}

function getResultText(result: CallToolResult): string {
  const block = result.content[0];
  return block?.type === "text" ? block.text : "";
}

interface E2EContext {
  tmpDir: string;
  memoryPath: string;
  manager: VaultManager;
  env: NodeJS.ProcessEnv;
  originalConfigDir: string | undefined;
  originalMemoryPath: string | undefined;
  originalMemoryEnabled: string | undefined;
}

async function runCli(args: string[], env: NodeJS.ProcessEnv): Promise<{ stdout: string; stderr: string }> {
  const { stdout, stderr } = await execFileAsync("node", [CLI, ...args], {
    env: { ...process.env, ...env },
    cwd: process.cwd(),
  });
  return { stdout, stderr };
}

async function createE2EContext(): Promise<E2EContext> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-memory-e2e-"));
  const memoryPath = path.join(tmpDir, "memory");
  await fs.mkdir(memoryPath, { recursive: true });

  const originalConfigDir = process.env.VAULT_CONFIG_DIR;
  const originalMemoryPath = process.env.VAULT_MEMORY_PATH;
  const originalMemoryEnabled = process.env.VAULT_MEMORY_ENABLED;

  process.env.VAULT_CONFIG_DIR = tmpDir;
  process.env.VAULT_MEMORY_PATH = memoryPath;
  delete process.env.VAULT_MEMORY_ENABLED;

  const env: NodeJS.ProcessEnv = {
    VAULT_CONFIG_DIR: tmpDir,
    VAULT_MEMORY_PATH: memoryPath,
  };

  const manager = new VaultManager();
  await manager.initialize();

  return {
    tmpDir,
    memoryPath,
    manager,
    env,
    originalConfigDir,
    originalMemoryPath,
    originalMemoryEnabled,
  };
}

async function cleanupE2E(ctx: E2EContext): Promise<void> {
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

export async function runMemoryE2ETests(): Promise<{ passed: number; failed: number }> {
  const counts = { passed: 0, failed: 0 };

  console.log("\n  Memory E2E Tests (Phase 9 automation)");

  // --- 9.1 CLI ---
  await runTest("9.1 CLI — memory status shows Enabled, path, 0 notes", async () => {
    const ctx = await createE2EContext();
    try {
      const { stdout } = await runCli(["memory", "status"], ctx.env);
      assert(stdout.includes("Status: Enabled"), "Should show Enabled");
      assert(stdout.includes(`Path: ${ctx.memoryPath}`), "Should show path");
      assert(stdout.includes("Notes: 0"), "Should show 0 notes");
    } finally {
      await cleanupE2E(ctx);
    }
  }, counts);

  await runTest("9.1 CLI — memory disable shows disabled", async () => {
    const ctx = await createE2EContext();
    try {
      const { stdout } = await runCli(["memory", "disable"], ctx.env);
      assert(stdout.includes("desabilitada"), "Should confirm disabled");

      const status = await runCli(["memory", "status"], ctx.env);
      assert(status.stdout.includes("Status: Disabled"), "Status should be Disabled");
    } finally {
      await cleanupE2E(ctx);
    }
  }, counts);

  await runTest("9.1 CLI — memory enable shows enabled", async () => {
    const ctx = await createE2EContext();
    try {
      await runCli(["memory", "disable"], ctx.env);
      const { stdout } = await runCli(["memory", "enable"], ctx.env);
      assert(stdout.includes("habilitada"), "Should confirm enabled");

      const status = await runCli(["memory", "status"], ctx.env);
      assert(status.stdout.includes("Status: Enabled"), "Status should be Enabled");
    } finally {
      await cleanupE2E(ctx);
    }
  }, counts);

  await runTest("9.1 CLI — memory path shows current path", async () => {
    const ctx = await createE2EContext();
    try {
      const { stdout } = await runCli(["memory", "path"], ctx.env);
      assert(stdout.includes(`Path atual: ${ctx.memoryPath}`), "Should show current path");
    } finally {
      await cleanupE2E(ctx);
    }
  }, counts);

  await runTest("9.1 CLI — vault list includes memory vault", async () => {
    const ctx = await createE2EContext();
    try {
      const { stdout } = await runCli(["vault", "list"], ctx.env);
      assert(stdout.includes(MEMORY_VAULT_NAME), "Should list memory vault");
      assert(stdout.includes("memory"), "Should show memory type");
    } finally {
      await cleanupE2E(ctx);
    }
  }, counts);

  // --- 9.2 MCP (simulated via handlers, equivalent to Inspector) ---
  await runTest("9.2 MCP — ListTools includes 5 memory tools when enabled", async () => {
    const ctx = await createE2EContext();
    try {
      const tools = listToolsForTest(ctx.manager);
      const names = tools.map((t) => t.name);
      for (const toolName of MEMORY_TOOL_NAMES) {
        assert(names.includes(toolName), `Missing tool: ${toolName}`);
      }
    } finally {
      await cleanupE2E(ctx);
    }
  }, counts);

  await runTest("9.2 MCP — full write/search/list/status/read/delete cycle", async () => {
    const ctx = await createE2EContext();
    try {
      const notePath = "e2e/phase9-test.md";
      const uniqueToken = "Phase9E2EUniqueToken";

      const write = await callToolForTest(ctx.manager, "memory_write_note", {
        path: notePath,
        content: `# E2E Test\n\n${uniqueToken}`,
        title: "Phase 9 E2E",
        tags: ["e2e"],
      });
      assert(!write.isError, getResultText(write));

      const search = await callToolForTest(ctx.manager, "memory_search", {
        query: uniqueToken,
      });
      assert(!search.isError, getResultText(search));
      assert(getResultText(search).includes(notePath), "Search should find note");

      const list = await callToolForTest(ctx.manager, "memory_list", { tag: "e2e" });
      assert(!list.isError, getResultText(list));
      assert(getResultText(list).includes(notePath), "List should include note");

      const status = await callToolForTest(ctx.manager, "memory_status", {});
      assert(!status.isError, getResultText(status));
      assert(getResultText(status).includes("Notes: 1"), "Status should show 1 note");

      const vaultSearch = await callToolForTest(ctx.manager, "vault_search", {
        query: uniqueToken,
      });
      assert(!vaultSearch.isError, getResultText(vaultSearch));
      assert(getResultText(vaultSearch).includes(notePath), "Cross-vault search should find note");

      const read = await callToolForTest(ctx.manager, "vault_read_note", {
        vault_name: MEMORY_VAULT_NAME,
        path: notePath,
      });
      assert(!read.isError, getResultText(read));
      assert(getResultText(read).includes(uniqueToken), "Read should return note body");

      const del = await callToolForTest(ctx.manager, "memory_delete_note", { path: notePath });
      assert(!del.isError, getResultText(del));

      const searchAfter = await callToolForTest(ctx.manager, "memory_search", {
        query: uniqueToken,
      });
      assert(!searchAfter.isError, getResultText(searchAfter));
      assert(!getResultText(searchAfter).includes(notePath), "Note should not appear after delete");
    } finally {
      await cleanupE2E(ctx);
    }
  }, counts);

  // --- 9.3 Disable / enable cycle ---
  await runTest("9.3 — disable hides memory tools from ListTools", async () => {
    const ctx = await createE2EContext();
    try {
      await callToolForTest(ctx.manager, "memory_write_note", {
        path: "persist.md",
        content: "persist content",
        title: "Persist",
      });

      await ctx.manager.setMemoryEnabled(false);
      const tools = listToolsForTest(ctx.manager);
      const names = tools.map((t) => t.name);
      for (const toolName of MEMORY_TOOL_NAMES) {
        assert(!names.includes(toolName), `Tool should be hidden: ${toolName}`);
      }
    } finally {
      await cleanupE2E(ctx);
    }
  }, counts);

  await runTest("9.3 — re-enable restores notes from disk", async () => {
    const ctx = await createE2EContext();
    try {
      const notePath = "survives-disable.md";
      const token = "SurvivesDisableToken";

      await callToolForTest(ctx.manager, "memory_write_note", {
        path: notePath,
        content: token,
        title: "Survives",
      });

      await ctx.manager.setMemoryEnabled(false);
      await ctx.manager.setMemoryEnabled(true);

      const tools = listToolsForTest(ctx.manager);
      const names = tools.map((t) => t.name);
      assert(names.includes("memory_search"), "Memory tools should reappear");

      const search = await callToolForTest(ctx.manager, "memory_search", { query: token });
      assert(!search.isError, getResultText(search));
      assert(getResultText(search).includes(notePath), "Note should survive disable/enable cycle");

      const fileExists = await fs
        .access(path.join(ctx.memoryPath, notePath))
        .then(() => true)
        .catch(() => false);
      assert(fileExists, "Note file should still exist on disk");
    } finally {
      await cleanupE2E(ctx);
    }
  }, counts);

  console.log(`\n  Memory E2E: ${counts.passed} passed, ${counts.failed} failed`);
  return counts;
}