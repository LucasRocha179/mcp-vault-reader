# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-06-20

### Added
- Initial public release of `mcp-vault-reader`.
- Full-text search engine (powered by `MiniSearch`) with fuzzy matching and relevance scoring.
- Markdown / Obsidian vault parsing (wikilinks, backlinks, tags, frontmatter, headings).
- Persistent AI memory vault (`__memory__`) with dedicated read/write/search capabilities.
- Command Line Interface (CLI) to manage vaults (`vault add`, `vault remove`, `vault list`, `vault sync`, `vault info`) and memory status.
- Support for remote GitHub vaults (via shallow clone) and local vaults (in-place indexing).
- Model Context Protocol (MCP) server supporting Stdio and HTTP/SSE transports.
- Comprehensive security controls for HTTP/SSE transport (Bearer Token Auth, CORS, Rate Limiting, DNS Rebinding protection).
