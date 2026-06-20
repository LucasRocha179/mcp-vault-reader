import { runIndexerTests } from "./indexer.test.js";
import { runIndexerIncrementalTests } from "./indexer-incremental.test.js";
import { runSearchEngineTests } from "./search-engine.test.js";
import { runGraphTests } from "./graph.test.js";
import { runVaultManagerTests } from "./vault-manager.test.js";
import { runMemoryManagerTests } from "./memory-manager.test.js";
import { runMemoryToolsTests } from "./memory-tools.test.js";
import { runMemoryE2ETests } from "./memory-e2e.test.js";

async function runAllTests(): Promise<void> {
  console.log("╔══════════════════════════════════════╗");
  console.log("║   mcp-vault-reader — Test Suite      ║");
  console.log("╚══════════════════════════════════════╝");

  let totalPassed = 0;
  let totalFailed = 0;

  const suites = [
    { name: "Indexer", fn: runIndexerTests },
    { name: "Indexer Incremental", fn: runIndexerIncrementalTests },
    { name: "Search Engine", fn: runSearchEngineTests },
    { name: "Graph", fn: runGraphTests },
    { name: "Vault Manager", fn: runVaultManagerTests },
    { name: "Memory Manager", fn: runMemoryManagerTests },
    { name: "Memory Tools", fn: runMemoryToolsTests },
    { name: "Memory E2E (Phase 9)", fn: runMemoryE2ETests },
  ];

  for (const suite of suites) {
    try {
      const result = await suite.fn();
      totalPassed += result.passed;
      totalFailed += result.failed;
    } catch (err) {
      console.error(`\n  ✗ ${suite.name} suite crashed: ${err}`);
      totalFailed++;
    }
  }

  console.log("\n══════════════════════════════════════");
  console.log(`  TOTAL: ${totalPassed} passed, ${totalFailed} failed, ${totalPassed + totalFailed} tests`);
  console.log("══════════════════════════════════════\n");

  if (totalFailed > 0) {
    process.exit(1);
  }
}

runAllTests().catch((err) => {
  console.error("Fatal error running tests:", err);
  process.exit(1);
});
