import path from "path";
import crypto from "crypto";
import { Note } from "./types.js";

/**
 * Normaliza caminhos de arquivo convertendo barras invertidas do Windows '\'
 * para barras normais '/' do Unix.
 */
export function normalizePath(p: string): string {
  return p.replace(/\\/g, "/");
}

/**
 * Calcula o hash SHA-1 de uma string para permitir comparações O(1) de alteração de arquivo.
 */
export function calculateHash(content: string): string {
  return crypto.createHash("sha1").update(content).digest("hex");
}

/**
 * Calcula o nível de proximidade entre diretórios compartilhados de dois caminhos.
 * Retorna a quantidade de diretórios coincidentes do topo até a base.
 */
export function getDirectoryProximity(pathA: string, pathB: string): number {
  const normA = normalizePath(pathA);
  const normB = normalizePath(pathB);
  const partsA = normA.split("/");
  const partsB = normB.split("/");
  let commonCount = 0;
  const minLength = Math.min(partsA.length - 1, partsB.length - 1);
  for (let i = 0; i < minLength; i++) {
    if (partsA[i] === partsB[i]) {
      commonCount++;
    } else {
      break;
    }
  }
  return commonCount;
}

/**
 * Resolve o caminho físico relativo de um wikilink (target) para o relativePath
 * correspondente no índice. Normaliza caminhos de forma defensiva para evitar
 * problemas de incompatibilidade de separadores de caminho do sistema operacional.
 */
export function resolveLinkPathInternal(
  target: string,
  fromPath: string,
  notes: Map<string, Note>,
  notesByTitle: Map<string, string[]>,
  notesByFilename?: Map<string, string[]>
): string | null {
  const normFromPath = normalizePath(fromPath);
  let targetPath = normalizePath(target);
  if (!targetPath.endsWith(".md")) {
    targetPath += ".md";
  }

  // 1. Exact path match a partir da raiz da vault
  if (notes.has(targetPath)) {
    return targetPath;
  }

  // 2. Exact path match a partir do diretório do arquivo de origem
  const fromDir = path.dirname(normFromPath);
  const relativeTarget = fromDir === "." ? targetPath : `${fromDir}/${targetPath}`;
  const normalizedTarget = normalizePath(path.normalize(relativeTarget));
  if (notes.has(normalizedTarget)) {
    return normalizedTarget;
  }

  // 3. Exact title match normalizado por lowercase
  const cleanTarget = target.replace(/\.md$/, "");
  const titleKey = cleanTarget.toLowerCase();
  const paths = notesByTitle.get(titleKey);

  if (paths && paths.length > 0) {
    if (paths.length === 1) {
      return paths[0];
    }

    // Colisão de títulos em pastas diferentes: prioriza o arquivo fisicamente mais próximo
    let bestPath = paths[0];
    let maxProximity = -1;
    for (const p of paths) {
      const proximity = getDirectoryProximity(normFromPath, p);
      if (proximity > maxProximity) {
        maxProximity = proximity;
        bestPath = p;
      }
    }
    return bestPath;
  }

  // 4. Exact filename match (basename em lowercase)
  const filenameKey = path.basename(cleanTarget).toLowerCase();
  
  if (notesByFilename) {
    const filePaths = notesByFilename.get(filenameKey);
    if (filePaths && filePaths.length > 0) {
      if (filePaths.length === 1) {
        return filePaths[0];
      }
      
      // Colisão de nomes de arquivo em pastas diferentes: prioriza o arquivo fisicamente mais próximo
      let bestPath = filePaths[0];
      let maxProximity = -1;
      for (const p of filePaths) {
        const proximity = getDirectoryProximity(normFromPath, p);
        if (proximity > maxProximity) {
          maxProximity = proximity;
          bestPath = p;
        }
      }
      return bestPath;
    }
  } else {
    // Busca linear lenta se o mapa notesByFilename não for fornecido (fallback defensivo)
    const matches: string[] = [];
    for (const [notePath] of notes.entries()) {
      const fn = path.basename(notePath, ".md").toLowerCase();
      if (fn === filenameKey) {
        matches.push(notePath);
      }
    }
    if (matches.length > 0) {
      if (matches.length === 1) return matches[0];
      let bestPath = matches[0];
      let maxProximity = -1;
      for (const p of matches) {
        const proximity = getDirectoryProximity(normFromPath, p);
        if (proximity > maxProximity) {
          maxProximity = proximity;
          bestPath = p;
        }
      }
      return bestPath;
    }
  }

  return null;
}
