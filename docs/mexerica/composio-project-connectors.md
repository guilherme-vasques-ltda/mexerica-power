# Conectores Composio restritos a projeto

O servidor mantém a execução de Sentry e PostHog fechada por padrão. Em uma instalação configurada, uma pessoa pode vincular uma conexão própria a um único projeto. Para trocar o projeto, crie uma conexão nova; uma concessão do bot na primeira não vale na segunda.

- **Sentry:** a primeira operação permitida é consultar os dados do projeto. O vínculo contém a organização e o identificador numérico do projeto.
- **PostHog:** a primeira operação permitida é listar insights paginados. O vínculo contém a região (`us` ou `eu`) e o identificador numérico do projeto. A região é conferida na conta Composio, com mascaramento exigido antes de ler a conta.

O servidor verifica que o titular ainda controla a conexão e que a leitura restrita funciona antes de salvar o vínculo. No despacho, reconfirma a conta, o vínculo e a permissão por bot/conexão. Aceita apenas o nome exato da operação, usa a versão fixada e constrói os argumentos a partir do vínculo. Não passa parâmetros extras e não executa escrita, nem sob uma concessão de todas as ações.

## Compatibilidade

`MEXERICA_COMPOSIO_PROJECT_CONNECTORS` vem desativado. Um cliente novo consulta `composioProjectConnectors` antes de oferecer o fluxo; não usa uma rota genérica como alternativa. O novo cliente inicia Sentry em `POST /start-project`, inicia PostHog no fluxo de chave hospedada e confirma o projeto em `POST /:id/project` na rota de conexões da equipe. Conexões sem vínculo nunca são promovidas automaticamente.

Não ative a capacidade em um conjunto de servidores com réplicas antigas. Revogue conexões restritas antes de restaurar uma versão de servidor que não conhece seu vínculo. Clientes antigos podem continuar administrando conexões existentes, mas não podem remover ou trocar um vínculo de projeto por uma atualização de nome.
