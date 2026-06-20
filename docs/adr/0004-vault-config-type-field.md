# ADR 0004: Campo `type` Explícito no VaultConfig

## Status
Aprovado

## Contexto
O design original inferia a origem de uma vault (GitHub ou local) exclusivamente pela análise heurística do campo `source` (verifica se parece uma URL ou um caminho local). Isso é frágil: caminhos locais podem conter substrings como `github` no nome de uma pasta, e URLs podem assumir formatos inesperados (ex: GitLab, Gitea, etc. no futuro).

Além disso, a lógica de `removeVault()` (deletar o clone local vs. não tocar no diretório original) e de `syncVault()` (git pull vs. apenas reindexar) precisava inferir o tipo da vault a cada chamada, duplicando a heurística em múltiplos pontos do código.

## Decisão
Adicionamos um campo `type: "github" | "local"` à interface `VaultConfig`. O tipo é determinado uma única vez no momento do `vault add` e persistido no `config.json`. Toda a lógica condicional subsequente (sync, remove, re-add) consulta apenas esse campo.

## Consequências
*   **Positivas:**
    *   Discriminação de tipo sem ambiguidade: zero chance de erro por heurística de URL.
    *   Simplificação de todos os `if/else` no `VaultManager` — basta ler `config.type`.
    *   Extensibilidade: adicionar novos tipos de fonte no futuro (ex: `"gitlab"`, `"gitea"`) é trivial.
*   **Negativas:**
    *   Migração de configs antigos: se o `config.json` não tiver o campo `type`, o `initialize()` precisará migrá-lo (uma heurística pontual, apenas uma vez, na migração).
