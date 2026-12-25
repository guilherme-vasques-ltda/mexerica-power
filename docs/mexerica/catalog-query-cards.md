# Conectores de leitura no catálogo do Desktop

As fichas mostram o que cada conector pode consultar. Sentry usa login hospedado e pede a confirmação de um projeto; PostHog usa chave no formulário hospedado e também pede confirmação de projeto. Brave Search usa a chave no formulário hospedado e permite apenas busca web. A chave não é digitada nem armazenada no Desktop.

Context7 e Firecrawl mostram como um administrador pode configurar o servidor MCP oficial. O guia não ativa nem registra uma conexão. A seleção do servidor e a concessão de leitura para cada bot são feitas separadamente. Em todos os cinco casos, o catálogo não concede acesso ao bot.

O Mintlify tem cartão próprio na grade (`mexerica/mintlify-search/`), visível para todos quando o servidor anuncia `mintlify_search`. Ele abre uma página com o endereço oficial e os passos, e mostra "Conectado" quando a equipe já cadastrou esse endereço. O serviço Mintlify dos Mexerica Plugins é outro e continua como estava.

As capacidades novas são campos opcionais na resposta do catálogo. Sem o anúncio do servidor, o Desktop não inicia a conexão especializada nem tenta o caminho genérico. O estado opcional `project` da lista v1 informa se ainda falta confirmar o projeto; clientes antigos continuam lendo a lista e não conseguem gravar ou substituir o vínculo por meio dela.

Mac, Windows e Linux compartilham o renderer e o IPC. Os controles de autorização e execução ficam no servidor para todos os clientes, inclusive iOS, Android e CLI; estes não ganham ficha neste recorte.
