# Diretrizes para Agentes de IA (AGENTS.md)

Este documento contém regras de desenvolvimento, arquitetura e convenções de código que **todos os agentes de IA** devem seguir rigorosamente ao trabalhar no projeto `mcp-vault-reader`.

---

## 🎯 Propósito do Projeto
`mcp-vault-reader` é um servidor MCP (Model Context Protocol) escrito em TypeScript/ESM projetado para ler e indexar vaults de notas em markdown (estilo Obsidian/Zettelkasten), tanto locais (em tempo real, in-place) quanto remotas (via shallow clone do GitHub). Ele expõe tools ricas para busca full-text, navegação no grafo de backlinks e análise de conexões conceituais.

---

## 🏗️ Estrutura de Pastas e Prioridades

Ao pesquisar ou alterar o código, siga estas prioridades:

*   **📂 `src/` (Prioridade Máxima - Código Fonte)**
    *   `src/types.ts`: Definição de todos os tipos, interfaces e esquemas das tools do MCP. Sempre comece por aqui ao planejar novas capacidades.
    *   `src/vault-manager.ts`: Core orquestrador do estado. Gerencia o ciclo de vida do índice em memória e persistência de configurações.
    *   `src/indexer.ts` & `src/search-engine.ts` & `src/graph.ts`: Motores de processamento de markdown, busca (MiniSearch) e links.
    *   `src/error-handler.ts` & `src/logging.ts`: Módulos transversais de tratamento de erro e logs via protocolo MCP.
*   **📂 `docs/` (Prioridade Alta - Especificações)**
    *   `docs/mcp-vault-reader-PLAN.md`: Plano de arquitetura atualizado.
    *   `docs/mcp-vault-reader-TASKS.md`: Cronograma de tarefas. Marque tarefas concluídas com `[x]`.
    *   `docs/adr/`: Architectural Decision Records (ADRs). Consulte antes de alterar padrões estruturais.
*   **📂 `__tests__/` (Prioridade Alta - Validação)**
    *   Contém testes unitários e de integração. Qualquer nova funcionalidade deve vir acompanhada de testes correspondentes.
*   **📂 `node_modules/` & `dist/` (Ignorar)**
    *   Nunca leia ou tente modificar arquivos nestes diretórios.

---

## 🛡️ Regras de Desenvolvimento e Estilo de Código (Cursor / LLM Rules)

### 1. Código Limpo e Tipagem Semântica
*   **TypeScript Estrito:** A tipagem implícita `any` é desencorajada. Se um tipo `any` ou `unknown` for estritamente necessário (ex: em retornos de APIs externas/parsing), ele deve ser sanitizado e validado imediatamente com um type guard.
*   **Nomes Descritivos:** Evite variáveis auxiliares com nomes genéricos como `data`, `res`, `tmp`, `aux`, `val`. Prefira `vaultConfig`, `searchPayload`, `markdownContent`, `backlinkPaths`.
*   **Funções Pequenas e Focadas:** Mantenha funções abaixo de 50 linhas sempre que possível. Aplique o Single Responsibility Principle (SRP).

### 2. Padrões de Concorrência e Segurança
*   **Swap Atômico de Índices:** Ao sincronizar ou reindexar uma vault, crie a nova estrutura do índice em memória (`VaultIndex`) em uma variável temporária e atribua ao Map de estados ativo no final da operação. Nunca altere o índice ativo incrementalmente enquanto ele está servindo queries.
*   **Prevenção de Travamentos de I/O:** Comandos de Git (`simple-git` ou `gh`) executados em background devem obrigatoriamente rodar com a variável de ambiente `GIT_TERMINAL_PROMPT = "0"` para evitar travamento infinito no terminal caso necessitem de credenciais.

### 3. Tratamento de Erros e Logs Opinionado
*   **Erros Tipados:** Nunca utilize `throw new Error("mensagem genérica")`. Utilize sempre as factory functions definidas no [error-handler.ts](file:///home/lucas/Developer/mcp-vault-reader/src/error-handler.ts).
*   **Logs MCP:** Não utilize `console.log` para depuração no servidor de produção, pois isso corrompe a comunicação via STDIO do protocolo MCP. Use a função `logMessage()` exportada do [logging.ts](file:///home/lucas/Developer/mcp-vault-reader/src/logging.ts) que envia logs estruturados de forma segura para o cliente.

### 4. Validação de Alterações
*   Antes de finalizar qualquer tarefa, rode `npm run build` e garanta que não existem erros de compilação.
*   Rode `npx eslint src` para garantir a conformidade de estilo de código.
