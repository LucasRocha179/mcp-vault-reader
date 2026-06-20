# ADR 0002: Swap Atômico de Índices durante Sincronização

## Status
Aprovado

## Contexto
O servidor `mcp-vault-reader` é stateful e mantém em memória o índice de busca e o grafo de backlinks de todas as vaults ativas. Quando uma operação de sincronização (`sync`) é iniciada (seja via CLI ou via ferramenta MCP `vault_sync`), o índice precisa ser inteiramente reconstruído a partir do disco. Se modificarmos o índice ativo de forma incremental ou se esvaziarmos o índice antes de iniciar a reindexação, requisições de leitura concorrentes feitas por clientes MCP no mesmo momento falharão ou lerão dados incompletos/vazios.

## Decisão
Decidimos implementar o padrão de **Swap Atômico** (Atomic Reference Swap) para a atualização dos índices:

1.  Durante a sincronização, o `VaultManager` instancia e preenche um novo índice `VaultIndex` (contendo MiniSearch, backlinks map, notesByTitle, etc.) em uma variável temporária local.
2.  Todo o parsing dos arquivos markdown e a montagem das conexões do grafo ocorrem nessa variável temporária isolada.
3.  Apenas quando o novo índice está 100% construído e validado, o `VaultManager` atualiza o Map ativo substituindo a referência antiga pela nova referência de forma atômica (`this.indexes.set(vaultName, newIndex)`).

## Consequências
*   **Positivas:**
    *   Zero indisponibilidade (downtime) do servidor durante processos de sincronização.
    *   Garantia de consistência: clientes MCP sempre consultam um estado 100% íntegro (ou o índice antigo anterior à sincronização, ou o novo índice completo).
    *   Protege contra quebras se a sincronização falhar no meio do caminho (o índice antigo permanece ativo).
*   **Negativas:**
    *   Durante a sincronização, o uso de memória RAM pode dobrar brevemente por manter o índice antigo ativo e o novo índice temporário em construção simultaneamente (insignificante para vaults normais de markdown).
