#!/usr/bin/env node

/**
 * Reads the version from package.json and writes it to src/version.ts.
 * Called automatically by `npm version` via the postversion script.
 *
 * Usage: node scripts/update-version.js
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');

const packageJson = JSON.parse(readFileSync(join(rootDir, 'package.json'), 'utf-8'));
const version = packageJson.version;

const versionFileContent = `export const packageVersion = "${version}";\n`;
writeFileSync(join(rootDir, 'src', 'version.ts'), versionFileContent);

console.log(`Updated src/version.ts to version ${version}`);
console.log(`v${version}`);
