# Contributing to mcp-vault-reader

Thank you for your interest in contributing to `mcp-vault-reader`! We welcome bug reports, feature suggestions, documentation improvements, and pull requests.

This document guides you through setting up your development environment, testing, style rules, and details our development workflows.

---

## 🏗️ Architecture Overview

`mcp-vault-reader` is built with TypeScript and ESM. It leverages the following modules:
1. **Types (`src/types.ts`)**: Defines data models and MCP tool inputs/outputs. Always check here when adding new functionality.
2. **Vault Manager (`src/vault-manager.ts`)**: Manages registry config (`config.json`), repository synchronization, and the memory state map.
3. **Indexer (`src/indexer.ts`)**: Scans Markdown files, parses frontmatter using `gray-matter`, extracts wikilinks, headings, and tags, and builds search matrices.
4. **Search Engine (`src/search-engine.ts`)**: Integrates `MiniSearch` for high-performance client-side full-text search with customizable weighting.
5. **Graph Engine (`src/graph.ts`)**: Handles link connection mappings (backlinks, related note calculations, and Zettelkasten wikilink resolution).
6. **MCP Server (`src/index.ts` & `src/resources.ts`)**: Instantiates the Model Context Protocol handlers, exposing tools and resources.
7. **Security & Transports (`src/http-server.ts` & `src/http-security.ts`)**: Hosts SSE/HTTP communication with CORS, rate-limiting, and bearer token protection.

---

## 🛠️ Development Setup

Ensure you have **Node.js 20 or higher** installed.

1. **Fork and Clone** the repository.
2. **Install Dependencies**:
   ```bash
   npm install
   ```
3. **Build the Project**:
   ```bash
   npm run build
   ```
4. **Run TypeScript Watcher** (continuous recompilation):
   ```bash
   npm run watch
   ```

---

## 🧪 Testing

We value test coverage. Any new features or bug fixes must be accompanied by unit tests.

### Running Tests
Execute the test runner (utilizing `tsx`):
```bash
npm test
```
All unit tests are located in the `__tests__/` directory.

### Interactive Debugging
You can interactively test the MCP tools using the **MCP Inspector**:
```bash
npm run inspector
```
Open the provided browser link to manually execute and inspect server payloads.

---

## 🛡️ Coding Guidelines

To keep the codebase high-quality, please adhere to these guidelines:

### TypeScript & Linting
- **Strict Typing**: Explicit `any` or `unknown` should be avoided. Use proper Interfaces and type guards.
- **Linting**: Ensure code conforms to lint rules by running:
  ```bash
  npx eslint src
  ```
- **File Naming**: Use `kebab-case` for source file names (e.g., `vault-manager.ts`, `search-engine.ts`).

### Concurrency & Performance
- **Atomic Index Swaps**: When indexing or syncing a vault, create a new, temporary `VaultIndex` variable and assign it to the active Map at the end. Never modify the active index incrementally while serving user requests.
- **Non-blocking I/O**: Use async/await and non-blocking file APIs. Ensure Git subprocess executions pass `process.env.GIT_TERMINAL_PROMPT = "0"` to prevent interactive terminal hangs.

### Error Handling & Logging
- **Typed Errors**: Do not throw generic `Error` objects. Use the typed factory functions in `src/error-handler.ts`.
- **Server Logging**: Never use `console.log` directly in server modules as it corrupts the STDIO channel. Use `logMessage()` from `src/logging.ts`.

---

## 🚀 Pull Request Process

1. Create a descriptive feature branch: `git checkout -b feat/my-new-feature` or `bugfix/issue-description`.
2. Make your changes and write tests.
3. Verify that the build succeeds without compiler errors:
   ```bash
   npm run build
   ```
4. Verify that all tests pass:
   ```bash
   npm test
   ```
5. Ensure code quality and formatting are correct.
6. Commit your changes. Commit messages should be clear and follow conventional syntax (e.g., `feat: add filter to vault search`, `fix: handle empty tag parsing`).
7. Open a Pull Request against the `main` branch. Provide a clear summary of your changes in the PR description.
