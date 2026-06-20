# ADR 0003: Delegação de Autenticação para GitHub CLI (gh)

## Status
Aprovado

## Contexto
O servidor MCP precisa dar suporte tanto a vaults públicas do GitHub quanto a vaults em repositórios privados. Gerenciar chaves SSH personalizadas ou Tokens de Acesso Pessoal (PAT) dentro da nossa própria aplicação adiciona enorme complexidade de segurança, armazenamento persistente e interface de usuário para inserção de credenciais.

## Decisão
Decidimos delegar a autenticação de repositórios privados do GitHub para o utilitário de linha de comando oficial **GitHub CLI (`gh`)**:

1.  Ao adicionar uma vault com URL do GitHub, a ferramenta tenta executar `gh repo clone <url> <destPath>` primeiro.
2.  Como o `gh` herda o estado de autenticação ativo na máquina do usuário (definido por `gh auth login`), ele consegue clonar repositórios privados sem exigir qualquer configuração de token ou chave por parte do `mcp-vault-reader`.
3.  Caso o comando `gh` não esteja instalado ou falhe, a ferramenta faz um fallback transparente para o comando git padrão (`git clone --depth 1`), permitindo clonar repositórios públicos sem problemas.

## Consequências
*   **Positivas:**
    *   Complexidade de autenticação zero no nosso código: não armazenamos senhas, tokens ou chaves criptográficas.
    *   Máxima segurança: o usuário gerencia suas credenciais utilizando a ferramenta oficial e segura do GitHub.
    *   Integração transparente com repositórios privados.
*   **Negativas:**
    *   Exige que o usuário tenha o `gh` CLI instalado e autenticado localmente para clonar vaults privadas. Caso contrário, a clonagem de vaults privadas falhará.
