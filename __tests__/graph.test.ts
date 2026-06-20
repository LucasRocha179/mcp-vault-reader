import path from "path";
import { buildIndex } from "../src/indexer.js";
import { getBacklinks, getRelatedNotes, getGraph, resolveWikilink } from "../src/graph.js";
import { VaultConfig, VaultIndex } from "../src/types.js";
import { FIXTURES_VAULT_PATH } from "./test-utils.js";

const TEST_VAULT_PATH = FIXTURES_VAULT_PATH;

const mockConfig: VaultConfig = {
  name: "test-vault",
  type: "local",
  source: TEST_VAULT_PATH,
  localPath: TEST_VAULT_PATH,
  branch: null,
  lastSync: null,
  noteCount: 0,
  tagCount: 0,
  linkCount: 0,
  offline: false,
};

let testIndex: VaultIndex | null = null;

async function getTestIndex(): Promise<VaultIndex> {
  if (!testIndex) {
    testIndex = await buildIndex(TEST_VAULT_PATH, mockConfig);
  }
  return testIndex;
}

export async function runGraphTests(): Promise<{ passed: number; failed: number }> {
  const counts = { passed: 0, failed: 0 };

  console.log("\n  Graph Tests");

  // Test getBacklinks
  await (async () => {
    try {
      const index = await getTestIndex();
      const backlinks = getBacklinks(index, "areas/programming/typescript.md");

      assert(backlinks.length > 0, "TypeScript note should have backlinks");
      assert(
        backlinks.some((b) => b.path === "areas/programming/design-patterns.md"),
        "Design Patterns should be a backlink"
      );
      assert(
        backlinks.some((b) => b.path === "areas/programming/rust-vs-typescript.md"),
        "Rust vs TypeScript should be a backlink"
      );
      assert(
        backlinks.every((b) => b.context.length > 0),
        "All backlinks should have context"
      );

      console.log("    ✓ getBacklinks - returns correct backlinks with context");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ getBacklinks - returns correct backlinks with context: ${err}`);
      counts.failed++;
    }
  })();

  // Test getBacklinks for note with no backlinks
  await (async () => {
    try {
      const index = await getTestIndex();
      const backlinks = getBacklinks(index, "daily/2024-06-18.md");

      assert(Array.isArray(backlinks), "Should return an array");
      assert(backlinks.length === 0, "Daily note should have no backlinks");

      console.log("    ✓ getBacklinks - returns empty array for note with no backlinks");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ getBacklinks - returns empty array for note with no backlinks: ${err}`);
      counts.failed++;
    }
  })();

  // Test getRelatedNotes
  await (async () => {
    try {
      const index = await getTestIndex();
      const related = getRelatedNotes(index, "areas/programming/typescript.md");

      assert(related.length > 0, "Should find related notes");
      assert(
        related.some((r) => r.path === "areas/programming/design-patterns.md"),
        "Design Patterns should be related (link)"
      );
      assert(
        related.every((r) => r.score > 0),
        "All related notes should have positive score"
      );
      assert(
        related[0].score >= related[related.length - 1].score,
        "Should be sorted by score descending"
      );

      console.log("    ✓ getRelatedNotes - finds related notes by links and tags");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ getRelatedNotes - finds related notes by links and tags: ${err}`);
      counts.failed++;
    }
  })();

  // Test getRelatedNotes includes tag relations
  await (async () => {
    try {
      const index = await getTestIndex();
      const related = getRelatedNotes(index, "concepts/solid.md");

      assert(related.length > 0, "SOLID note should have related notes");
      const tagRelations = related.filter((r) => r.relation === "tag");
      assert(tagRelations.length > 0, "Should have tag-based relations");

      console.log("    ✓ getRelatedNotes - includes tag-based relations");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ getRelatedNotes - includes tag-based relations: ${err}`);
      counts.failed++;
    }
  })();

  // Test getRelatedNotes for non-existent note
  await (async () => {
    try {
      const index = await getTestIndex();
      const related = getRelatedNotes(index, "non-existent.md");

      assert(Array.isArray(related), "Should return an array");
      assert(related.length === 0, "Should return empty for non-existent note");

      console.log("    ✓ getRelatedNotes - returns empty for non-existent note");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ getRelatedNotes - returns empty for non-existent note: ${err}`);
      counts.failed++;
    }
  })();

  // Test getGraph global
  await (async () => {
    try {
      const index = await getTestIndex();
      const graph = getGraph(index);

      assert(graph.nodes.length > 0, "Should have nodes");
      assert(graph.edges.length > 0, "Should have edges");
      assert(
        graph.nodes.every((n) => n.type === "note"),
        "All nodes should be type 'note'"
      );
      assert(
        graph.edges.every((e) => e.source && e.target),
        "All edges should have source and target"
      );

      console.log("    ✓ getGraph - returns global graph with nodes and edges");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ getGraph - returns global graph with nodes and edges: ${err}`);
      counts.failed++;
    }
  })();

  // Test getGraph with center and depth
  await (async () => {
    try {
      const index = await getTestIndex();
      const graph = getGraph(index, {
        center: "areas/programming/typescript.md",
        depth: 1,
      });

      assert(graph.nodes.length > 0, "Should have nodes around center");
      assert(
        graph.nodes.some((n) => n.path === "areas/programming/typescript.md"),
        "Center node should be in graph"
      );
      assert(graph.nodes.length <= 5, "Depth 1 should limit nodes");

      console.log("    ✓ getGraph - BFS from center with depth limit");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ getGraph - BFS from center with depth limit: ${err}`);
      counts.failed++;
    }
  })();

  // Test getGraph with maxNodes
  await (async () => {
    try {
      const index = await getTestIndex();
      const graph = getGraph(index, { maxNodes: 3 });

      assert(graph.nodes.length <= 3, "Should respect maxNodes limit");

      console.log("    ✓ getGraph - respects maxNodes limit");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ getGraph - respects maxNodes limit: ${err}`);
      counts.failed++;
    }
  })();

  // Test resolveWikilink exact match
  await (async () => {
    try {
      const index = await getTestIndex();
      const note = resolveWikilink(index, "areas/programming/design-patterns.md", "TypeScript Avançado");

      assert(note !== null, "Should resolve wikilink");
      assertEqual(note!.title, "TypeScript Avançado");

      console.log("    ✓ resolveWikilink - resolves by title match");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ resolveWikilink - resolves by title match: ${err}`);
      counts.failed++;
    }
  })();

  // Test resolveWikilink with brackets
  await (async () => {
    try {
      const index = await getTestIndex();
      const note = resolveWikilink(index, "areas/programming/design-patterns.md", "[[TypeScript Avançado]]");

      assert(note !== null, "Should resolve wikilink with brackets");
      assertEqual(note!.title, "TypeScript Avançado");

      console.log("    ✓ resolveWikilink - resolves with [[brackets]]");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ resolveWikilink - resolves with [[brackets]]: ${err}`);
      counts.failed++;
    }
  })();

  // Test resolveWikilink with heading
  await (async () => {
    try {
      const index = await getTestIndex();
      const note = resolveWikilink(index, "areas/programming/rust-vs-typescript.md", "TypeScript Avançado#Utility Types");

      assert(note !== null, "Should resolve wikilink ignoring heading");
      assertEqual(note!.title, "TypeScript Avançado");

      console.log("    ✓ resolveWikilink - resolves link with heading suffix");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ resolveWikilink - resolves link with heading suffix: ${err}`);
      counts.failed++;
    }
  })();

  // Test resolveWikilink with alias
  await (async () => {
    try {
      const index = await getTestIndex();
      const note = resolveWikilink(index, "areas/programming/design-patterns.md", "Rust vs TypeScript|Comparação de Linguagens");

      assert(note !== null, "Should resolve wikilink with alias");
      assertEqual(note!.title, "Rust vs TypeScript");

      console.log("    ✓ resolveWikilink - resolves link with alias");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ resolveWikilink - resolves link with alias: ${err}`);
      counts.failed++;
    }
  })();

  // Test resolveWikilink non-existent
  await (async () => {
    try {
      const index = await getTestIndex();
      const note = resolveWikilink(index, "areas/programming/typescript.md", "Non Existent Note");

      assert(note === null, "Should return null for non-existent wikilink");

      console.log("    ✓ resolveWikilink - returns null for non-existent link");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ resolveWikilink - returns null for non-existent link: ${err}`);
      counts.failed++;
    }
  })();

  console.log(`\n  Graph: ${counts.passed} passed, ${counts.failed} failed`);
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
