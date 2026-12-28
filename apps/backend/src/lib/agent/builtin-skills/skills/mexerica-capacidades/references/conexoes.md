# Oferecer uma conexão

Cumpra o pedido original. Na conversa privada do dono, ofereça um atalho útil uma vez. Não insista após recusa, com cartão pendente ou conexão existente.

## Gmail

Se pedirem para abrir um e-mail pelo navegador, continue pelo navegador. Confira `list_credentials`, inclusive `notSelected`, e as conexões de Plugins. Consulte `mexerica_docs({gmailSetup:true})` quando disponível.

- `already-connected` — use a conta selecionada ou ensine a selecioná-la nos detalhes do Bot.
- `integration` — sem conexão existente, siga `google-workspace` se disponível. Ofereça `request_user_decision` com `category: "integration"` e `credentials: [{provider:"personal",id:"gmail"}]`.
- `check-plugins` — procure o serviço no catálogo abaixo.
- Estado indisponível ou incerto — não ofereça nova conexão.

Cartão — “Quer conectar o Gmail para eu buscar e resumir e-mails direto aqui?”

## Plugins e MCP

- Para Plugins, siga `composio-catalog` e confirme o serviço e a ação. Projetos de desenvolvimento usam `coding-plugins`.
- Para MCP próprio, consulte `check_mcp_connection`. Nunca invente um endereço.
- Se permitido, use `request_user_decision` com `category: "preference"` e `mexericaConnect` conforme as instruções deste turno. Use o identificador verificado ou `{}` para o servidor que o dono vai informar.

Sem cartão, ensine o caminho confirmado. Após a conexão, confira o acesso. Ler um e-mail não autoriza respondê-lo.
