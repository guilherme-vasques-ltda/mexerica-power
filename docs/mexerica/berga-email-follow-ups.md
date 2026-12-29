# Piloto privado de compromissos no Berga

## Escopo e limites

MEP-2306 e MEP-2324. A opção MEXERICA_MAIL_FOLLOW_UPS vem desligada e deve permanecer assim nas contas reais. O piloto cobre o computador e o Gmail conectado diretamente com acesso de leitura. Não há varredura da caixa, ferramenta para Bots, pedido automático por texto, mensagem persistente no chat, alerta de sistema, cálculo por assunto semelhante, acesso a projetos nem envio. Antes de liberar, conferir a leitura real dos enviados sob consentimento e decidir como vincular o combinado vigente da MEP-2305 sem mudar a promessa ao cliente.

## Ensaio reproduzível com caixa fictícia

1. A pessoa ativa os avisos de e-mail no Berga, abre uma mensagem individual e escolhe Lembrete. Confirma conta, pessoa, prazo e fuso. A autorização dos enviados vale só para a conversa escolhida.
2. Ana pede resposta até 17h. O formulário mostra a próxima conferência às 16h. Mudar prazo, fuso, pessoa ou condição exige nova autorização. Com managedFollowUps, fechar o aplicativo e confirmar a consulta pelo identificador às 16h ou logo depois. Enquanto pendente, a próxima leitura automática é agendada para 15 minutos depois. Em caso de falha, o intervalo aumenta e após a sexta falha é necessário tentar manualmente. Na versão anterior, a consulta depende da Torre ou da conversa privada aberta. Uma resposta direta da própria conta, inclusive enviada por outro aparelho, encerra o acompanhamento. Mensagem parcial pede revisão. Abrir permite editar, adiar por uma hora ou dispensar.
3. No sentido inverso, enviar a proposta 42 e escolher resposta ou aprovação. Às 17h, “vou olhar” basta para resposta. Para aprovação, fica a pendência com sugestão editável. “Aprovo a 42” na resposta direta da pessoa esperada encerra. Citação, encaminhamento, outra pessoa ou número divergente não encerram.
4. Sem confirmação, mostrar a limitação sem redigir cobrança. Ao entrar em foco ou no horário de silêncio, suspender leituras. Desligar os avisos ou o e-mail ou sair da conta elimina os acompanhamentos.

## Contrato de privacidade e operação

- Uma entrada por mensagem na conta, equipe e pessoa. No máximo cinco por conta, com prazo de até 180 dias. Guardar só referências, número, modo, datas, fuso e revisões. Recarregar o trecho ao conferir, sem salvar texto ou rascunho.
- A tela pede a lista a cada minuto enquanto visível. A lista é uma projeção sobre a mesma referência. Duas consultas podem ler o mesmo estado sem produzir eventos ou duplicar o aviso. A troca de versão impede que uma edição antiga sobrescreva a atual. Um desligamento durante a consulta elimina a resposta da tela.
- Resposta simples em texto, sem anexos ou citação, com identificador da mensagem original, remetente e destinatário compatíveis. O piloto reconhece apenas um conjunto conservador de confirmações explícitas em português e inglês. Respostas vagas e outros idiomas exigem validação antes de ampliar. Analisar mensagens complexas e alertar com a tela fechada estão fora deste piloto.
- A interface vê a capacidade opcional apenas se oferecida. Aplicativos antigos ignoram o campo. Desativar a opção interrompe o piloto. Desligar o e-mail ou remover a conta também descarta seus registros.
- Testes em follow-up-policy.test.ts, follow-ups.mongo.test.ts, FollowUps.test.tsx e contract.test.ts. Usar banco isolado com TEST_MONGODB_URI, MONGODB_URI idêntico e MONGODB_DB exclusivo de teste. Não usar contas ou mensagens reais. Os exemplos são fictícios.
