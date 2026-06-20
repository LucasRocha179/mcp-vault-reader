import { promises as fs } from "fs";
import path from "path";
import fg from "fast-glob";
import matter from "gray-matter";
import { Note, Wikilink, VaultConfig, VaultIndex } from "./types.js";
import { createSearchIndex, SearchDocument } from "./search-engine.js";
import { createIndexError } from "./error-handler.js";
import {
  normalizePath,
  calculateHash,
  resolveLinkPathInternal,
} from "./utils.js";

/**
 * Remove blocos de código (cercados por ``` ou inline por `) do conteúdo do markdown.
 * Útil para evitar a captura de falsos positivos na extração de tags ou links.
 */
function stripCodeBlocks(content: string): string {
  let cleaned = content.replace(/```[\s\S]*?```/g, "");
  cleaned = cleaned.replace(/`[^`\r\n]+`/g, "");
  return cleaned;
}

/**
 * Extrai todos os wikilinks ([[Link Target]] ou [[Link Target|Alias]]) de um texto markdown.
 */
export function extractWikilinks(content: string): Wikilink[] {
  const cleaned = stripCodeBlocks(content);
  const wikilinkRegex = /\[\[([^\]]+)\]\]/g;
  const links: Wikilink[] = [];
  let match;

  while ((match = wikilinkRegex.exec(cleaned)) !== null) {
    const raw = match[0];
    const inner = match[1].trim();
    if (!inner) continue;

    const parts = inner.split("|");
    const linkPart = parts[0].trim();
    const alias = parts[1] ? parts[1].trim() : null;

    let target = linkPart;
    let heading: string | null = null;
    let blockId: string | null = null;

    if (linkPart.includes("#^")) {
      const subParts = linkPart.split("#^");
      target = subParts[0].trim();
      blockId = subParts[1].trim();
    } else if (linkPart.includes("#")) {
      const subParts = linkPart.split("#");
      target = subParts[0].trim();
      heading = subParts[1].trim();
    }

    links.push({
      raw,
      target,
      alias,
      heading,
      blockId,
    });
  }

  return links;
}

/**
 * Extrai tags mesclando as especificadas no frontmatter e hashtags inline (#tag) no corpo.
 */
export function extractTags(content: string, frontmatter: Record<string, unknown>): string[] {
  const tagsSet = new Set<string>();

  // 1. Tags do Frontmatter
  if (frontmatter && frontmatter.tags) {
    const rawTags = frontmatter.tags;
    if (Array.isArray(rawTags)) {
      rawTags.forEach((t) => {
        if (typeof t === "string") {
          tagsSet.add(t.trim().toLowerCase().replace(/^#/, ""));
        }
      });
    } else if (typeof rawTags === "string") {
      rawTags.split(/[\s,]+/).forEach((t) => {
        const cleaned = t.trim().toLowerCase().replace(/^#/, "");
        if (cleaned) {
          tagsSet.add(cleaned);
        }
      });
    }
  }

  // 2. Hashtags inline no corpo do texto (desconsiderando blocos de código)
  const cleanedContent = stripCodeBlocks(content);
  const tagRegex = /(?:^|\s)#([\w-]+)/g;
  let match;
  while ((match = tagRegex.exec(cleanedContent)) !== null) {
    const tag = match[1].trim().toLowerCase();
    if (tag && !/^\d+$/.test(tag)) {
      tagsSet.add(tag);
    }
  }

  return Array.from(tagsSet);
}

/**
 * Extrai todas as headings (títulos de seção H1-H6) de um markdown.
 */
export function extractHeadings(content: string): string[] {
  const headings: string[] = [];
  const cleaned = stripCodeBlocks(content);
  const headingRegex = /^#{1,6}\s+(.+)$/gm;
  let match;
  while ((match = headingRegex.exec(cleaned)) !== null) {
    headings.push(match[1].trim());
  }
  return headings;
}

/**
 * Determina o título principal de uma nota, seguindo a ordem de prioridades:
 * 1. Propriedade 'title' no frontmatter YAML
 * 2. Primeiro H1 (# Título) encontrado no corpo do markdown
 * 3. Fallback para o nome do arquivo sem extensão
 */
export function extractTitle(
  frontmatter: Record<string, unknown>,
  content: string,
  filename: string
): string {
  if (frontmatter && typeof frontmatter.title === "string" && frontmatter.title.trim()) {
    return frontmatter.title.trim();
  }

  const cleaned = stripCodeBlocks(content);
  const h1Match = /^#\s+(.+)$/m.exec(cleaned);
  if (h1Match && h1Match[1].trim()) {
    return h1Match[1].trim();
  }

  return filename;
}

/**
 * Executa o parse completo de um arquivo markdown individual, mapeando-o para o objeto Note.
 * 
 * @param filePath Caminho absoluto do arquivo físico no disco
 * @param vaultRoot Caminho absoluto da raiz da vault
 */
export async function parseNote(filePath: string, vaultRoot: string): Promise<Note> {
  try {
    const rawContent = await fs.readFile(filePath, "utf-8");
    
    // Normalização defensiva de caminhos (C3)
    const normVaultRoot = normalizePath(vaultRoot);
    const normFilePath = normalizePath(filePath);
    const relativePath = normalizePath(path.relative(normVaultRoot, normFilePath));

    const { data: frontmatter, content: body } = matter(rawContent);
    const filename = path.basename(filePath, ".md");
    const title = extractTitle(frontmatter, body, filename);
    const tags = extractTags(body, frontmatter);
    const links = extractWikilinks(body);
    const headings = extractHeadings(body);

    const stats = await fs.stat(filePath);
    const mtime = stats.mtimeMs;
    
    // Cálculo do hash SHA-1 do conteúdo bruto (M6)
    const hash = calculateHash(rawContent);

    return {
      path: relativePath,
      title,
      content: body,
      rawContent,
      frontmatter,
      tags,
      links,
      headings,
      filePath: normFilePath,
      mtime,
      hash,
    };
  } catch (error) {
    throw new Error(
      `Falha ao fazer parse da nota em '${filePath}': ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

function removePathFromKeyedArray(
  map: Map<string, string[]>,
  key: string,
  notePath: string
): void {
  const list = map.get(key);
  if (!list) return;

  const filtered = list.filter((p) => p !== notePath);
  if (filtered.length === 0) {
    map.delete(key);
  } else {
    map.set(key, filtered);
  }
}

function syncNoteFolder(index: VaultIndex, notePath: string, action: "add" | "remove"): void {
  const folder = path.dirname(notePath);
  if (!folder || folder === ".") return;

  if (action === "add") {
    if (!index.folders.includes(folder)) {
      index.folders = [...index.folders, folder].sort();
    }
    return;
  }

  const hasNotesInFolder = Array.from(index.notes.values()).some(
    (n) => path.dirname(n.path) === folder
  );
  if (!hasNotesInFolder) {
    index.folders = index.folders.filter((f) => f !== folder);
  }
}

/**
 * Remove uma nota do índice em memória de forma incremental e idempotente.
 */
export function removeNoteFromIndex(index: VaultIndex, notePath: string): void {
  const note = index.notes.get(notePath);
  if (!note) return;

  for (const link of note.links) {
    const resolvedPath = resolveLinkPathInternal(
      link.target,
      note.path,
      index.notes,
      index.notesByTitle,
      index.notesByFilename
    );
    if (resolvedPath) {
      const backlinkSet = index.backlinks.get(resolvedPath);
      if (backlinkSet) {
        backlinkSet.delete(notePath);
        if (backlinkSet.size === 0) {
          index.backlinks.delete(resolvedPath);
        }
      }
    }
  }

  index.backlinks.delete(notePath);

  for (const tag of note.tags) {
    const cleanTag = tag.toLowerCase();
    const tagPaths = index.tags.get(cleanTag);
    if (tagPaths) {
      tagPaths.delete(notePath);
      if (tagPaths.size === 0) {
        index.tags.delete(cleanTag);
      }
    }
  }

  removePathFromKeyedArray(index.notesByTitle, note.title.toLowerCase(), notePath);
  removePathFromKeyedArray(
    index.notesByFilename,
    path.basename(note.path, ".md").toLowerCase(),
    notePath
  );

  index.notes.delete(notePath);
  index.searchIndex.discard(notePath);
  syncNoteFolder(index, notePath, "remove");
}

/**
 * Adiciona ou reinsere uma nota no índice em memória de forma incremental.
 * Para atualizações, chame `removeNoteFromIndex()` antes desta função.
 */
export function addNoteToIndex(index: VaultIndex, note: Note): void {
  if (index.notes.has(note.path)) {
    throw createIndexError(
      index.config.name,
      new Error(
        `Note '${note.path}' already exists in index. Call removeNoteFromIndex() before addNoteToIndex().`
      )
    );
  }

  index.notes.set(note.path, note);

  const titleKey = note.title.toLowerCase();
  const titleList = index.notesByTitle.get(titleKey) ?? [];
  if (!titleList.includes(note.path)) {
    titleList.push(note.path);
  }
  index.notesByTitle.set(titleKey, titleList);

  const filenameKey = path.basename(note.path, ".md").toLowerCase();
  const fileList = index.notesByFilename.get(filenameKey) ?? [];
  if (!fileList.includes(note.path)) {
    fileList.push(note.path);
  }
  index.notesByFilename.set(filenameKey, fileList);

  for (const tag of note.tags) {
    const cleanTag = tag.toLowerCase();
    let tagPaths = index.tags.get(cleanTag);
    if (!tagPaths) {
      tagPaths = new Set();
      index.tags.set(cleanTag, tagPaths);
    }
    tagPaths.add(note.path);
  }

  for (const link of note.links) {
    const resolvedPath = resolveLinkPathInternal(
      link.target,
      note.path,
      index.notes,
      index.notesByTitle,
      index.notesByFilename
    );
    if (resolvedPath) {
      let backlinkSet = index.backlinks.get(resolvedPath);
      if (!backlinkSet) {
        backlinkSet = new Set();
        index.backlinks.set(resolvedPath, backlinkSet);
      }
      backlinkSet.add(note.path);
    }
  }

  index.searchIndex.add({
    id: note.path,
    path: note.path,
    title: note.title,
    content: note.content,
    tags: note.tags,
    headings: note.headings,
  });

  syncNoteFolder(index, note.path, "add");
}

/**
 * Constrói o índice completo em memória para uma vault de diretório local físico.
 * 
 * @param vaultPath Caminho físico absoluto ou relativo da raiz da vault
 * @param config Configurações associadas à vault
 */
export async function buildIndex(vaultPath: string, config: VaultConfig): Promise<VaultIndex> {
  try {
    const absoluteVaultPath = normalizePath(path.resolve(vaultPath));

    // M5: Usando cwd e padrão relativo para suportar Windows
    const files = await fg("**/*.md", { cwd: absoluteVaultPath, onlyFiles: true });

    const notes = new Map<string, Note>();
    const notesByTitle = new Map<string, string[]>();
    const notesByFilename = new Map<string, string[]>();
    const backlinks = new Map<string, Set<string>>();
    const tags = new Map<string, Set<string>>();
    const searchIndex = createSearchIndex();
    const foldersSet = new Set<string>();

    // 2. Executa o parse e preenchimento inicial de notas
    const parsedNotes: Note[] = [];
    for (const file of files) {
      const fullPath = normalizePath(path.join(absoluteVaultPath, file));
      const note = await parseNote(fullPath, absoluteVaultPath);
      notes.set(note.path, note);

      const titleKey = note.title.toLowerCase();
      let list = notesByTitle.get(titleKey);
      if (!list) {
        list = [];
        notesByTitle.set(titleKey, list);
      }
      list.push(note.path);

      const filenameKey = path.basename(note.path, ".md").toLowerCase();
      let fileList = notesByFilename.get(filenameKey);
      if (!fileList) {
        fileList = [];
        notesByFilename.set(filenameKey, fileList);
      }
      fileList.push(note.path);

      const folder = path.dirname(note.path);
      if (folder && folder !== ".") {
        foldersSet.add(folder);
      }

      parsedNotes.push(note);
    }

    // 3. Constrói coleções de backlinks e tags baseados no mapeamento completo de notas resolvido
    for (const note of parsedNotes) {
      // Indexa as tags da nota
      for (const tag of note.tags) {
        const cleanTag = tag.toLowerCase();
        let tagPaths = tags.get(cleanTag);
        if (!tagPaths) {
          tagPaths = new Set();
          tags.set(cleanTag, tagPaths);
        }
        tagPaths.add(note.path);
      }

      // Indexa os backlinks resolvendo os wikilinks da nota
      for (const link of note.links) {
        const resolvedPath = resolveLinkPathInternal(link.target, note.path, notes, notesByTitle, notesByFilename);
        if (resolvedPath) {
          let backlinkSet = backlinks.get(resolvedPath);
          if (!backlinkSet) {
            backlinkSet = new Set();
            backlinks.set(resolvedPath, backlinkSet);
          }
          backlinkSet.add(note.path);
        }
      }
    }

    // 4. Indexação textual no MiniSearch
    const searchDocs: SearchDocument[] = parsedNotes.map((note) => ({
      id: note.path,
      path: note.path,
      title: note.title,
      content: note.content,
      tags: note.tags,
      headings: note.headings,
    }));

    await searchIndex.addAllAsync(searchDocs);

    return {
      config,
      notes,
      notesByTitle,
      notesByFilename,
      backlinks,
      tags,
      searchIndex,
      folders: Array.from(foldersSet).sort(),
    };
  } catch (error) {
    throw createIndexError(config.name, error);
  }
}
