import { promises as fs } from "fs";
import path from "path";
import os from "os";
import { buildIndex } from "../src/indexer.js";
import {
  validateMemoryNotePath,
  generateFrontmatter,
  serializeNote,
  writeMemoryNote,
  deleteMemoryNote,
} from "../src/memory-manager.js";
import { MEMORY_VAULT_NAME, VaultConfig } from "../src/types.js";
import { MCPVaultReaderError } from "../src/error-handler.js";
import { search } from "../src/search-engine.js";

function assert(condition: boolean, message?: string): void {
  if (!condition) throw new Error(message || "Assertion failed");
}

function assertEqual<T>(actual: T, expected: T, message?: string): void {
  if (actual !== expected) {
    throw new Error(message || `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function assertDeepEqual<T>(actual: T, expected: T, message?: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(message || `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

async function createMemoryVaultIndex(memoryPath: string) {
  const config: VaultConfig = {
    name: MEMORY_VAULT_NAME,
    type: "local",
    source: memoryPath,
    localPath: memoryPath,
    branch: null,
    lastSync: null,
    noteCount: 0,
    tagCount: 0,
    linkCount: 0,
    offline: false,
    subPath: null,
  };
  return buildIndex(memoryPath, config);
}

export async function runMemoryManagerTests(): Promise<{ passed: number; failed: number }> {
  const counts = { passed: 0, failed: 0 };

  console.log("\n  Memory Manager Tests");

  await (async () => {
    try {
      assertEqual(validateMemoryNotePath("notes/test.md"), "notes/test.md");
      assertEqual(validateMemoryNotePath("test.md"), "test.md");

      let threw = false;
      try {
        validateMemoryNotePath("../../../etc/passwd.md");
      } catch (err) {
        threw = err instanceof MCPVaultReaderError;
      }
      assert(threw, "Should reject path traversal");

      threw = false;
      try {
        validateMemoryNotePath("/absolute/path.md");
      } catch (err) {
        threw = err instanceof MCPVaultReaderError;
      }
      assert(threw, "Should reject absolute path");

      threw = false;
      try {
        validateMemoryNotePath("notes/test.txt");
      } catch (err) {
        threw = err instanceof MCPVaultReaderError;
      }
      assert(threw, "Should reject non-.md extension");

      threw = false;
      try {
        validateMemoryNotePath("notes/test");
      } catch (err) {
        threw = err instanceof MCPVaultReaderError;
      }
      assert(threw, "Should reject path without .md extension");

      threw = false;
      let nulErrorMessage = "";
      try {
        validateMemoryNotePath("valid\0.md");
      } catch (err) {
        threw = err instanceof MCPVaultReaderError;
        nulErrorMessage = err instanceof Error ? err.message : "";
      }
      assert(threw, "Should reject NUL byte in path");
      assert(
        nulErrorMessage.includes("traverse outside"),
        "NUL rejection should use path traversal error, not extension validation"
      );

      console.log("    ✓ validateMemoryNotePath - accepts valid paths and rejects unsafe paths");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ validateMemoryNotePath: ${err}`);
      counts.failed++;
    }
  })();

  await (async () => {
    try {
      const created = generateFrontmatter({});
      assert(typeof created.created === "string", "New note should have created");
      assert(created.updated === undefined, "New note should not have updated");

      const updated = generateFrontmatter({
        existingFrontmatter: { created: "2026-01-01T00:00:00.000Z" },
      });
      assertEqual(updated.created, "2026-01-01T00:00:00.000Z");
      assert(typeof updated.updated === "string", "Update should set updated");

      const legacyUpdate = generateFrontmatter({ existingFrontmatter: { title: "Old" } });
      assert(typeof legacyUpdate.updated === "string", "Legacy update should set updated without created");

      const withEmptyTags = generateFrontmatter({ tags: [] });
      assert(withEmptyTags.tags === undefined, "Empty tags array should be omitted");

      const withAllFields = generateFrontmatter({
        title: "My Title",
        tags: ["a", "b"],
        source: "session-42",
      });
      assertEqual(withAllFields.title, "My Title");
      assertDeepEqual(withAllFields.tags, ["a", "b"]);
      assertEqual(withAllFields.source, "session-42");
      assert(typeof withAllFields.created === "string", "New note should still have created");

      console.log("    ✓ generateFrontmatter - created/updated and empty tags handling");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ generateFrontmatter: ${err}`);
      counts.failed++;
    }
  })();

  await (async () => {
    try {
      const serialized = serializeNote({ title: "Test", tags: ["a"] }, "# Body");
      assert(serialized.includes("title: Test"), "Should include title in frontmatter");
      assert(serialized.includes("# Body"), "Should include markdown body");

      console.log("    ✓ serializeNote - produces valid frontmatter and body");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ serializeNote: ${err}`);
      counts.failed++;
    }
  })();

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-memory-test-"));

  await (async () => {
    try {
      const memoryPath = path.join(tmpDir, "memory-write");
      await fs.mkdir(memoryPath, { recursive: true });
      const index = await createMemoryVaultIndex(memoryPath);

      const note = await writeMemoryNote(
        memoryPath,
        "projects/app.md",
        "# App\n\nPersistent knowledge.",
        { title: "My App", tags: ["project"] },
        index
      );

      assertEqual(note.path, "projects/app.md");
      assertEqual(note.title, "My App");
      assert(index.notes.has("projects/app.md"), "Index should contain new note");

      const results = search(index.searchIndex, "Persistent", { limit: 5 });
      assert(results.length > 0, "Search should find written note");

      const fileExists = await fs
        .access(path.join(memoryPath, "projects", "app.md"))
        .then(() => true)
        .catch(() => false);
      assert(fileExists, "Note file should exist on disk");

      console.log("    ✓ writeMemoryNote - creates file and updates index/search");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ writeMemoryNote create: ${err}`);
      counts.failed++;
    }
  })();

  await (async () => {
    try {
      const memoryPath = path.join(tmpDir, "memory-nested");
      await fs.mkdir(memoryPath, { recursive: true });
      const index = await createMemoryVaultIndex(memoryPath);

      await writeMemoryNote(
        memoryPath,
        "deep/nested/folder/note.md",
        "nested content",
        { title: "Nested" },
        index
      );

      const nestedFile = path.join(memoryPath, "deep", "nested", "folder", "note.md");
      const exists = await fs.access(nestedFile).then(() => true).catch(() => false);
      assert(exists, "Should create intermediate directories automatically");
      assert(index.notes.has("deep/nested/folder/note.md"), "Index should contain nested note");

      console.log("    ✓ writeMemoryNote - creates intermediate directories");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ writeMemoryNote nested dirs: ${err}`);
      counts.failed++;
    }
  })();

  await (async () => {
    try {
      const memoryPath = path.join(tmpDir, "memory-update");
      await fs.mkdir(memoryPath, { recursive: true });
      const index = await createMemoryVaultIndex(memoryPath);

      await writeMemoryNote(memoryPath, "prefs.md", "v1", { title: "Prefs" }, index);
      const updated = await writeMemoryNote(memoryPath, "prefs.md", "v2", { title: "Prefs" }, index);

      assertEqual(updated.content.trim(), "v2");
      const raw = await fs.readFile(path.join(memoryPath, "prefs.md"), "utf-8");
      assert(raw.includes("created:"), "Update should preserve created timestamp");
      assert(raw.includes("updated:"), "Update should add updated timestamp");

      console.log("    ✓ writeMemoryNote - updates existing note and preserves created");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ writeMemoryNote update: ${err}`);
      counts.failed++;
    }
  })();

  await (async () => {
    try {
      const memoryPath = path.join(tmpDir, "memory-delete");
      await fs.mkdir(memoryPath, { recursive: true });
      const index = await createMemoryVaultIndex(memoryPath);

      await writeMemoryNote(memoryPath, "sessions/2026-06-20.md", "session", {}, index);
      await deleteMemoryNote(memoryPath, "sessions/2026-06-20.md", index);

      assert(!index.notes.has("sessions/2026-06-20.md"), "Note should be removed from index");
      const fileGone = await fs
        .access(path.join(memoryPath, "sessions", "2026-06-20.md"))
        .then(() => false)
        .catch(() => true);
      assert(fileGone, "Note file should be deleted");

      const sessionsDirGone = await fs
        .access(path.join(memoryPath, "sessions"))
        .then(() => false)
        .catch(() => true);
      assert(sessionsDirGone, "Empty sessions directory should be removed");

      console.log("    ✓ deleteMemoryNote - removes file, index entry, and empty dirs");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ deleteMemoryNote: ${err}`);
      counts.failed++;
    }
  })();

  await (async () => {
    try {
      const memoryPath = path.join(tmpDir, "memory-delete-missing");
      await fs.mkdir(memoryPath, { recursive: true });
      const index = await createMemoryVaultIndex(memoryPath);

      let threw = false;
      let message = "";
      try {
        await deleteMemoryNote(memoryPath, "missing.md", index);
      } catch (err) {
        threw = err instanceof MCPVaultReaderError;
        message = err instanceof Error ? err.message : "";
      }
      assert(threw, "Should throw typed error for missing note");
      assert(message.includes("missing.md"), "Error should mention the note path");

      console.log("    ✓ deleteMemoryNote - rejects missing note with typed error");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ deleteMemoryNote missing: ${err}`);
      counts.failed++;
    }
  })();

  await fs.rm(tmpDir, { recursive: true, force: true });

  console.log(`\n  Memory Manager: ${counts.passed} passed, ${counts.failed} failed`);
  return counts;
}