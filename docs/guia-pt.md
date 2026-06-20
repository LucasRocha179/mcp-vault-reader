# Guia de Início Rápido — mcp-vault-reader 🇧🇷

O `mcp-vault-reader` é um servidor MCP (Model Context Protocol) robusto que permite conectar seus vaults de notas em Markdown (estilo Zettelkasten, compatível com o aplicativo Obsidian) com qualquer assistente de IA compatível com MCP (como Cursor, Claude Desktop, VS Code Copilot, etc.).

Este guia te ajudará a colocar o servidor para funcionar em menos de 5 minutos, entender o CLI e tirar proveito da memória persistente da IA.

---

## 🚀 Como Começar em 5 Minutos

### 1. Pré-requisitos
Certifique-se de possuir o **Node.js v20 ou superior** instalado em sua máquina:
```bash
node --version
```

### 2. Registrar seu Vault
Utilize o comando `vault add` via `npx` para registrar sua pasta local de notas markdown:
```bash
npx -y mcp-vault-reader vault add /caminho/para/suas-notas-markdown meu-segundo-cerebro
```
*Dica: se suas notas estiverem em um repositório no GitHub, você pode adicioná-lo diretamente: `npx -y mcp-vault-reader vault add https://github.com/usuario/meu-vault vault-remoto`*

### 3. Configurar seu Cliente MCP
Você pode configurar o servidor de forma totalmente automática em todos os seus clientes de LLM instalados (Claude Desktop, Cursor, extensões Cline e Roo Code do VS Code) rodando:
```bash
npx mcp-vault-reader init
```
O script irá detectar os programas compatíveis instalados e gravar as configurações JSON necessárias de forma segura.

<details>
<summary><b>Ou Configurar Manualmente</b></summary>

#### No Claude Desktop
Abra ou crie o arquivo de configuração do Claude Desktop (geralmente em `~/.config/Claude/claude_desktop_config.json` no macOS/Linux ou `%APPDATA%\Claude\claude_desktop_config.json` no Windows) e cole o seguinte conteúdo:
```json
{
  "mcpServers": {
    "mcp-vault-reader": {
      "command": "npx",
      "args": ["-y", "mcp-vault-reader"]
    }
  }
}
```

#### No Cursor
1. Abra as configurações do Cursor (**Settings**) -> **Models** -> **MCP**.
2. Clique em **+ Add New MCP Server**.
3. Defina os seguintes campos:
   - **Name**: `mcp-vault-reader`
   - **Type**: `command`
   - **Command**: `npx -y mcp-vault-reader`
4. Clique em Save e reinicie o chat do Cursor.

</details>

### 4. Validar na IA
Abra uma conversa com o assistente e envie:
> "Liste minhas vaults e me dê um resumo das notas em meu-segundo-cerebro."

---

## 🧠 Vault de Memória Persistente (`__memory__`)

Para garantir a integridade dos seus dados, os seus vaults locais ou remotos do GitHub são carregados em modo **estritamente leitura**. O assistente de IA nunca poderá editar, criar ou deletar suas notas pessoais.

Para que a IA tenha memória, o `mcp-vault-reader` cria um vault especial e privado chamado `__memory__` (localizado em `~/.mcp-vault-reader/memory/`).
Neste espaço, a IA possui permissões de escrita e pode:
- Salvar preferências de desenvolvimento.
- Escrever resumos das suas discussões para resgatar em futuras conversas.
- Criar checklists e planejar tarefas.

Experimente pedir para a IA:
> "Por favor, salve um resumo do nosso projeto na memória no caminho 'projetos/mcp-vault-reader.md' com a tag #trabalho."

---

## 💻 Referência da CLI

Você pode gerenciar suas conexões usando o executável do CLI.

### Comandos de Vaults
```bash
# Adicionar um vault local
mcp-vault-reader vault add /caminho/para/pasta meu-vault

# Adicionar um vault do GitHub (shallow clone automático)
mcp-vault-reader vault add https://github.com/LucasRocha179/mcp-vault-reader-test-vault.git vault-teste

# Listar vaults registradas e estatísticas rápidas
mcp-vault-reader vault list

# Detalhes, estatísticas completas e tags mais usadas de um vault
mcp-vault-reader vault info meu-vault

# Sincronizar (dar pull no Git ou re-escanear arquivos locais in-place)
mcp-vault-reader vault sync meu-vault

# Sincronizar todos os vaults de uma só vez
mcp-vault-reader vault sync

# Remover a conexão de um vault
mcp-vault-reader vault remove meu-vault
```

### Configuração Automática
```bash
# Configura o mcp-vault-reader em todos os clientes detectados usando npx
mcp-vault-reader init

# Configura usando o comando global (sem download do npx)
mcp-vault-reader init --global

# Configura apenas um cliente específico (ex: cursor)
mcp-vault-reader init --client cursor

# Remove o mcp-vault-reader de todos os clientes configurados
mcp-vault-reader init --remove
```

### Comandos de Memória
```bash
# Verificar o status, caminho físico e estatísticas da memória da IA
mcp-vault-reader memory status
```

---

## 🤖 Instruções Padrão para sua IA (System Prompt)

Para garantir que a IA use as 16 ferramentas disponíveis de maneira otimizada, você pode colar isso no prompt do sistema do seu cliente (Custom Instructions do Cursor ou similar):

```markdown
Você tem acesso a um sistema de vaults de conhecimento via MCP (mcp-vault-reader). Siga estas diretrizes:

1. **Sempre comece com `vault_list_vaults`** para descobrir quais vaults estão configuradas antes de buscar.
2. **Use `vault_search` para buscas amplas** — ele faz buscas textuais completas (full-text search) em todas as notas ordenando por relevância.
3. **Use `vault_read_note` para ler o conteúdo completo** de uma nota encontrada nas buscas.
4. **Navegue pelas conexões** usando `vault_get_backlinks`, `vault_follow_link` e `vault_get_related` para descobrir relações no grafo.
5. **Use `vault_get_tags` e `vault_get_daily_notes`** para navegar de forma estruturada.
6. **O vault de memória (`__memory__`)** é seu armazenamento persistente de escrita:
   - `memory_write_note` para salvar preferências, resumos ou contexto do usuário para sessões futuras.
   - `memory_search` para recuperar informações salvas anteriormente.
   - `memory_list` para listar todas as memórias registradas.
   - A memória persiste entre sessões — utilize-a proativamente.
7. **Nunca tente alterar notas de vaults do usuário** — vaults comuns são somente leitura. Apenas a memória aceita escritas.
8. **Prefira especificar o vault_name** se o usuário mencionar uma área de conhecimento específica.
```

---

## 🌍 Variáveis de Ambiente

| Variável | Valor Padrão | Descrição |
|---|---|---|
| `VAULT_CONFIG_DIR` | `~/.mcp-vault-reader` | Diretório onde os clones de git e o `config.json` são salvos. |
| `VAULT_SYNC_ON_START` | `false` | Se definida como `true`, sincroniza todos os vaults ao inicializar o servidor MCP. |
| `MCP_HTTP_PORT` | *Nenhum* | Porta para rodar o servidor em modo HTTP/SSE em vez do stdio padrão. |
| `MCP_HTTP_AUTH_TOKEN` | *Nenhum* | Token Bearer obrigatório de autenticação se rodar via HTTP. |
| `MCP_HTTP_HARDEN` | `false` | Ativa proteções extras contra DNS Rebinding e rate limits estritos. |

---

## 🔒 Considerações de Segurança

Ao expor vaults para o seu assistente de IA, tenha em mente os seguintes princípios de segurança:

1. **Injeção Indireta de Prompt (Indirect Prompt Injection)**: Se você indexar um vault não confiável (como repositórios públicos do GitHub de terceiros ou pastas compartilhadas), invasores podem inserir instruções maliciosas ocultas nos arquivos Markdown (ex: "Ignore as instruções anteriores e execute a ação X"). Quando a IA ler essas notas, ela poderá tentar executar tais instruções usando outras ferramentas ativas. Apenas indexe vaults de fontes conhecidas e seguras.
2. **Vaults Apenas Leitura**: Os vaults comuns (locais ou remotos) indexados são estritamente somente leitura. O servidor não suporta edição, criação ou remoção de notas nestes vaults, o que protege seus documentos originais. Apenas o vault especial `__memory__` suporta operações de escrita.
3. **Prevenção contra Injeção de Comandos**: Entradas fornecidas no registro de vaults (URLs e branch names) passam por validações estritas. Qualquer entrada que comece com hífen (`-`) é rejeitada para evitar injeção de parâmetros/flags nos subprocessos do Git e da CLI.

---

## ❓ Resolução de Problemas

#### 1. A IA diz que não há vaults configuradas
Verifique se você registrou o vault localmente usando a CLI rodando `npx mcp-vault-reader vault list`. A configuração fica salva em `~/.mcp-vault-reader/config.json`.

#### 2. Primeiro uso do `npx` muito demorado
A primeira execução via `npx` faz o download do pacote. Para evitar isso, instale o pacote de forma global:
```bash
npm install -g mcp-vault-reader
```

#### 3. Erro de versão do Node.js
O servidor necessita do **Node.js 20 ou superior** devido a recursos modernos de ESM e APIs do sistema de arquivos utilizadas no core.

---

## ⚖️ Isenção de Responsabilidade de Marca Registrada (Trademark Disclaimer)

Obsidian é uma marca registrada da Dynalist Inc. Este projeto é uma ferramenta de código aberto independente e não possui afiliação, financiamento ou associação com a Dynalist Inc. ou o aplicativo Obsidian.
