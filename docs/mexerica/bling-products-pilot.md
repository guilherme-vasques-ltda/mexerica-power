# Bling: piloto isolado de produtos (MEP-112)

O piloto não registra um conector ou ferramentas MCP, não cria rotas e não abre
conexões. O adaptador deriva quatro requisições da
[referência do Bling API v3](https://developer.bling.com.br/referencia);
os testes usam apenas uma porta de transporte simulada.

| Ação                             | Permissão | Requisição                     | Resultado esperado |
| -------------------------------- | --------- | ------------------------------ | ------------------ |
| Consultar um produto             | Ler       | `GET /produtos/{idProduto}`    | 200, ID e nome     |
| Criar um produto simples inativo | Criar     | `POST /produtos`               | 201, ID            |
| Alterar apenas o nome            | Editar    | `PATCH /produtos/{idProduto}`  | 200, ID            |
| Remover um produto pelo ID       | Apagar    | `DELETE /produtos/{idProduto}` | 204                |

O Bling também documenta exclusão em lote em `DELETE /produtos`. O piloto não
oferece essa operação, chamada genérica, exclusão de conta ou de organização,
nem operações ambíguas. O adaptador rejeita entradas fora da lista antes de
pedir autorização ou considerar qualquer transporte. A remoção unitária não
significa desativar um produto, cancelar pedido ou estornar pagamento.

## Controle por bot e conexão (MEP-107)

Cada operação chama `authorizeConnectionDispatch` com sua categoria fixa e o
vínculo (equipe, bot e referência estável da conexão Bling). A função consulta
a política vigente antes de iniciar o transporte. Sem liberação, nenhuma das
quatro operações executa. O transporte recebe o mesmo vínculo, sem fallback.
Os testes usam a função real com armazenamento e transporte simulados.

Antes de expor o piloto, o chamador precisa autenticar a solicitação, resolver
uma conexão ativa do Bling autorizada para esse bot e fazer o transporte usar
exclusivamente essa conta e seus escopos. O vínculo nunca vem dos argumentos
da ferramenta. O piloto não cadastra conexão, rota, configuração ou OAuth,
nem cria nova política. Nenhum cliente ou contrato app-servidor muda.

Antes de publicar uma ferramenta, o controle central deve manter gravação
(Criar e Editar conforme disponíveis), exclusão e ações perigosas desligadas
por padrão por bot e conexão. Ligar cada opção exige explicar seu impacto e
obter confirmação explícita antes de salvar; cancelar não concede acesso.
Revogar deve impedir o próximo despacho, inclusive quando a ação já estava
na fila. Não é possível cancelar por esse meio uma requisição já enviada.

Se outro lote oferecer ação classificada de impacto extremo, além da
permissão específica do efeito, deve exigir a opção Ações perigosas e
confirmação humana da operação e do alvo antes do despacho. Registrar
a decisão sem credenciais, argumentos completos ou respostas do provedor.
Isso não libera operações que o servidor não conseguiu classificar ou
delimitar. O piloto não oferece ações dessa classe.

## Verificação sem conta

```sh
cd apps/backend
bun test src/mexerica/bling-products-pilot.test.ts
```

Os testes validam as requisições, a negação por padrão, a separação das quatro
categorias e a revogação antes do próximo envio. Eles não provam a UX de
confirmação, a resolução de uma conexão ativa ou os escopos em produção.
Não há teste com conta real.
