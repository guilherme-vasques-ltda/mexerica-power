# Piloto privado de compromissos no Berga

## Escopo e limites

MEP-2306 e MEP-2324. A opção MEXERICA_MAIL_FOLLOW_UPS vem desligada e deve permanecer assim nas contas reais. O piloto usa Gmail conectado diretamente com permissão de leitura. A configuração e a edição ficam no computador. A Torre do iPhone e do Android lê os mesmos compromissos. Cada acompanhamento começa com a escolha da mensagem e o consentimento para consultar sua conversa, inclusive Enviados. Antes de liberar, conferir a leitura real de Enviados com uma conta de teste autorizada.

## Ensaio reproduzível com caixa fictícia

1. A pessoa ativa os avisos de e-mail no Berga, abre uma mensagem individual e escolhe Lembrete. Confirma conta, pessoa, prazo e fuso. A autorização dos enviados vale só para a conversa escolhida.
2. Ana pede resposta até 17h. O formulário mostra a próxima conferência às 16h. Mudar prazo, fuso, pessoa ou condição exige nova autorização. Com managedFollowUps, fechar o aplicativo e confirmar a consulta pelo identificador às 16h ou logo depois. Enquanto pendente, a próxima leitura automática é agendada para 15 minutos depois. Em caso de falha, o intervalo aumenta e após a sexta falha é necessário tentar manualmente. Na versão anterior, a consulta depende da Torre ou da conversa privada aberta. Uma resposta direta da própria conta, inclusive enviada por outro aparelho, encerra o acompanhamento. Mensagem parcial pede revisão. Abrir permite editar, adiar por uma hora ou dispensar.
3. No sentido inverso, enviar a proposta 42 e escolher resposta ou aprovação. Às 17h, “vou olhar” basta para resposta. Para aprovação, fica a pendência com sugestão editável. “Aprovo a 42” na resposta direta da pessoa esperada encerra. Citação, encaminhamento, outra pessoa ou número divergente não encerram.
4. Sem confirmação, mostrar a limitação sem redigir cobrança. Ao entrar em foco ou no horário de silêncio, suspender leituras. Desligar os avisos ou o e-mail ou sair da conta elimina os acompanhamentos.

## Ensaio conjunto com duas entregas internas

1. Publique a decisão de entregar na sexta às 17h. Escolha dois rascunhos internos, um de página e um de e-mail, com a mesma data em seus respectivos textos. Vincule a decisão no formulário do lembrete para responder à cliente até sexta às 17h.
2. Na decisão, confirme a entrega para segunda às 17h. A comparação anterior fica desatualizada. Uma nova conferência mostra a divergência nos dois rascunhos. Se o e-mail continuar aberto na conferência das 16h de sexta, o cartão privado mostra **Conferir prazo** uma vez. O prazo do e-mail continua sexta às 17h.
3. Repita com uma resposta direta em Enviados às 15h40. A conferência das 16h encerra o compromisso. Em outra repetição, retire a pessoa do projeto durante a consulta. O cartão mantém o prazo privado e perde o vínculo com a decisão.

A suíte `follow-ups.mongo.test.ts` reúne essas verificações com mensagens e rascunhos fictícios. A conferência das entregas e a do e-mail usam a mesma revisão publicada. O projeto guarda apenas a comparação dos rascunhos. A pessoa gerencia o vínculo no computador e pode removê-lo em **Editar**. O cliente com servidor anterior continua oferecendo o lembrete de resposta própria.

## Prévia privada de estoque

`MEXERICA_MAIL_FOLLOW_UP_STOCK` também vem desligada e só funciona quando `MEXERICA_MAIL_FOLLOW_UPS` está ligada. Configure as duas no ambiente do servidor de teste e reinicie o backend. No Desktop, abra uma mensagem recebida pelo Gmail conectado diretamente e escolha **Lembrete**. Ative o acompanhamento de estoque, informe item, variante, mínimo e prazo e confirme. Em **Editar**, registre o saldo livre depois das reservas. A primeira contagem é a referência, mesmo quando positiva. Saldo não informado não é zero. Uma nova mensagem recebida pode impedir o uso da contagem anterior. Reconectar a conta, inclusive para mudar permissões, remove os acompanhamentos: escolha a mensagem e configure-os novamente.

## Contrato de privacidade e operação

- Uma entrada por mensagem na conta, equipe e pessoa. No máximo cinco por conta, com prazo de até 180 dias. Guardar só referências, número, modo, datas, fuso e revisões. Recarregar o trecho ao conferir, sem salvar texto ou rascunho.
- A tela pede a lista a cada minuto enquanto visível. A lista é uma projeção sobre a mesma referência. Duas consultas podem ler o mesmo estado sem produzir eventos ou duplicar o aviso. A troca de versão impede que uma edição antiga sobrescreva a atual. Um desligamento durante a consulta elimina a resposta da tela.
- Resposta simples em texto, sem anexos ou citação, com identificador da mensagem original, remetente e destinatário compatíveis. O piloto reconhece apenas um conjunto conservador de confirmações explícitas em português e inglês. Respostas vagas e outros idiomas exigem validação antes de ampliar. Analisar mensagens complexas e alertar com a tela fechada estão fora deste piloto.
- A interface vê a capacidade opcional apenas se oferecida. Aplicativos antigos ignoram o campo. Desativar a opção interrompe o piloto. Desligar o e-mail ou remover a conta também descarta seus registros.
- Testes em follow-up-policy.test.ts, follow-ups.mongo.test.ts, FollowUps.test.tsx e contract.test.ts. Usar banco isolado com TEST_MONGODB_URI, MONGODB_URI idêntico e MONGODB_DB exclusivo de teste. Não usar contas ou mensagens reais. Os exemplos são fictícios.
