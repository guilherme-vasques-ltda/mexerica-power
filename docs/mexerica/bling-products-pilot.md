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

## Integração futura com a MEP-107

A porta `authorizeAndDispatch` representa o despacho central do servidor e
recebe o vínculo (equipe, bot e conexão estável), a operação e o efeito fixo.
O chamador deve obter o vínculo de um contexto autenticado do servidor, nunca
dos argumentos da ferramenta. A porta só pode iniciar o transporte após
consultar a política vigente e os controles extras do vínculo. Na dúvida,
deve negar; não pode tentar outra conta. Permissões e escopos do provedor
continuam valendo. O piloto não define banco, rotas, configuração, OAuth,
auditoria de produção ou política paralela.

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

Os testes validam as requisições, o ponto de autorização simulado e as recusas
sem transporte. Eles não provam a UX de confirmação nem a aplicação
da política ou dos escopos em produção. Não há teste com conta real.
