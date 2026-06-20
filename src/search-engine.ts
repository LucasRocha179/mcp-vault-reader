import MiniSearch from "minisearch";
import { Note, SearchResult } from "./types.js";

/**
 * Interface que define a estrutura de um documento a ser inserido no índice do MiniSearch.
 */
export interface SearchDocument {
  id: string;
  path: string;
  title: string;
  content: string;
  tags: string[];
  headings: string[];
}

/**
 * Cria e configura uma nova instância de índice do MiniSearch
 * seguindo as especificações de boosts e campos a serem armazenados.
 */
export function createSearchIndex(): MiniSearch<SearchDocument> {
  return new MiniSearch<SearchDocument>({
    fields: ["title", "content", "tags", "path"],
    // Armazenamos o content para viabilizar a geração rápida de snippets contextualizados
    storeFields: ["title", "path", "tags", "headings", "content"],
    searchOptions: {
      boost: { title: 5, tags: 3, path: 2, content: 1 },
      fuzzy: 0.2,
      prefix: true,
    },
  });
}

/**
 * Converte as notas no modelo SearchDocument e as adiciona ao índice MiniSearch de forma assíncrona.
 * 
 * @param index Instância de índice do MiniSearch
 * @param notes Array de notas a serem adicionadas
 */
export async function addToIndex(
  index: MiniSearch<SearchDocument>,
  notes: Note[]
): Promise<void> {
  const searchDocs: SearchDocument[] = notes.map((note) => ({
    id: note.path,
    path: note.path,
    title: note.title,
    content: note.content,
    tags: note.tags,
    headings: note.headings,
  }));
  await index.addAllAsync(searchDocs);
}

/**
 * Gera um snippet de aproximadamente 200 caracteres ao redor da primeira correspondência dos termos buscados.
 * 
 * @param content Conteúdo limpo do markdown da nota
 * @param query Query de busca principal
 * @param matchTerms Lista de termos específicos que deram match no MiniSearch
 */
function generateSnippet(content: string, query: string, matchTerms: string[]): string {
  if (!content) return "";

  const termsToSearch = matchTerms.length > 0 ? matchTerms : [query];
  let firstMatchIndex = -1;

  const contentLower = content.toLowerCase();
  for (const term of termsToSearch) {
    const idx = contentLower.indexOf(term.toLowerCase());
    if (idx !== -1) {
      firstMatchIndex = idx;
      break;
    }
  }

  // Se nenhum termo for explicitamente encontrado no corpo, retorna o início do texto
  if (firstMatchIndex === -1) {
    return content.substring(0, 200).trim() + (content.length > 200 ? "..." : "");
  }

  const targetSnippetLength = 200;
  const start = Math.max(0, firstMatchIndex - Math.floor(targetSnippetLength / 2));
  const end = Math.min(content.length, start + targetSnippetLength);

  let snippet = content.substring(start, end);

  if (start > 0) {
    snippet = "..." + snippet;
  }
  if (end < content.length) {
    snippet = snippet + "...";
  }

  return snippet.trim();
}

/**
 * Executa uma busca textual no índice do MiniSearch.
 * 
 * @param index Instância de índice do MiniSearch
 * @param query String da busca
 * @param options Opções de limites, fuzzy ou campos específicos
 */
export function search(
  index: MiniSearch<SearchDocument>,
  query: string,
  options?: { limit?: number; fuzzy?: boolean; prefix?: boolean; fields?: string[] }
): SearchResult[] {
  const limit = options?.limit ?? 20;

  const miniSearchResults = index.search(query, {
    fuzzy: options?.fuzzy ? 0.2 : undefined,
    prefix: options?.prefix ?? true,
    fields: options?.fields,
  });

  return miniSearchResults.slice(0, limit).map((res) => {
    const pathValue = (res.path as string) || (res.id as string);
    const title = (res.title as string) || "";
    const tags = (res.tags as string[]) ?? [];
    const content = (res.content as string) || "";
    const matchTerms = Object.keys(res.match || {});

    const snippet = generateSnippet(content, query, matchTerms);

    return {
      path: pathValue,
      title,
      score: res.score,
      snippet,
      tags,
      matchTerms,
    };
  });
}

/**
 * Consolida e ordena resultados de busca de múltiplos índices (multi-vault search).
 * Normaliza os scores pelo melhor resultado do batch consolidado para tornar
 * comparações entre vaults com escalas distintas significativas.
 *
 * @param resultsList Lista contendo arrays de resultados de busca obtidos de cada vault
 * @param limit Número máximo final de resultados consolidados
 */
export function mergeSearchResults(
  resultsList: SearchResult[][],
  limit: number = 20
): SearchResult[] {
  const merged = resultsList.flat();
  if (merged.length === 0) return [];

  const maxScore = merged[0].score > 0 ? merged[0].score : 1.0;

  // Ordena por score decrescente antes de normalizar para que o "top 1" do
  // batch seja o denominador correto.
  merged.sort((a, b) => b.score - a.score);
  const normalized = merged.map((r) => ({ ...r, score: r.score / maxScore }));
  return normalized.slice(0, limit);
}
