# Operações de consulta do catálogo

O servidor não libera conectores por padrão. Para Brave Search, a opção `MEXERICA_COMPOSIO_BRAVE_QUERY` vem desligada e não substitui a configuração de chave hospedada nem a concessão do bot por conexão. Quando os três controles estão presentes, só permite busca web GET, com versão fixa, consulta limitada e paginação pequena. Ações genéricas, escrita, respostas geradas e opções extras não são aceitas.

A resposta do Brave é reconstruída com título, URL e descrição opcional de até dez resultados web. Outros campos do fornecedor são descartados; um envelope desconhecido não retorna dados.

Context7 e Firecrawl usam os perfis MCP oficiais, não o executor genérico do Composio. A lista de operações descreve consultas de documentação do Context7, busca no índice público do Firecrawl e extração de uma página HTTPS para Markdown (sem navegação, cabeçalhos, credenciais, callbacks ou execução em lote). A lista, sozinha, não habilita esses MCPs: a próxima fatia liga a classificação ao proxy e às concessões.

Para Firecrawl, o Mexerica recusa URLs locais, privadas ou reservadas reconhecíveis antes do despacho. O destino final depende do executor do fornecedor: a [documentação do Firecrawl Cloud](https://docs.firecrawl.dev/security#network-protections) afirma que só conecta a destinos públicos, barra metadados e verifica também cada salto de redirecionamento. O perfil não é válido para instâncias próprias, endpoints alternativos nem MCPs com a mesma ferramenta alegada. Os testes locais não chamam o fornecedor nem provam o comportamento da rede dele.

O campo `composioBraveQuery` do endpoint de capacidades é aditivo. Cliente novo não pode oferecer a consulta em servidor antigo quando o campo estiver ausente; clientes antigos não ganham ação nova por ler a lista. Não realize rollback de um ambiente com conexões restritas ativas para uma versão que ignore esses guardas: desligue o fluxo e revogue as conexões primeiro.
