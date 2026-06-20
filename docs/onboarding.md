# Guia de Onboarding e Testes

Este documento descreve como configurar, testar e utilizar o `mcp-vault-reader` em seu ambiente local. Ele cobre os testes de integração, a depuração via MCP Inspector, as diretrizes da CLI, configurações de transporte HTTP/SSE de segurança e a integração final com clientes MCP populares como o Claude Desktop e o Cursor.

Para a referência rápida de uso rápido, consulte o [README.md (raiz do projeto)](../README.md) ou o [Guia em Português](guia-pt.md).

---

## 1. Preparação do Ambiente de Desenvolvimento

Antes de testar ou rodar localmente, certifique-se de que o projeto esteja compilado e com as dependências instaladas.

1. **Instalar dependências**:
   ```bash
   npm install
   ```

2. **Compilar o projeto**:
   ```bash
   npm run build
   ```
   *(Este comando compila o código TypeScript para a pasta `dist/` e aplica permissão de execução ao arquivo de entrada da CLI `dist/cli.js`).*

3. **Registrar o comando globalmente (Para uso em desenvolvimento local)**:
   ```bash
   npm link
   ```
   *(Isso torna o comando `mcp-vault-reader` disponível em qualquer terminal do seu sistema mapeando para a sua pasta de desenvolvimento local).*

---

## 2. Testando a CLI (Gerenciamento de Vaults e Memória)

A CLI permite gerenciar os vaults de notas registrados e conferir as estatísticas de memória. Use os comandos abaixo para validar o funcionamento local:

### A. Adicionar uma Vault Local (in-place)
Adicione uma pasta de notas markdown local. Os arquivos originais não serão alterados nem copiados:
```bash
mcp-vault-reader vault add /caminho/para/suas/notas minha-vault-local
```

### B. Adicionar uma Vault do GitHub
Adicione repositórios do GitHub (públicos ou privados se possuir chaves SSH ou o GitHub CLI configurado no shell):
```bash
mcp-vault-reader vault add https://github.com/usuario/repositorio minha-vault-remota
```
*Opção `-b` para especificar uma branch customizada:*
```bash
mcp-vault-reader vault add https://github.com/usuario/repositorio minha-vault-remota --branch main
```

### C. Listar os Vaults Cadastrados
Exibe uma tabela com o status, total de notas, tags e a data do último sync das vaults cadastradas:
```bash
mcp-vault-reader vault list
```

### D. Exibir Informações Detalhadas de um Vault
Mostra estatísticas conceituais, caminhos físicos de armazenamento, as 10 tags mais frequentes e as notas com mais backlinks/links de entrada:
```bash
mcp-vault-reader vault info minha-vault-local
```

### E. Sincronizar/Reindexar Vaults
Força a reindexação em tempo real. Se for uma vault do GitHub, executa um `git pull --ff-only` em background; se for local, reindexa in-place:
```bash
# Sincronizar um vault específico
mcp-vault-reader vault sync minha-vault-local

# Sincronizar todos de uma vez
mcp-vault-reader vault sync
```

### F. Remover um Vault
Remove o vault do cadastro da aplicação:
```bash
mcp-vault-reader vault remove minha-vault-local
```
> [!WARNING]
> Para vaults do GitHub, a pasta clonada sob `~/.mcp-vault-reader/vaults/` será permanentemente excluída. Para vaults locais, os arquivos físicos originais no seu computador **nunca** serão apagados.

### G. Verificar a Memória Persistente
Exibe o status atual, estatísticas e caminho da pasta física do vault de memória interna:
```bash
mcp-vault-reader memory status
```

---

## 3. Testando o Servidor MCP com o MCP Inspector

O **MCP Inspector** é uma ferramenta de teste interativo criada pelos desenvolvedores do protocolo Model Context Protocol para validação de conexões stdio.

1. **Iniciar o Inspector**:
   Na raiz do projeto, execute o script configurado:
   ```bash
   npm run inspector
   ```
   *(Este comando executa internamente: `npx @modelcontextprotocol/inspector node dist/cli.js`)*

2. **Abrir a interface no navegador**:
   O terminal exibirá um link para abrir uma interface web (normalmente `http://localhost:5173`).

3. **Como testar as 16 ferramentas interativamente**:
   * Na interface, clique na aba **Tools**.
   * Você verá a lista com as **16 ferramentas** disponíveis:
     - **11 ferramentas de Vault** (`vault_list_vaults`, `vault_search`, `vault_read_note`, `vault_list_notes`, `vault_get_backlinks`, `vault_get_graph`, `vault_get_related`, `vault_follow_link`, `vault_get_tags`, `vault_get_daily_notes`, `vault_sync`).
     - **5 ferramentas de Memória** (`memory_status`, `memory_write_note`, `memory_search`, `memory_list`, `memory_delete_note`).
   * Selecione `vault_list_vaults` e clique em **Run Tool** para ver os vaults configurados.
   * Selecione `vault_search`, digite termos que existam nas suas notas na caixa de argumentos `query` e execute para testar a busca e a pontuação de relevância.
   * Selecione `memory_status` para inspecionar os detalhes do banco de memória persistente da IA.

4. **Como testar os recursos estáticos**:
   * Na aba **Resources**, você pode testar os dois recursos cadastrados:
     - `config://server-config`: Retorna a configuração em tempo real no formato JSON.
     - `help://usage-guide`: Exibe o guia de ajuda rápido no formato Markdown.

---

## 4. Testando o Transporte HTTP

O servidor do `mcp-vault-reader` suporta comunicação via STDIO (padrão) e via conexões HTTP SSE para execução em serviços de background compartilhados ou remotos.

1. **Iniciar o Servidor via HTTP**:
   Defina a variável `MCP_HTTP_PORT` para ativar o modo HTTP:
   ```bash
   MCP_HTTP_PORT=3000 node dist/cli.js serve
   ```

2. **Validar Endpoint de Saúde**:
   Em outro terminal, faça uma chamada HTTP rápida:
   ```bash
   curl http://127.0.0.1:3000/health
   ```
   *(Deve retornar `{"status":"ok"}`)*

3. **Validar Segurança / Modo Endurecido (Harden)**:
   Inicie o servidor com proteções de segurança completas ativadas (Rate Limit, Bearer Auth, validação de Host e CORS):
   ```bash
   MCP_HTTP_PORT=3000 MCP_HTTP_HARDEN=true MCP_HTTP_AUTH_TOKEN=meu-segredo node dist/cli.js serve
   ```
   * **Teste sem autenticação (deve falhar com 401)**:
     ```bash
     curl -I http://127.0.0.1:3000/health
     ```
   * **Teste com autenticação Bearer (deve funcionar)**:
     ```bash
     curl -H "Authorization: Bearer meu-segredo" http://127.0.0.1:3000/health
     ```

---

## 5. Como usar no seu Computador (Integração com Clientes MCP)

Uma vez testado e validado, você pode configurá-lo para uso em produção no seu assistente de IA preferido.

### A. Configuração Automática (Recomendada)
O `mcp-vault-reader` possui um comando embutido para configurar os arquivos JSON dos clientes automaticamente.

**Para uso geral (via `npx`):**
```bash
npx mcp-vault-reader init
```

**Para uso de desenvolvimento (apontando para o build local compilado em `dist/cli.js`):**
```bash
node dist/cli.js init --local
```

**Para remover a configuração:**
```bash
npx mcp-vault-reader init --remove
```
*O utilitário detecta automaticamente instalações do Claude Desktop, Cursor (Global), VS Code Cline e Roo Code, injetando as configurações corretas após sua confirmação.*

### B. Configuração Manual

<details>
<summary><b>Claude Desktop</b></summary>

Adicione a configuração do servidor à sua configuração do Claude Desktop:
* **Caminho do arquivo**:
  - Linux/macOS: `~/.config/Claude/claude_desktop_config.json`
  - Windows: `%APPDATA%\Claude\claude_desktop_config.json`

* **JSON a adicionar**:
  ```json
  {
    "mcpServers": {
      "mcp-vault-reader": {
        "command": "npx",
        "args": [
          "-y",
          "mcp-vault-reader"
        ]
      }
    }
  }
  ```
</details>

<details>
<summary><b>Cursor</b></summary>

* **Caminho do arquivo global**: `~/.cursor/mcp.json`
* **Caminho do arquivo local (por projeto)**: `.cursor/mcp.json`
* **JSON a adicionar**:
  ```json
  {
    "mcpServers": {
      "mcp-vault-reader": {
        "command": "npx",
        "args": [
          "-y",
          "mcp-vault-reader"
        ]
      }
    }
  }
  ```
  *(Ou adicione nas configurações do Cursor em: **Settings** -> **Features** -> **MCP** -> **+ Add New MCP Server**)*
</details>

<details>
<summary><b>VS Code (Cline / Roo Code)</b></summary>

* **Caminho do arquivo (Cline)**: `~/.config/Code/User/globalStorage/saoudrizwan.claude-dev/settings/mcpSettings.json` (substitua por `AppData` no Windows ou `Library` no macOS)
* **Caminho do arquivo (Roo Code)**: `~/.config/Code/User/globalStorage/roodev.roo-cline/settings/mcpSettings.json`
* **JSON a adicionar**:
  ```json
  {
    "mcpServers": {
      "mcp-vault-reader": {
        "command": "npx",
        "args": [
          "-y",
          "mcp-vault-reader"
        ]
      }
    }
  }
  ```
</details>

---

## 6. Onde ficam guardados os dados?

Todas as configurações e dados de vaults clonados ficam em um diretório oculto no diretório home do usuário do sistema operacional:
* **Diretório Geral**: `~/.mcp-vault-reader/`
* **Configurações e Metadados**: `~/.mcp-vault-reader/config.json`
* **Diretório de Vaults Clonadas (GitHub)**: `~/.mcp-vault-reader/vaults/`
* **Diretório do Vault de Memória Persistente (`__memory__`)**: `~/.mcp-vault-reader/memory/`

Se você precisar redefinir o estado da aplicação do zero para testes, basta remover essa pasta:
```bash
rm -rf ~/.mcp-vault-reader/
```
