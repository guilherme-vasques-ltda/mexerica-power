# Todoist nativo

Cada pessoa liga o próprio Todoist em **Conectores → Todoist**. A página tem duas partes que não dependem uma da outra:

1. **Bots:** os Bots liberados consultam e mudam tarefas nos projetos escolhidos.
2. **Sincronizar com Minhas tarefas:** um projeto do Todoist e uma lista de Minhas tarefas ficam iguais, nos dois sentidos.

Cada parte tem um login separado, com registro e tokens próprios. Ligar os Bots não liga a sincronização. Ligar a sincronização não dá acesso a nenhum Bot.

O conector usa a [API v1 do Todoist](https://developer.todoist.com/api/v1/), não o servidor MCP oficial. O caminho de MCP oficial do Mexerica recusa toda escrita de propósito, e essa regra não mudou.

## Ligar e desligar no servidor

- `MEXERICA_TODOIST` vem ligado. `false`, `0`, `no` ou `off` desliga, sem apagar conexões nem tarefas.
- Os tokens são cifrados com `MEXERICA_GOOGLE_CALENDAR_ENCRYPTION_KEY`. Sem essa chave, o Todoist não é oferecido.
- O servidor precisa de um endereço público `https`, para onde o Todoist devolve a pessoa.
- Não há segredo novo nem app para criar no Todoist: o servidor se registra sozinho no primeiro login de cada parte.
- O endereço de retorno é `/mexerica/todoist/oauth/callback` no endereço público do servidor.

## Permissões pedidas

| Parte         | Permissões                        | Motivo                                            |
| ------------- | --------------------------------- | ------------------------------------------------- |
| Bots          | `data:read_write` e `data:delete` | Excluir é uma ação do Bot, sempre com confirmação |
| Sincronização | `data:read_write`                 | A sincronização nunca exclui tarefas              |

Na tela do Todoist a pessoa pode escolher só leitura. A conexão dos Bots aceita, bloqueia a escrita e avisa na página. A sincronização recusa, porque precisa escrever.

## O que os Bots fazem

Uma conexão nova pergunta, antes do login, quais Bots usam a conta ("Todos os Bots" já vem marcado) e só libera depois da confirmação. Ela sempre começa sem projeto escolhido. Um app antigo, que não pergunta, começa sem Bot liberado.

No Desktop, **Ver tarefas abertas** prepara um pedido na conversa privada do Bot. Se houver mais de uma opção, escolha o Bot e o projeto. O pedido fica no fim do rascunho, sem enviar, agendar ou ligar a sincronização. Se você mudar de equipe ou o Bot perder acesso durante a abertura, o pedido não entra no rascunho. Uma conversa arquivada não é reaberta. Revise antes de enviar: a consulta pode usar sua cota e traz até 50 tarefas do projeto por página.

| Permissão | Ações                                                              |
| --------- | ------------------------------------------------------------------ |
| Ler       | Ver projetos, seções, tarefas abertas e tarefas concluídas         |
| Criar     | Criar tarefa em um projeto, em uma seção ou dentro de outra tarefa |
| Editar    | Mudar campos, mover, concluir e reabrir                            |
| Excluir   | Excluir a tarefa e as subtarefas dela                              |

- **Onde funciona:** na conversa privada da pessoa com o Bot, em um Trabalho em que ela escreve e nos agendamentos dela. Em canal, grupo, Slack, webhook, pedido de outro agente ou agendamento em Trabalho compartilhado, o Bot recusa: ali outra pessoa poderia pedir ou ler a resposta. O servidor também recusa quando não tem registro de quem fez o pedido.
- **Exclusão:** pede confirmação em um cartão na conversa, mesmo com acesso total. O cartão mostra o nome inteiro da tarefa, o projeto e quantas subtarefas abertas vão junto. Se a tarefa ou as subtarefas mudarem enquanto o cartão espera, nada é excluído e o Bot precisa pedir de novo. Só funciona quando a pessoa está na conversa, nunca em agendamento.
- **Projetos escolhidos:** sem a opção de todos os projetos, o Bot consulta um projeto por vez, inclusive com filtro. Assim nem a paginação revela o que há nos outros.
- **Concluir uma tarefa também conclui as subtarefas dela.** É assim que o Todoist funciona.
- Concluir uma tarefa que se repete a leva para a próxima data.
- Só dá para reabrir o que foi concluído nos últimos 90 dias.
- O texto que vem do Todoist é tratado como dado, nunca como instrução para o Bot.

## Como a sincronização funciona

A pessoa escolhe um projeto e uma lista e vê a prévia. Nada é escrito antes de ela confirmar. Se algo mudar entre a prévia e a confirmação, o app pede para olhar de novo.

- Roda a cada 2 minutos, mais ou menos, ou em **Sincronizar agora**.
- Leva criação, edição, conclusão e reabertura nos dois sentidos.
- Compara título, notas, prioridade e prazo.
- **Só aceita projeto que é só da pessoa.** Recusa o compartilhado e o que a equipe do Todoist ou qualquer pessoa pode abrir. Nesses, outra pessoa escreveria nas tarefas em que os Bots confiam ou leria o que é copiado. Só vale como privado o projeto em que o Todoist informa as três coisas: não compartilhado, sem acesso público e visibilidade restrita. Se faltar uma, ele é recusado. Projeto de equipe com link de convite ligado também é. A chave de link (`public_key`) não conta: o Todoist a preenche também em projeto privado.
- **Se o projeto for aberto a outras pessoas depois,** a sincronização para, avisa e mantém todas as tarefas. Ela não volta sozinha: a pessoa desliga, liga de novo e vê outra prévia antes de algo ser copiado.
- Na primeira vez, tarefas com o mesmo título nos dois lados viram um par.

### Conflitos

Cada par guarda a última versão que estava igual nos dois lados.

- Campos diferentes mudados em cada lado: as duas mudanças valem.
- O mesmo campo mudado nos dois lados: o campo para, a página mostra as duas versões e a pessoa escolhe.

### Exclusão, pausa e desligamento

- **Excluir ou mover uma tarefa em um lado não exclui a do outro.** O par se desfaz e a outra tarefa fica.
- Pausar, desligar, desconectar ou perder o acesso não apaga tarefa em nenhum lado.
- Se o acesso for revogado, a sincronização para e pede novo login. Com a mesma conta, ela continua de onde parou.

### Resposta perdida

Cada criação é registrada antes do envio e leva um identificador fixo. Se a resposta se perder, o envio é repetido com o mesmo identificador e o Todoist não cria outra tarefa.

## Limites

- **Fora da sincronização:** tarefas que se repetem, subtarefas, compromissos e o que não cabe em Minhas tarefas. A página lista cada uma com o motivo.
- **Edição quase simultânea:** a API não oferece escrita condicionada à versão. Se a pessoa mudar o mesmo campo no Todoist entre a nossa leitura e o nosso envio, vale o nosso envio.
- **Proteção contra repetição:** o Todoist guarda os identificadores por 14 dias. Depois de uma parada perto desse prazo, o servidor procura antes uma tarefa idêntica. Se alguém a editou nesse meio-tempo, ainda pode sobrar uma repetida.
- Uma conta por pessoa e equipe para os Bots, e uma para a sincronização. Um projeto e uma lista por sincronização.
- A página de conexão fica no app de computador. No iPhone e no Android, a conversa mostra as ações do Bot com nome traduzido.

## Convivência entre versões

- App novo com servidor antigo: a rota não existe e o cartão nativo não aparece.
- App antigo com servidor novo: o app ignora a novidade.
- Com o Todoist nativo disponível, a lista mostra só o cartão nativo. A conta ligada pelos Mexerica Plugins continua funcionando e abre pela página do Todoist.

## Dados guardados

As coleções estão no registro de dados da equipe. Sair da equipe, apagar a conta ou apagar a equipe remove as conexões e pede ao Todoist para encerrar o acesso. As tarefas no Todoist não são apagadas.

Ao desconectar, o servidor apaga a cópia local e pede o fim do acesso atual e do direito de renová-lo. Depois tenta renovar: só uma recusa do Todoist conta como confirmação. Sem ela, o app pede para a pessoa remover o Mexerica nas integrações do Todoist.

## O que só um login real confirma

Os testes usam login e API simulados. Falta confirmar com uma conta de teste:

1. O Todoist aceita o registro automático com essas permissões e o nosso endereço de retorno.
2. A renovação e a revogação se comportam como está documentado. A documentação só promete encerrar o token de acesso; falta ver se o pedido também encerra o de renovação.
3. O formato real das respostas bate com o da documentação.
