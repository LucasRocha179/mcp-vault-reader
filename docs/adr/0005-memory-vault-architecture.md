# ADR 0005: Memory Vault — Vault Especial para Memória Persistente de LLMs

## Status
Aprovado

## Contexto
O `mcp-vault-reader` é um servidor MCP exclusivamente de leitura: conecta vaults externas (GitHub/locais) e expõe ferramentas de busca, navegação e análise. LLMs que consomem essas ferramentas não possuem nenhum mecanismo nativo para **persistir conhecimentos entre sessões** — cada nova conversa começa do zero, sem memória de preferências do usuário, decisões de projeto anteriores, ou contexto acumulado.

Avaliamos três abordagens:
1. **Módulo separado** (storage próprio JSON/SQLite) — duplica funcionalidade de busca e perde backlinks/grafo.
2. **Escrita em qualquer vault local** — arriscado, a LLM poderia alterar notas do usuário por engano.
3. **Memory Vault como vault especial** — reutiliza toda a infraestrutura existente com isolamento de escrita.

## Decisão
Adotamos a **Abordagem 3**: uma vault local e privada chamada "Memory Vault", gerida automaticamente pelo MCP server, com as seguintes características:

1. **Reutilização total**: a Memory Vault é internamente um `VaultIndex` como qualquer outro, reutilizando 100% do indexer (`buildIndex`), search engine (MiniSearch), graph (backlinks, related notes) e resolução de wikilinks existentes.
2. **Isolamento de escrita**: 5 novas MCP tools com prefixo `memory_` operam **exclusivamente** na Memory Vault. As tools existentes (`vault_*`) permanecem somente leitura. O nome `__memory__` é reservado e rejeitado em `vault add`/`vault remove`.
3. **Campo separado no config**: a Memory Vault não reside no array `vaults[]` do `AppConfig` — ela tem seu próprio campo `memoryVault: { enabled, path }`, impedindo que comandos CLI de vault (add/remove) a afetem.
4. **Habilitada por padrão**: na primeira inicialização, cria o diretório `~/.mcp-vault-reader/memory/` e registra `memoryVault.enabled = true`. O usuário pode desabilitar via CLI (`memory disable`) ou env var (`VAULT_MEMORY_ENABLED=false`).
5. **Reindexação incremental**: ao contrário do rebuild completo usado no sync, as operações de escrita atualizam o índice in-place (remove nota antiga + adiciona nota nova) sem reconstruir o índice inteiro.
6. **Formato nativo**: notas em markdown com frontmatter YAML, wikilinks e tags — compatíveis com Obsidian. O diretório pode ser aberto diretamente no Obsidian pelo usuário.

## Consequências
*   **Positivas:**
    *   Zero duplicação de lógica: busca, backlinks, grafo, tags e resolução de wikilinks funcionam automaticamente para a Memory Vault.
    *   Interoperabilidade: as tools existentes (`vault_search`, `vault_read_note`, etc.) funcionam com `vault_name: "__memory__"` e buscas cross-vault incluem a Memory Vault.
    *   Segurança: impossível escrever em vaults read-only via as tools de memória. Validação de path traversal impede escrita fora do diretório da Memory Vault.
    *   O usuário pode inspecionar, editar ou exportar as notas de memória usando qualquer editor markdown ou o Obsidian.
*   **Negativas:**
    *   A reindexação incremental (add/remove nota no MiniSearch e nos Maps de backlinks/tags) é mais complexa que o rebuild atômico existente, exigindo cuidado com a consistência dos Maps.
    *   O nome `__memory__` é um nome reservado que limita o namespace de vaults do usuário (risco insignificante).
    *   A Memory Vault consome recursos de indexação e memória adicionais, mesmo que o usuário não a utilize ativamente (mitigado pela opção de desabilitar).
