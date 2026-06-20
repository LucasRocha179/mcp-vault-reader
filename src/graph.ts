import path from "path";
import {
  VaultIndex,
  Note,
  BacklinkEntry,
  RelatedNote,
  GraphData,
  GraphNode,
  GraphEdge,
  GraphOptions,
} from "./types.js";
import {
  normalizePath,
  resolveLinkPathInternal,
} from "./utils.js";

/**
 * Resolve a sintaxe de um wikilink (formato [[Target]] ou [[Target|Alias]])
 * a partir de uma nota de origem para a Nota correspondente no índice.
 * 
 * @param index Índice em memória da vault
 * @param fromPath Caminho relativo da nota que contém o link
 * @param link String bruta do wikilink ou do alvo
 */
export function resolveWikilink(
  index: VaultIndex,
  fromPath: string,
  link: string
): Note | null {
  const normFromPath = normalizePath(fromPath);
  let target = link;
  if (link.startsWith("[[") && link.endsWith("]]")) {
    target = link.substring(2, link.length - 2).trim();
  }

  const parts = target.split("|");
  const linkPart = parts[0].trim();

  let cleanTarget = linkPart;
  if (linkPart.includes("#^")) {
    cleanTarget = linkPart.split("#^")[0].trim();
  } else if (linkPart.includes("#")) {
    cleanTarget = linkPart.split("#")[0].trim();
  }

  const resolvedPath = resolveLinkPathInternal(cleanTarget, normFromPath, index.notes, index.notesByTitle, index.notesByFilename);
  if (resolvedPath) {
    return index.notes.get(resolvedPath) || null;
  }

  return null;
}

/**
 * Retorna todos os backlinks (notas que apontam para a nota fornecida) contendo o contexto.
 * 
 * @param index Índice em memória da vault
 * @param notePath Caminho relativo da nota que recebe os links
 */
export function getBacklinks(index: VaultIndex, notePath: string): BacklinkEntry[] {
  const normNotePath = normalizePath(notePath);
  const incoming = index.backlinks.get(normNotePath);
  if (!incoming || incoming.size === 0) {
    return [];
  }

  const entries: BacklinkEntry[] = [];
  for (const srcPath of incoming) {
    const sourceNote = index.notes.get(srcPath);
    if (!sourceNote) continue;

    // Localiza contexto do link
    let context = "";
    const matchingLinks = sourceNote.links.filter((l) => {
      const resPath = resolveLinkPathInternal(l.target, sourceNote.path, index.notes, index.notesByTitle, index.notesByFilename);
      return resPath === normNotePath;
    });

    const patterns = matchingLinks.map((l) => l.raw);
    if (patterns.length === 0) {
      // Fallback: busca pelo título simples da nota alvo
      const destNote = index.notes.get(normNotePath);
      if (destNote) {
        patterns.push(destNote.title);
      }
    }

    const lines = sourceNote.content.split("\n");
    for (const line of lines) {
      const found = patterns.some((p) => line.includes(p));
      if (found) {
        context = line.trim();
        break;
      }
    }

    // Se nenhuma linha específica contiver a correspondência, extrai o início da nota
    if (!context) {
      context = sourceNote.content.substring(0, 150).trim() + (sourceNote.content.length > 150 ? "..." : "");
    }

    entries.push({
      path: srcPath,
      title: sourceNote.title,
      context,
    });
  }

  return entries;
}

/**
 * Encontra notas conceitualmente relacionadas à nota dada, baseando-se em:
 * 1. Links de saída (peso 5)
 * 2. Backlinks de entrada (peso 3)
 * 3. Tags compartilhadas (peso 1 por tag coincidente)
 * 
 * @param index Índice em memória da vault
 * @param notePath Caminho relativo da nota de origem
 */
export function getRelatedNotes(index: VaultIndex, notePath: string): RelatedNote[] {
  const normNotePath = normalizePath(notePath);
  const centerNote = index.notes.get(normNotePath);
  if (!centerNote) {
    return [];
  }

  const scores = new Map<string, { relation: "link" | "backlink" | "tag"; score: number }>();

  // 1. Links de saída (peso 5)
  for (const link of centerNote.links) {
    const resolved = resolveLinkPathInternal(link.target, centerNote.path, index.notes, index.notesByTitle, index.notesByFilename);
    if (resolved && resolved !== normNotePath) {
      scores.set(resolved, { relation: "link", score: 5 });
    }
  }

  // 2. Backlinks de entrada (peso 3)
  const incoming = index.backlinks.get(normNotePath);
  if (incoming) {
    for (const srcPath of incoming) {
      if (srcPath !== normNotePath) {
        const existing = scores.get(srcPath);
        if (existing) {
          scores.set(srcPath, {
            relation: "link", // Mantém o relacionamento de maior peso
            score: existing.score + 3,
          });
        } else {
          scores.set(srcPath, { relation: "backlink", score: 3 });
        }
      }
    }
  }

  // 3. Tags compartilhadas (peso 1 por tag)
  for (const tag of centerNote.tags) {
    const cleanTag = tag.toLowerCase();
    const tagPaths = index.tags.get(cleanTag);
    if (tagPaths) {
      for (const tPath of tagPaths) {
        if (tPath !== normNotePath) {
          const existing = scores.get(tPath);
          if (existing) {
            scores.set(tPath, {
              relation: existing.relation,
              score: existing.score + 1,
            });
          } else {
            scores.set(tPath, { relation: "tag", score: 1 });
          }
        }
      }
    }
  }

  const related: RelatedNote[] = [];
  for (const [pathKey, info] of scores.entries()) {
    const targetNote = index.notes.get(pathKey);
    if (targetNote) {
      related.push({
        path: pathKey,
        title: targetNote.title,
        relation: info.relation,
        score: info.score,
      });
    }
  }

  return related.sort((a, b) => b.score - a.score);
}

/**
 * Constrói o grafo de relacionamentos (arestas e nós) de uma vault markdown.
 * Se uma nota central (center) for fornecida, limita a busca local utilizando
 * busca em largura (BFS) e profundidade restrita. Caso contrário, monta o grafo global.
 * 
 * @param index Índice em memória da vault
 * @param options Configurações de limite, nó central e profundidade
 */
export function getGraph(index: VaultIndex, options?: GraphOptions): GraphData {
  const centerPath = options?.center ? normalizePath(options.center) : undefined;

  // 1. Grafo Localizado (BFS a partir do nó central)
  if (centerPath && index.notes.has(centerPath)) {
    const visited = new Set<string>();
    const queue: Array<{ path: string; depth: number }> = [];
    const edges: GraphEdge[] = [];

    queue.push({ path: centerPath, depth: 0 });
    visited.add(centerPath);

    const maxDepth = options?.depth ?? 2;
    const maxNodes = options?.maxNodes ?? 100;

    while (queue.length > 0 && visited.size < maxNodes) {
      const { path: currentPath, depth: currentDepth } = queue.shift()!;

      if (currentDepth >= maxDepth) continue;

      const currentNote = index.notes.get(currentPath);
      if (!currentNote) continue;

      // Processa links de saída
      for (const link of currentNote.links) {
        const resolved = resolveLinkPathInternal(link.target, currentPath, index.notes, index.notesByTitle, index.notesByFilename);
        if (resolved && resolved !== currentPath) {
          const alreadyVisited = visited.has(resolved);
          // I3: Verifica limite maxNodes antes de adicionar
          if (alreadyVisited || visited.size < maxNodes) {
            if (!edges.some((e) => e.source === currentPath && e.target === resolved)) {
              edges.push({ source: currentPath, target: resolved });
            }
            if (!alreadyVisited) {
              visited.add(resolved);
              queue.push({ path: resolved, depth: currentDepth + 1 });
            }
          }
        }
      }

      // Processa links de entrada (backlinks)
      const incoming = index.backlinks.get(currentPath);
      if (incoming) {
        for (const srcPath of incoming) {
          if (srcPath !== currentPath) {
            const alreadyVisited = visited.has(srcPath);
            // I3: Verifica limite maxNodes antes de adicionar
            if (alreadyVisited || visited.size < maxNodes) {
              if (!edges.some((e) => e.source === srcPath && e.target === currentPath)) {
                edges.push({ source: srcPath, target: currentPath });
              }
              if (!alreadyVisited) {
                visited.add(srcPath);
                queue.push({ path: srcPath, depth: currentDepth + 1 });
              }
            }
          }
        }
      }
    }

    const nodes: GraphNode[] = Array.from(visited).map((p) => {
      const note = index.notes.get(p);
      return {
        path: p,
        title: note ? note.title : path.basename(p, ".md"),
        type: "note",
      };
    });

    return { nodes, edges };
  }

  // 2. Grafo Global (Varredura geral de nós e arestas até o limite maxNodes)
  const maxNodes = options?.maxNodes ?? 100;
  const notesList = Array.from(index.notes.values()).slice(0, maxNodes);
  const pathsSet = new Set(notesList.map((n) => n.path));

  const nodes: GraphNode[] = notesList.map((note) => ({
    path: note.path,
    title: note.title,
    type: "note",
  }));

  const edges: GraphEdge[] = [];
  for (const note of notesList) {
    for (const link of note.links) {
      const resolved = resolveLinkPathInternal(link.target, note.path, index.notes, index.notesByTitle, index.notesByFilename);
      if (resolved && resolved !== note.path && pathsSet.has(resolved)) {
        if (!edges.some((e) => e.source === note.path && e.target === resolved)) {
          edges.push({ source: note.path, target: resolved });
        }
      }
    }
  }

  return { nodes, edges };
}
