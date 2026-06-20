import { createSearchIndex, addToIndex, search, mergeSearchResults } from "../src/search-engine.js";
import { Note } from "../src/types.js";

function createMockNote(overrides: Partial<Note> = {}): Note {
  return {
    path: "test/note.md",
    title: "Test Note",
    content: "This is test content about TypeScript and programming.",
    rawContent: "---\ntitle: Test Note\n---\nThis is test content about TypeScript and programming.",
    frontmatter: { title: "Test Note" },
    tags: ["programming", "typescript"],
    links: [],
    headings: ["Introduction"],
    filePath: "/vault/test/note.md",
    mtime: Date.now(),
    hash: "abc123",
    ...overrides,
  };
}

export async function runSearchEngineTests(): Promise<{ passed: number; failed: number }> {
  const counts = { passed: 0, failed: 0 };

  function track(result: boolean) {
    if (result) counts.passed++;
    else counts.failed++;
  }

  console.log("\n  Search Engine Tests");

  // Test createSearchIndex
  await (async () => {
    try {
      const index = createSearchIndex();
      assert(index !== null && index !== undefined, "Should create a non-null index");
      console.log("    ✓ createSearchIndex - creates valid MiniSearch instance");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ createSearchIndex - creates valid MiniSearch instance: ${err}`);
      counts.failed++;
    }
  })();

  // Test addToIndex and search
  await (async () => {
    try {
      const index = createSearchIndex();
      const notes = [
        createMockNote({
          path: "note1.md",
          title: "TypeScript Guide",
          content: "TypeScript is a typed superset of JavaScript.",
          tags: ["typescript", "guide"],
        }),
        createMockNote({
          path: "note2.md",
          title: "Rust Programming",
          content: "Rust is a systems programming language.",
          tags: ["rust", "systems"],
        }),
        createMockNote({
          path: "note3.md",
          title: "Design Patterns",
          content: "Common design patterns in TypeScript and other languages.",
          tags: ["patterns", "typescript"],
        }),
      ];

      await addToIndex(index, notes);
      const results = search(index, "TypeScript");

      assert(results.length > 0, "Should return results for 'TypeScript'");
      assert(results.some((r) => r.title === "TypeScript Guide"), "Should find TypeScript Guide");

      console.log("    ✓ addToIndex + search - indexes and searches notes");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ addToIndex + search - indexes and searches notes: ${err}`);
      counts.failed++;
    }
  })();

  // Test search with limit
  await (async () => {
    try {
      const index = createSearchIndex();
      const notes = [
        createMockNote({ path: "a.md", title: "Note A", content: "programming content" }),
        createMockNote({ path: "b.md", title: "Note B", content: "programming guide" }),
        createMockNote({ path: "c.md", title: "Note C", content: "programming tutorial" }),
      ];

      await addToIndex(index, notes);
      const results = search(index, "programming", { limit: 2 });

      assert(results.length <= 2, "Should respect limit parameter");

      console.log("    ✓ search - respects limit option");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ search - respects limit option: ${err}`);
      counts.failed++;
    }
  })();

  // Test search generates snippets
  await (async () => {
    try {
      const index = createSearchIndex();
      const longContent = "A".repeat(100) + " TypeScript " + "B".repeat(100);
      const notes = [
        createMockNote({ path: "snippet.md", title: "Snippet Test", content: longContent }),
      ];

      await addToIndex(index, notes);
      const results = search(index, "TypeScript");

      assert(results.length > 0, "Should return results");
      assert(results[0].snippet.length > 0, "Should generate non-empty snippet");

      console.log("    ✓ search - generates snippets around match");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ search - generates snippets around match: ${err}`);
      counts.failed++;
    }
  })();

  // Test title boost over content
  await (async () => {
    try {
      const index = createSearchIndex();
      const notes = [
        createMockNote({
          path: "title-match.md",
          title: "TypeScript",
          content: "Some generic content without special terms.",
        }),
        createMockNote({
          path: "content-match.md",
          title: "Generic Title",
          content: "This note is all about TypeScript and its features.",
        }),
      ];

      await addToIndex(index, notes);
      const results = search(index, "TypeScript");

      assert(results.length >= 2, "Should return both results");
      assert(
        results[0].path === "title-match.md",
        `Title match should rank higher. Got: ${results[0].path}`
      );

      console.log("    ✓ search - boosts title matches over content");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ search - boosts title matches over content: ${err}`);
      counts.failed++;
    }
  })();

  // Test search with fuzzy
  await (async () => {
    try {
      const index = createSearchIndex();
      const notes = [
        createMockNote({
          path: "fuzzy.md",
          title: "TypeScript Programming",
          content: "Guide to TypeScript development.",
        }),
      ];

      await addToIndex(index, notes);
      const results = search(index, "typesrcipt", { fuzzy: true });

      assert(results.length > 0, "Should find results with fuzzy matching for typo");

      console.log("    ✓ search - fuzzy matching tolerates typos");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ search - fuzzy matching tolerates typos: ${err}`);
      counts.failed++;
    }
  })();

  // Test mergeSearchResults
  await (async () => {
    try {
      const results1 = [
        { path: "a.md", title: "A", score: 10, snippet: "...", tags: [], matchTerms: [] },
        { path: "b.md", title: "B", score: 5, snippet: "...", tags: [], matchTerms: [] },
      ];
      const results2 = [
        { path: "c.md", title: "C", score: 8, snippet: "...", tags: [], matchTerms: [] },
        { path: "d.md", title: "D", score: 3, snippet: "...", tags: [], matchTerms: [] },
      ];

      const merged = mergeSearchResults([results1, results2], 10);

      assert(merged.length === 4, "Should merge all results");
      assert(merged[0].score >= merged[1].score, "Should sort by score descending");
      assert(merged[0].score === 1, "First result should have normalized score of 1");

      console.log("    ✓ mergeSearchResults - merges and normalizes scores");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ mergeSearchResults - merges and normalizes scores: ${err}`);
      counts.failed++;
    }
  })();

  // Test mergeSearchResults with limit
  await (async () => {
    try {
      const results = Array.from({ length: 10 }, (_, i) => ({
        path: `note${i}.md`,
        title: `Note ${i}`,
        score: 10 - i,
        snippet: "...",
        tags: [],
        matchTerms: [],
      }));

      const merged = mergeSearchResults([results], 3);

      assert(merged.length === 3, "Should respect limit in merge");

      console.log("    ✓ mergeSearchResults - respects limit");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ mergeSearchResults - respects limit: ${err}`);
      counts.failed++;
    }
  })();

  // Test search returns match terms
  await (async () => {
    try {
      const index = createSearchIndex();
      const notes = [
        createMockNote({
          path: "match.md",
          title: "Match Test",
          content: "TypeScript is great for programming.",
          tags: ["typescript"],
        }),
      ];

      await addToIndex(index, notes);
      const results = search(index, "TypeScript");

      assert(results.length > 0, "Should return results");
      assert(results[0].matchTerms.length > 0, "Should include match terms");

      console.log("    ✓ search - returns match terms");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ search - returns match terms: ${err}`);
      counts.failed++;
    }
  })();

  console.log(`\n  Search Engine: ${counts.passed} passed, ${counts.failed} failed`);
  return { passed: counts.passed, failed: counts.failed };
}

function assert(condition: boolean, message?: string): void {
  if (!condition) {
    throw new Error(message || "Assertion failed");
  }
}
