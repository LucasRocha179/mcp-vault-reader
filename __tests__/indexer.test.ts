import path from "path";
import {
  describe,
  itAsync,
  assert,
  assertEqual,
  assertIncludes,
  assertArrayLength,
  FIXTURES_VAULT_PATH,
} from "./test-utils.js";
import {
  extractWikilinks,
  extractTags,
  extractHeadings,
  extractTitle,
  parseNote,
  buildIndex,
} from "../src/indexer.js";
import { VaultConfig } from "../src/types.js";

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

export async function runIndexerTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  const counts = { passed: 0, failed: 0 };

  function track(result: boolean) {
    if (result) counts.passed++;
    else counts.failed++;
  }

  console.log("\n  Indexer Tests");

  // Test extractWikilinks
  await (async () => {
    try {
      const content = "Veja [[Design Patterns]] e [[TypeScript|TS]] e [[Notes#Section]] e [[Docs#^block-id]]";
      const links = extractWikilinks(content);
      assertEqual(links.length, 4, "Should extract 4 wikilinks");
      assertEqual(links[0].target, "Design Patterns");
      assertEqual(links[0].alias, null);
      assertEqual(links[1].target, "TypeScript");
      assertEqual(links[1].alias, "TS");
      assertEqual(links[2].target, "Notes");
      assertEqual(links[2].heading, "Section");
      assertEqual(links[3].target, "Docs");
      assertEqual(links[3].blockId, "block-id");
      console.log("    ✓ extractWikilinks - parses all link formats");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ extractWikilinks - parses all link formats: ${err}`);
      counts.failed++;
    }
  })();

  // Test extractWikilinks ignores code blocks
  await (async () => {
    try {
      const content = "Text with `[[not a link]]` and ```\n[[also not]]\n``` but [[real link]]";
      const links = extractWikilinks(content);
      assertEqual(links.length, 1, "Should ignore links in code blocks");
      assertEqual(links[0].target, "real link");
      console.log("    ✓ extractWikilinks - ignores code blocks");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ extractWikilinks - ignores code blocks: ${err}`);
      counts.failed++;
    }
  })();

  // Test extractTags from frontmatter array
  await (async () => {
    try {
      const content = "Some content #inline-tag";
      const frontmatter = { tags: ["frontmatter1", "frontmatter2"] };
      const tags = extractTags(content, frontmatter);
      assert(tags.includes("frontmatter1"), "Should include frontmatter tag 1");
      assert(tags.includes("frontmatter2"), "Should include frontmatter tag 2");
      assert(tags.includes("inline-tag"), "Should include inline tag");
      console.log("    ✓ extractTags - merges frontmatter array and inline tags");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ extractTags - merges frontmatter array and inline tags: ${err}`);
      counts.failed++;
    }
  })();

  // Test extractTags from frontmatter string
  await (async () => {
    try {
      const content = "Content";
      const frontmatter = { tags: "tag1, tag2 tag3" };
      const tags = extractTags(content, frontmatter);
      assert(tags.includes("tag1"), "Should include tag1");
      assert(tags.includes("tag2"), "Should include tag2");
      assert(tags.includes("tag3"), "Should include tag3");
      console.log("    ✓ extractTags - parses comma/space separated string tags");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ extractTags - parses comma/space separated string tags: ${err}`);
      counts.failed++;
    }
  })();

  // Test extractTags deduplication
  await (async () => {
    try {
      const content = "#programming content";
      const frontmatter = { tags: ["Programming"] };
      const tags = extractTags(content, frontmatter);
      const programmingCount = tags.filter((t) => t === "programming").length;
      assertEqual(programmingCount, 1, "Should deduplicate tags");
      console.log("    ✓ extractTags - deduplicates and lowercases");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ extractTags - deduplicates and lowercases: ${err}`);
      counts.failed++;
    }
  })();

  // Test extractTags ignores numeric-only tags
  await (async () => {
    try {
      const content = "Text #123 #valid-tag";
      const frontmatter = {};
      const tags = extractTags(content, frontmatter);
      assert(!tags.includes("123"), "Should ignore numeric-only tags");
      assert(tags.includes("valid-tag"), "Should include valid tag");
      console.log("    ✓ extractTags - ignores numeric-only tags");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ extractTags - ignores numeric-only tags: ${err}`);
      counts.failed++;
    }
  })();

  // Test extractHeadings
  await (async () => {
    try {
      const content = "# H1\n## H2\n### H3\nRegular text\n#### H4";
      const headings = extractHeadings(content);
      assertArrayLength(headings, 4, "Should extract 4 headings");
      assertEqual(headings[0], "H1");
      assertEqual(headings[1], "H2");
      assertEqual(headings[2], "H3");
      assertEqual(headings[3], "H4");
      console.log("    ✓ extractHeadings - extracts H1-H6 headings");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ extractHeadings - extracts H1-H6 headings: ${err}`);
      counts.failed++;
    }
  })();

  // Test extractHeadings ignores code blocks
  await (async () => {
    try {
      const content = "# Real Heading\n```\n# Not a heading\n```\n## Another Real";
      const headings = extractHeadings(content);
      assertArrayLength(headings, 2, "Should ignore headings in code blocks");
      assertEqual(headings[0], "Real Heading");
      assertEqual(headings[1], "Another Real");
      console.log("    ✓ extractHeadings - ignores code blocks");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ extractHeadings - ignores code blocks: ${err}`);
      counts.failed++;
    }
  })();

  // Test extractTitle priority: frontmatter > H1 > filename
  await (async () => {
    try {
      const title1 = extractTitle({ title: "Frontmatter Title" }, "# Heading", "filename");
      assertEqual(title1, "Frontmatter Title", "Should prefer frontmatter title");

      const title2 = extractTitle({}, "# Heading Title", "filename");
      assertEqual(title2, "Heading Title", "Should use H1 as fallback");

      const title3 = extractTitle({}, "No heading", "filename-stem");
      assertEqual(title3, "filename-stem", "Should use filename as last resort");

      console.log("    ✓ extractTitle - follows priority: frontmatter > H1 > filename");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ extractTitle - follows priority: frontmatter > H1 > filename: ${err}`);
      counts.failed++;
    }
  })();

  // Test parseNote with fixture file
  await (async () => {
    try {
      const filePath = path.join(TEST_VAULT_PATH, "areas", "programming", "typescript.md");
      const note = await parseNote(filePath, TEST_VAULT_PATH);

      assertEqual(note.title, "TypeScript Avançado");
      assert(note.tags.includes("programming"), "Should have 'programming' tag");
      assert(note.tags.includes("typescript"), "Should have 'typescript' tag");
      assert(note.tags.includes("types"), "Should have 'types' tag");
      assert(note.tags.includes("advanced"), "Should have 'advanced' tag");
      assert(note.tags.includes("type-system"), "Should have 'type-system' tag");
      assertEqual(note.links.length, 2, "Should have 2 wikilinks");
      assertEqual(note.links[0].target, "Design Patterns");
      assertEqual(note.links[1].target, "Rust vs TypeScript");
      assert(note.headings.includes("Generics"), "Should have 'Generics' heading");
      assert(note.headings.includes("Utility Types"), "Should have 'Utility Types' heading");
      assertEqual(note.path, "areas/programming/typescript.md");
      assert(note.mtime > 0, "Should have valid mtime");
      assert(note.hash.length > 0, "Should have valid hash");

      console.log("    ✓ parseNote - parses fixture file correctly");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ parseNote - parses fixture file correctly: ${err}`);
      counts.failed++;
    }
  })();

  // Test buildIndex
  await (async () => {
    try {
      const index = await buildIndex(TEST_VAULT_PATH, mockConfig);

      assertEqual(index.notes.size, 5, "Should index 5 notes");
      assert(index.notes.has("areas/programming/typescript.md"), "Should have typescript.md");
      assert(index.notes.has("areas/programming/design-patterns.md"), "Should have design-patterns.md");
      assert(index.notes.has("areas/programming/rust-vs-typescript.md"), "Should have rust-vs-typescript.md");
      assert(index.notes.has("concepts/solid.md"), "Should have solid.md");
      assert(index.notes.has("daily/2024-06-18.md"), "Should have daily note");

      assert(index.tags.has("programming"), "Should have 'programming' tag");
      assert(index.tags.has("typescript"), "Should have 'typescript' tag");
      assert(index.tags.has("daily"), "Should have 'daily' tag");

      assert(index.folders.includes("areas/programming"), "Should have 'areas/programming' folder");
      assert(index.folders.includes("concepts"), "Should have 'concepts' folder");
      assert(index.folders.includes("daily"), "Should have 'daily' folder");

      assert(index.backlinks.size > 0, "Should have backlinks");

      console.log("    ✓ buildIndex - builds complete index from fixture vault");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ buildIndex - builds complete index from fixture vault: ${err}`);
      counts.failed++;
    }
  })();

  // Test buildIndex backlinks
  await (async () => {
    try {
      const index = await buildIndex(TEST_VAULT_PATH, mockConfig);

      const tsBacklinks = index.backlinks.get("areas/programming/typescript.md");
      assert(tsBacklinks !== undefined, "TypeScript note should have backlinks");
      assert(tsBacklinks!.has("areas/programming/design-patterns.md"), "Design Patterns links to TypeScript");
      assert(tsBacklinks!.has("areas/programming/rust-vs-typescript.md"), "Rust vs TypeScript links to TypeScript");

      console.log("    ✓ buildIndex - correctly computes backlinks");
      counts.passed++;
    } catch (err) {
      console.log(`    ✗ buildIndex - correctly computes backlinks: ${err}`);
      counts.failed++;
    }
  })();

  console.log(`\n  Indexer: ${counts.passed} passed, ${counts.failed} failed`);
  return { passed: counts.passed, failed: counts.failed };
}
