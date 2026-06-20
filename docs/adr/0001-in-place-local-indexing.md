# ADR 0001: Indexação In-Place para Vaults Locais

## Status
Aprovado

## Contexto
O design original propunha que vaults locais fornecidas pelo usuário fossem copiadas (via `fs.cp`) recursivamente para um diretório interno da ferramenta (`~/.mcp-vault-reader/vaults/`). No entanto, vaults do Obsidian/Zettelkasten frequentemente contêm uma enorme quantidade de arquivos binários e de mídia (imagens, anexos, PDFs, áudio, vídeos). Copiar todos esses arquivos duplicaria o uso de disco do usuário e causaria grande sobrecarga de I/O em vaults de múltiplos gigabytes, tornando a operação de adição e sincronização extremamente lenta.

## Decisão
Decidimos utilizar a abordagem de indexação **in-place** (no local original) para vaults locais. 

*   O caminho original fornecido pelo usuário é salvo diretamente no `config.json` como o `localPath`.
*   O indexador e o buscador leem os arquivos markdown (`.md`) diretamente do caminho original.
*   Nenhum arquivo físico local é copiado ou movido.
*   Apenas vaults originadas do GitHub são clonadas/salvas localmente dentro do diretório interno `~/.mcp-vault-reader/vaults/`.

## Consequências
*   **Positivas:**
    *   Uso de disco zero para cópia de dados locais.
    *   Sincronização instantânea de vaults locais (apenas reindexação do grafo e do buscador em memória, sem cópias).
    *   Suporta vaults gigantescas instantaneamente.
*   **Negativas:**
    *   Se o usuário mover ou deletar a pasta original da vault, o servidor MCP retornará um erro de diretório inacessível até que o caminho seja atualizado ou removido do config.
