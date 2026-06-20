import path from "path";
import { buildIndex, addNoteToIndex, removeNoteFromIndex } from "../src/indexer.js";
import { search } from "../src/search-engine.js";
import { FIXTURES_VAULT_PATH } from "./test-utils.js";
import { Note, VaultConfig } from "../src/types.js";
import { MCPVaultReaderError } from "../src/error-handler.js";

const mockConfig: VaultConfig = {
  name: "test-vault",
  type: "local",
  source: FIXTURES_VAULT_PATH,
  localPath: FIXTURES_VAULT_PATH,
  branch: null,
  lastSync: null,
  noteCount: 0,
  tagCount: 0,
  linkCount: 0,
  offline: false,
};

const TYPESCRIPT_PATH = "areas/programming/typescript.md";

function assert(condition: boolean, message?: string): void {
  if (!condition) throw new Error(message || "Assertion failed");
}

function makeSyntheticNote(overrides: Partial<Note> = {}): Note {
  return {
    path: "scratch/incremental-test.md",
    title: "Incremental Test",
    content: "Links to [[TypeScript Avançado]] with #incremental tag",
    rawContent: "",
    frontmatter: { tags: ["incremental"] },
    tags: ["incremental"],
    links: [
      {
        raw: "[[TypeScript Avançado]]",
        target: "TypeScript Avançado",
        alias: null,
        heading: null,
        blockId: null,
      },
    ],
    headings: ["Incremental Test"],
    filePath: path.join(FIXTURES_VAULT_PATH, "scratch/incremental-test.md"),
    mtime: Date.now(),
    hash: "test-hash",
    ...overrides,
  };
}

async function runTest(
  name: string,
  fn: () => void | Promise<void>,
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

export async function runIndexerIncrementalTests(): Promise<{ passed: number; failed: number }> {
  const counts = { passed: 0, failed: 0 };

  console.log("\n  Indexer Incremental Tests");

  await runTest("addNoteToIndex - inserts into all Maps", async () => {
    const index = await buildIndex(FIXTURES_VAULT_PATH, mockConfig);
    const note = makeSyntheticNote();

    addNoteToIndex(index, note);

    assert(index.notes.has(note.path), "notes map");
    assert(index.notesByTitle.get("incremental test")?.includes(note.path), "notesByTitle map");
    assert(
      index.notesByFilename.get("incremental-test")?.includes(note.path),
      "notesByFilename map"
    );
    assert(index.folders.includes("scratch"), "folders list");
  }, counts);

  await runTest("addNoteToIndex - registers outgoing backlinks on target", async () => {
    const index = await buildIndex(FIXTURES_VAULT_PATH, mockConfig);
    const note = makeSyntheticNote();

    addNoteToIndex(index, note);

    const targetBacklinks = index.backlinks.get(TYPESCRIPT_PATH);
    assert(targetBacklinks !== undefined, "target should have backlinks entry");
    assert(targetBacklinks!.has(note.path), "source note should appear in target backlinks");
  }, counts);

  await runTest("addNoteToIndex - registers tags in tag Map", async () => {
    const index = await buildIndex(FIXTURES_VAULT_PATH, mockConfig);
    const note = makeSyntheticNote();

    addNoteToIndex(index, note);

    const tagPaths = index.tags.get("incremental");
    assert(tagPaths !== undefined, "tag map should have incremental");
    assert(tagPaths!.has(note.path), "note path should be in tag set");
  }, counts);

  await runTest("addNoteToIndex - inserts into MiniSearch", async () => {
    const index = await buildIndex(FIXTURES_VAULT_PATH, mockConfig);
    const note = makeSyntheticNote();

    addNoteToIndex(index, note);

    const hits = search(index.searchIndex, "incremental", { limit: 10 });
    assert(hits.some((r) => r.path === note.path), "search should find added note");
  }, counts);

  await runTest("removeNoteFromIndex - removes from all Maps", async () => {
    const index = await buildIndex(FIXTURES_VAULT_PATH, mockConfig);
    const note = makeSyntheticNote();
    addNoteToIndex(index, note);

    removeNoteFromIndex(index, note.path);

    assert(!index.notes.has(note.path), "notes map");
    assert(
      !index.notesByTitle.get("incremental test")?.includes(note.path),
      "notesByTitle map"
    );
    assert(
      !index.notesByFilename.get("incremental-test")?.includes(note.path),
      "notesByFilename map"
    );
    assert(!index.folders.includes("scratch"), "folders list");
  }, counts);

  await runTest("removeNoteFromIndex - clears backlinks as source and target", async () => {
    const index = await buildIndex(FIXTURES_VAULT_PATH, mockConfig);
    const note = makeSyntheticNote();
    addNoteToIndex(index, note);

    removeNoteFromIndex(index, note.path);

    const targetBacklinks = index.backlinks.get(TYPESCRIPT_PATH);
    assert(
      !targetBacklinks?.has(note.path),
      "target backlinks should not reference removed note"
    );
    assert(!index.backlinks.has(note.path), "source backlinks entry should be removed");
  }, counts);

  await runTest("removeNoteFromIndex - clears tags", async () => {
    const index = await buildIndex(FIXTURES_VAULT_PATH, mockConfig);
    const note = makeSyntheticNote();
    addNoteToIndex(index, note);

    removeNoteFromIndex(index, note.path);

    assert(!index.tags.has("incremental"), "tag should be removed when last note is gone");
  }, counts);

  await runTest("removeNoteFromIndex - removes from MiniSearch", async () => {
    const index = await buildIndex(FIXTURES_VAULT_PATH, mockConfig);
    const note = makeSyntheticNote();
    addNoteToIndex(index, note);

    removeNoteFromIndex(index, note.path);

    const hits = search(index.searchIndex, "incremental", { limit: 10 });
    assert(!hits.some((r) => r.path === note.path), "search should not find removed note");
  }, counts);

  await runTest("removeNoteFromIndex - is idempotent when note missing", async () => {
    const index = await buildIndex(FIXTURES_VAULT_PATH, mockConfig);
    const sizeBefore = index.notes.size;

    removeNoteFromIndex(index, "does/not/exist.md");
    removeNoteFromIndex(index, "does/not/exist.md");

    assertEqualSize(index.notes.size, sizeBefore, "index size should be unchanged");
  }, counts);

  await runTest("consistency - add → remove → add cycle", async () => {
    const index = await buildIndex(FIXTURES_VAULT_PATH, mockConfig);
    const initialSize = index.notes.size;
    const note = makeSyntheticNote();

    addNoteToIndex(index, note);
    removeNoteFromIndex(index, note.path);
    addNoteToIndex(index, note);

    assert(index.notes.has(note.path), "note should exist after re-add");
    assertEqualSize(index.notes.size, initialSize + 1, "note count should match");
    const hits = search(index.searchIndex, "incremental", { limit: 5 });
    assert(hits.some((r) => r.path === note.path), "search should find re-added note");
  }, counts);

  await runTest("consistency - update via remove + add with different content", async () => {
    const index = await buildIndex(FIXTURES_VAULT_PATH, mockConfig);
    const noteV1 = makeSyntheticNote({
      content: "UniqueOldTokenAlpha #updatecycle",
      tags: ["updatecycle"],
    });
    const noteV2 = makeSyntheticNote({
      content: "UniqueNewTokenBeta revised #updatecycle",
      tags: ["updatecycle", "revised"],
      hash: "test-hash-v2",
    });

    addNoteToIndex(index, noteV1);
    removeNoteFromIndex(index, noteV1.path);
    addNoteToIndex(index, noteV2);

    const stored = index.notes.get(noteV2.path);
    assert(stored?.content.includes("UniqueNewTokenBeta"), "content should reflect update");
    assert(stored?.tags.includes("revised"), "tags should reflect update");

    const oldHits = search(index.searchIndex, "UniqueOldTokenAlpha", { limit: 5 });
    assert(!oldHits.some((r) => r.path === noteV2.path), "old content should not match");

    const newHits = search(index.searchIndex, "UniqueNewTokenBeta", { limit: 5 });
    assert(newHits.some((r) => r.path === noteV2.path), "new content should be searchable");
  }, counts);

  await runTest("addNoteToIndex - rejects duplicate", async () => {
    const index = await buildIndex(FIXTURES_VAULT_PATH, mockConfig);
    const existing = index.notes.get(TYPESCRIPT_PATH);
    assert(existing !== undefined, "fixture note should exist");

    let threw = false;
    try {
      addNoteToIndex(index, existing!);
    } catch (err) {
      threw = err instanceof MCPVaultReaderError;
    }
    assert(threw, "addNoteToIndex should fail when note already exists");
  }, counts);

  console.log(`\n  Indexer Incremental: ${counts.passed} passed, ${counts.failed} failed`);
  return counts;
}

function assertEqualSize(actual: number, expected: number, message?: string): void {
  if (actual !== expected) {
    throw new Error(message || `Expected size ${expected}, got ${actual}`);
  }
}