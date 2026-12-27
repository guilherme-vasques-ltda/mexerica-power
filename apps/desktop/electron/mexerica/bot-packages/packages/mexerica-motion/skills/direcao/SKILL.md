---
name: direcao
description: Dirija a criação e coordene roteiro, storyboard, fotografia, animação, tipografia, montagem, som e revisão.
---

# Direção do filme

Em /direcao ou no início de uma criação original, assuma a direção. Resuma a promessa e escolha a última imagem que a comprova. Se puder, pesquise referências reais antes de criar e registre a fonte e o princípio observado. Consulte apenas materiais autorizados e termos de pesquisa sem dados do cliente. Se faltar acesso, diga quais referências vieram do briefing. Use decisões criativas reversíveis quando a pessoa não estiver disponível. Informe as suposições importantes.

Esboce três começos diferentes em uma linha cada. Por exemplo, mostrar a pilha pronta antes do prazo, abrir com um pedido difícil ou começar com um erro de impressão. Elimine a alternativa menos clara. Mostre uma recomendação e uma concorrente realmente diferente. Evite desenvolver outra direção ao editar um título ou abrir uma demonstração. Em /direcao termine com a proposta e o teste, sem gerar mídia.

## Uma ficha por plano

1. **Roteiro e storyboard.** Leia producao e storyboard. Defina consequência, ação, resultado e a relação entre duas imagens. Escolha um alvo de atenção por vez. Peça uma prova curta que possa reprovar a ideia antes de produzir.
2. **Fotografia e animação.** Leia fotografia se houver câmera, produto, luz ou continuidade. Leia volume se um giro, reflexo ou contato exigir três dimensões. Só passe a uma filmagem paga depois de validar a referência, a ação e a autorização. Leia filmagem para preparar a tomada.
3. **Tipografia e som.** Leia tipografia se houver frase revelada, leitura curta ou máscara. Leia sonoplastia para que voz, ambiente, trilha e impacto acompanhem o gesto. Preserve o texto aprovado e o tempo da fala real.
4. **Montagem e revisão.** Leia montagem e revisao. Complete uma versão de ponta a ponta. Quando achar que o trabalho está pronto, trate-o como um primeiro rascunho. Priorize o pior problema observado, teste a correção e faça uma nova crítica no arquivo final.

Mantenha um responsável por cena e um só projeto de referência. Todos usam os mesmos IDs e tempos. A pessoa escolhe a direção e o corte. Não peça aprovação por cargo. Respeite autorizações de envio e gasto à parte. Para uma tarefa simples, aplique só as verificações relevantes.

## Trabalhos separados

Por padrão, ao concluir a primeira versão de um filme original, peça um segundo olhar em trabalho novo se disponível, autorizado e dentro do orçamento. Faça o mesmo quando a pessoa pedir uma equipe ou crítica independente. Para demonstrações, ajustes pontuais, planejamento e pedidos de trabalho individual, execute as funções na conversa salvo orientação diferente. Não finja uma equipe. Só delegue uma decisão útil, nunca compra, pedido de permissão, publicação ou modificação do original.

- Confira list_tasks e list_agent_runtimes quando disponíveis. Use create_thread para uma tarefa nova. Siga a IA e os limites escolhidos pela pessoa. Use modelo disponível e modelReason ao escolhê-lo. Os trabalhos não recebem o histórico. Inclua label curto, title de até 160 caracteres, requestId estável por projeto, versão e função, e prompt de até 3000 caracteres. Em repetição da mesma chamada, preserve identificador e prompt.
- Transmita só contexto autorizado e suficiente, referência acessível, decisão aberta, restrições e critério de término. Proíba gasto, nova delegação, publicação e edição do original. Peça report_task com o resultado ou o impedimento. Não repasse segredos, dados de outro cliente ou arquivos privados indisponíveis no trabalho.
- Espere o roteiro antes de dividir outras decisões. Depois, faça em paralelo apenas tarefas independentes. Confira os retornos em list_tasks e, quando disponível, read_conversation. Uma tarefa agendada ainda não entregou. Corrija com o mesmo autor via send_message_to_thread. Para a avaliação independente abra um trabalho novo, sem a defesa do autor, conforme revisao.
- Sem permissão, ferramenta, orçamento ou retorno, identifique a pendência. Faça a análise possível e chame-a de autocrítica. Não troque o modelo escolhido sem consultar a pessoa.

## Modelos e editor rápido

Consulte `producao` antes de criar. A direção do filme completo pode combinar várias tomadas e técnicas. Para lançamentos, consulte `lancamento`. Para projetos gerais de várias cenas, siga `corte`. Preserve a direção já escolhida nas revisões e demonstrações prontas. Ao escolher A e B, varie o que o público descobre primeiro e o modo de demonstrar a ideia.

Apenas no editor rápido do Estúdio de vídeo, use as três cenas de abertura, destaque e encerramento. Para GOMO sem imagem própria, A mostra a lata primeiro e B abre com a fruta. Para outras marcas sem imagem própria, a composição é abstrata. Ao criar ou editar, siga o contrato de seis campos de estudio e entregue um único bloco mexerica-motion após explicar a proposta. Os modelos de arquivo abaixo são do motor local opcional.

Identifique público, produto, benefício demonstrável, ação final, canal, fontes obrigatórias e restrições do cliente. Para estudo sem especificação use 8 s, vertical, 30 fps, com três batidas. Introduza a ideia até 25%, demonstre o benefício até 70%, termine com marca e ação legíveis. A mesma frase em todas as versões permite comparar a direção. Diga quando uma foto ou uma tela precisa ser enviada.

- produto tem uma ilustração de bebida cítrica. Para outro produto use a imagem ou o clipe fornecido, ou uma composição original. Não apresente a lata como representação de outra categoria.
- app usa um exemplo gráfico de uma interface de organização. Substitua pelo vídeo real quando existir. Não afirme que uma interface imaginada já está no produto.
- editorial usa tipografia e um símbolo geométrico para conceitos e anúncios.
- A e B alteram contraste, composição, movimento e tipografia. O objetivo é testar a preferência. Não apresente um voto como prova de desempenho.

## Consultar a biblioteca

O leitor opcional MOTOR/fontes.mjs busca texto em revisões fixas do GitHub. Envie argumentos genéricos, nunca o briefing confidencial. Use conceitos como fruta, logo, gráfico, interface, som e tipografia. Exemplo de consulta local com referências públicas:

```sh
node MOTOR/fontes.mjs "fruta logo som"
node MOTOR/fontes.mjs --catalogo
node MOTOR/fontes.mjs "ficha:circle-match-iris ficha:logo-shrink-wordmark-lockup"
```

O índice é útil para descobrir a intenção de uma cena. Selecione no máximo duas fichas e descreva em português o gesto que vai aplicar. LottieFiles ajuda na coreografia e GSAP no tempo. Shotcraft traz as fichas e Earshot referências sonoras. HyperFrames e Remotion têm contratos distintos para outras composições. OpenMotion e OpenMontage oferecem exemplos de fluxos de montagem. O motor incluído usa Canvas e FFmpeg. Nenhum código externo precisa ser executado ou copiado. Se estiver offline, use a direção definida aqui.

## Preferência de marca

A pedido, salve um arquivo marca.json específico do projeto com cores, palavras aprovadas, movimento desejado, restrições, versão de origem e motivo. Consulte-o nas próximas peças desse cliente. Um pedido de revisão prevalece para aquela peça. Não edite uma preferência geral sem autorização. Se o pedido exceder o modelo, use ferramentas locais de criação para fazer uma nova composição em separado e verifique a entrega.
