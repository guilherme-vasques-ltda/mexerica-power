# Entregável: identidade, versão e o que aponta para ele

Contrato usado pelo atalho no Drive (MEP-2645), pelas correções (MEP-2646) e por qualquer recurso novo que aponte para um entregável. O servidor é a fonte única.

## Identidade

| O quê      | Campos                                 | Regra                                                                                                          |
| ---------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Entregável | `teamId`, `projectId`, `deliverableId` | Sempre os três. Não mudam com título, pasta, tipo ou restauração da lixeira.                                   |
| Versão     | os três e `revision`                   | Inteiro a partir de 1. Cada salvamento cria uma versão imutável em `mexerica_deliverable_versions`.            |
| Aprovação  | os quatro e `approval.id`              | O recibo é de uma versão. Aprovar de novo cria outro recibo. Restaurar um texto cria uma versão sem aprovação. |

O histórico guarda até 50 versões ou 5 MB por entregável. Uma referência a uma versão pode, portanto, deixar de abrir. Quem a guarda mostra "versão indisponível" e mantém o próprio registro.

`updatedAt` muda em qualquer salvamento. `textChangedAt` muda só quando o título, o texto ou o link muda. Servidor antigo não envia `textChangedAt`; o aplicativo usa `updatedAt`.

## Quem aponta não copia

Um registro que aponta para o original guarda só os identificadores. Título, pasta, tipo, trecho e nome do projeto são lidos na hora, depois da autorização.

## Autorização em cada leitura

1. A pessoa ainda é da equipe (rota de equipe).
2. O projeto existe e `canSeeProject(project, userId)` permite. Se não, a resposta é a mesma de projeto inexistente.
3. O entregável existe e está fora da lixeira.
4. Para mudar, `canChangeDeliverable`. Para aprovar uma versão ou confirmar uma correção, a mesma regra.

Se 2 ou 3 falha em uma lista, o item vira `{ id, available: false }`, sem identificadores do destino e sem dizer o motivo. Acesso perdido, projeto apagado e entregável na lixeira são iguais para quem lê. O acesso voltou, o item volta.

As funções são `seen`, `writable` e `readDeliverable` em `apps/backend/src/mexerica/projects/deliverables/service.ts`, e `readDeliverableVersion` em `history-service.ts`. Não refaça a regra em outro lugar.

## Atalho no Drive

Coleção `mexerica_deliverable_shortcuts`: `_id`, `teamId`, `userId`, `projectId`, `deliverableId`, `createdAt`. Índice único em `teamId, userId, projectId, deliverableId`, então duas abas criam um só. É particular: nenhuma rota mostra o atalho de outra pessoa. Remover apaga só o atalho.

O atalho não é um documento do Drive. Aplicativos antigos não o recebem.

## Cópia no Drive

A cópia é um documento próprio, com acesso próprio, e não acompanha o original. A origem fica em `approvedSource` no documento: `projectId`, `deliverableId`, `revision` e `receipt` (o `approval.id`). Ao ler, `sourceOf` em `apps/backend/src/mexerica/drive/approved-source.ts` autoriza a origem de novo e omite tudo se a pessoa perdeu o acesso.

Hoje nada impede duas cópias da mesma versão. Um recurso que precise de uma só deve gravar uma chave no próprio documento do Drive, com índice único parcial em `teamId, ownerId, chave`. A chave é um hash dos identificadores e da versão, nunca do título. Ela é conferida na mesma transação que cria o documento.

## Correção

Coleção `mexerica_deliverable_corrections`. Uma correção pertence a um entregável e guarda:

- o texto do problema, o comentário de origem quando houver, e a versão em que foi aberta;
- `status`: `open` ou `confirmed`;
- `candidate`: a versão que pode ter corrigido, sugerida por pessoa ou Agente. Não fecha nada;
- `confirmation`: a versão conferida, quem conferiu e quando;
- `history`: abertura, sugestão, confirmação e reabertura, em ordem, sem apagar;
- `sequence`: sobe a cada confirmação ou reabertura. As duas enviam o `sequence` que viram e recebem 409 se outra decisão chegou antes. A sugestão de versão não muda o `sequence`.

Salvar uma versão nova, resolver o comentário ou aprovar o documento não fecha uma correção. Só uma pessoa que pode alterar o entregável confirma ou reabre, e a confirmação vale para a versão que ela viu, mesmo que outra tenha sido salva enquanto lia. A versão não pode ser anterior à do relato ou da última reabertura e precisa estar guardada.

Quem pode comentar relata um problema, transforma um comentário em correção e sugere uma versão. O mesmo comentário gera uma correção só. A contagem do projeto passa por `seen` e ignora a lixeira.

## Chaves

Cada recurso tem a sua: `MEXERICA_DELIVERABLE_SHORTCUTS` e `MEXERICA_DELIVERABLE_CORRECTIONS`, ligadas por padrão. A lista `…_PILOT` com ids de equipe, quando preenchida, limita o recurso a essas equipes. Desligar esconde as rotas e a tela e mantém os dados.
