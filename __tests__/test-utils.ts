import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const FIXTURES_VAULT_PATH = path.join(__dirname, "fixtures", "vault");

let passed = 0;
let failed = 0;
let currentSuite = "";

export function describe(suiteName: string, fn: () => void | Promise<void>): void {
  currentSuite = suiteName;
  console.log(`\n  ${suiteName}`);
  fn();
}

export function it(testName: string, fn: () => void | Promise<void>): void {
  try {
    const result = fn();
    if (result instanceof Promise) {
      result
        .then(() => {
          passed++;
          console.log(`    ✓ ${testName}`);
        })
        .catch((err) => {
          failed++;
          console.log(`    ✗ ${testName}`);
          console.log(`      ${err instanceof Error ? err.message : String(err)}`);
        });
    } else {
      passed++;
      console.log(`    ✓ ${testName}`);
    }
  } catch (err) {
    failed++;
    console.log(`    ✗ ${testName}`);
    console.log(`      ${err instanceof Error ? err.message : String(err)}`);
  }
}

export async function itAsync(testName: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
    passed++;
    console.log(`    ✓ ${testName}`);
  } catch (err) {
    failed++;
    console.log(`    ✗ ${testName}`);
    console.log(`      ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function assert(condition: boolean, message?: string): void {
  if (!condition) {
    throw new Error(message || "Assertion failed");
  }
}

export function assertEqual<T>(actual: T, expected: T, message?: string): void {
  if (actual !== expected) {
    throw new Error(
      message || `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
    );
  }
}

export function assertDeepEqual<T>(actual: T, expected: T, message?: string): void {
  const actualStr = JSON.stringify(actual, null, 2);
  const expectedStr = JSON.stringify(expected, null, 2);
  if (actualStr !== expectedStr) {
    throw new Error(
      message || `Expected ${expectedStr}, got ${actualStr}`
    );
  }
}

export function assertIncludes(haystack: string, needle: string, message?: string): void {
  if (!haystack.includes(needle)) {
    throw new Error(
      message || `Expected string to include "${needle}"`
    );
  }
}

export function assertArrayLength<T>(arr: T[], length: number, message?: string): void {
  if (arr.length !== length) {
    throw new Error(
      message || `Expected array length ${length}, got ${arr.length}`
    );
  }
}

export function assertGreaterThan(actual: number, expected: number, message?: string): void {
  if (actual <= expected) {
    throw new Error(
      message || `Expected ${actual} to be greater than ${expected}`
    );
  }
}

export function getSummary(): { passed: number; failed: number; total: number } {
  return { passed, failed, total: passed + failed };
}

export function printSummary(suiteName: string): void {
  console.log(`\n${suiteName}: ${passed} passed, ${failed} failed, ${passed + failed} total`);
  const prevPassed = passed;
  const prevFailed = failed;
  passed = 0;
  failed = 0;
  return;
}

export function resetCounters(): void {
  passed = 0;
  failed = 0;
}
