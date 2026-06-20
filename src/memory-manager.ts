import { promises as fs } from "fs";
import path from "path";
import matter from "gray-matter";
import { Note, VaultIndex } from "./types.js";
import { addNoteToIndex, parseNote, removeNoteFromIndex } from "./indexer.js";
import { normalizePath } from "./utils.js";
import {
  createMemoryInvalidPathError,
  createMemoryNoteNotFoundError,
  createMemoryPathTraversalError,
} from "./error-handler.js";

export interface GenerateFrontmatterOptions {
  title?: string;
  tags?: string[];
  source?: string;
  existingFrontmatter?: Record<string, unknown>;
}

export interface WriteMemoryNoteOptions {
  title?: string;
  tags?: string[];
  source?: string;
}

function isOutsideMemoryRoot(relative: string): boolean {
  const normRelative = normalizePath(relative);
  return normRelative === ".." || normRelative.startsWith("../") || path.isAbsolute(normRelative);
}

/**
 * Valida e normaliza o caminho relativo de uma nota na memory vault.
 */
export function validateMemoryNotePath(notePath: string): string {
  if (notePath.includes("\0")) {
    throw createMemoryPathTraversalError(notePath);
  }

  const normalized = normalizePath(path.normalize(notePath));

  if (path.isAbsolute(normalized)) {
    throw createMemoryPathTraversalError(notePath);
  }

  if (normalized.split("/").some((segment) => segment === "..")) {
    throw createMemoryPathTraversalError(notePath);
  }

  if (!normalized.endsWith(".md")) {
    throw createMemoryInvalidPathError(notePath);
  }

  return normalized;
}

/**
 * Resolve o caminho absoluto da nota e garante que permanece dentro da memory vault.
 */
function resolveMemoryAbsolutePath(memoryPath: string, notePath: string): string {
  const normalizedNotePath = validateMemoryNotePath(notePath);
  const absoluteMemoryPath = path.resolve(memoryPath);
  const absolutePath = path.resolve(absoluteMemoryPath, normalizedNotePath);
  const relative = path.relative(absoluteMemoryPath, absolutePath);

  if (isOutsideMemoryRoot(relative)) {
    throw createMemoryPathTraversalError(notePath);
  }

  return absolutePath;
}

/**
 * Monta o frontmatter YAML para criação ou atualização de nota.
 */
export function generateFrontmatter(options: GenerateFrontmatterOptions): Record<string, unknown> {
  const { title, tags, source, existingFrontmatter } = options;
  const frontmatter: Record<string, unknown> = {};
  const isUpdate = !!existingFrontmatter;

  if (isUpdate) {
    if (existingFrontmatter.created !== undefined) {
      frontmatter.created = existingFrontmatter.created;
    }
    frontmatter.updated = new Date().toISOString();
  } else {
    frontmatter.created = new Date().toISOString();
  }

  if (title !== undefined) {
    frontmatter.title = title;
  }

  if (tags !== undefined && tags.length > 0) {
    frontmatter.tags = tags;
  }

  if (source !== undefined) {
    frontmatter.source = source;
  }

  return frontmatter;
}

/**
 * Serializa frontmatter YAML e corpo markdown em um único arquivo.
 */
export function serializeNote(frontmatter: Record<string, unknown>, content: string): string {
  return matter.stringify(content, frontmatter);
}

/**
 * Remove diretórios vazios subindo na árvore até a raiz da memory vault.
 */
function sameResolvedPath(a: string, b: string): boolean {
  return normalizePath(path.resolve(a)).toLowerCase() === normalizePath(path.resolve(b)).toLowerCase();
}

async function removeEmptyDirsUpTo(memoryPath: string, dirPath: string): Promise<void> {
  const absoluteMemoryPath = path.resolve(memoryPath);
  let current = path.resolve(dirPath);

  while (!sameResolvedPath(current, absoluteMemoryPath)) {
    const relative = path.relative(absoluteMemoryPath, current);
    if (isOutsideMemoryRoot(relative)) {
      break;
    }

    try {
      const entries = await fs.readdir(current);
      if (entries.length > 0) {
        break;
      }
      await fs.rmdir(current);
      current = path.dirname(current);
    } catch (err) {
      console.error(
        `[memory-manager] Failed to remove empty directory '${current}': ${err instanceof Error ? err.message : String(err)}`
      );
      break;
    }
  }
}

/**
 * Cria ou atualiza uma nota na memory vault e reindexa incrementalmente.
 */
export async function writeMemoryNote(
  memoryPath: string,
  notePath: string,
  content: string,
  options: WriteMemoryNoteOptions,
  vaultIndex: VaultIndex
): Promise<Note> {
  const normalizedNotePath = validateMemoryNotePath(notePath);
  const absoluteMemoryPath = path.resolve(memoryPath);
  const absolutePath = resolveMemoryAbsolutePath(memoryPath, normalizedNotePath);

  const existingNote = vaultIndex.notes.get(normalizedNotePath);
  const isUpdate = existingNote !== undefined;

  const frontmatter = generateFrontmatter({
    title: options.title,
    tags: options.tags,
    source: options.source,
    existingFrontmatter: existingNote?.frontmatter,
  });

  const serialized = serializeNote(frontmatter, content);
  await fs.mkdir(path.dirname(absolutePath), { recursive: true });

  if (isUpdate) {
    removeNoteFromIndex(vaultIndex, normalizedNotePath);
  }

  await fs.writeFile(absolutePath, serialized, "utf-8");

  const newNote = await parseNote(absolutePath, absoluteMemoryPath);
  addNoteToIndex(vaultIndex, newNote);

  return newNote;
}

/**
 * Remove uma nota da memory vault, do índice e limpa diretórios vazios.
 */
export async function deleteMemoryNote(
  memoryPath: string,
  notePath: string,
  vaultIndex: VaultIndex
): Promise<void> {
  const normalizedNotePath = validateMemoryNotePath(notePath);
  const absolutePath = resolveMemoryAbsolutePath(memoryPath, normalizedNotePath);

  if (!vaultIndex.notes.has(normalizedNotePath)) {
    throw createMemoryNoteNotFoundError(normalizedNotePath);
  }

  removeNoteFromIndex(vaultIndex, normalizedNotePath);
  await fs.unlink(absolutePath);
  await removeEmptyDirsUpTo(memoryPath, path.dirname(absolutePath));
}