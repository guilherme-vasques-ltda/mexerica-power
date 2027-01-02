# Conselho do Berga no computador

## Um exemplo para revisar a entrega

Uma loja precisa decidir entre manter o preço e oferecer um desconto. Abra **Pedir conselho** na conversa privada do Berga. Informe as duas alternativas, o custo e a meta. Revise as duas perspectivas e o material. Cancele. Nenhuma consulta deve começar. Volte, retire um dado, confira novamente e confirme. A Torre e o Berga mostram o mesmo pedido. Fechar a janela não interrompe a análise.

O primeiro parecer favorece o desconto. O segundo aponta risco para a margem. Abra a objeção e veja qual informação mudaria a recomendação. A recomendação pode contrariar ambos. Duas perspectivas do mesmo modelo não são uma votação nem duas fontes independentes. Experimente também com um só Agente disponível. A revisão separada exige dois perfis elegíveis.

Enquanto o Conselho prepara a segunda leitura, o Berga e a Torre mostram apenas o andamento. Assim que ambas estiverem prontas, mostram os dois pareceres juntos. Para conferir uma ausência, simule a falha da segunda leitura ou termine a rodada sem esperar. O primeiro parecer aparece como resultado parcial. A consulta informa o que faltou e não apresenta uma síntese dos dois.

O Diretor só faz o convite para uma escolha pendente com alternativas. Uma senha, uma simples pergunta, o pedido de uma assinatura ou uma autorização de pagamento ficam fora. Adiar, dispensar, perder acesso ou resolver a pergunta em outro aparelho deve impedir a confirmação antiga. Uma solicitação manual continua disponível com o Diretor desligado.

## Colocar o resultado à prova

Escolha previamente a margem mínima e a fonte. Com receita unitária de 90, custo de 60 e meta de 4.000, vender 133 unidades produz 3.990. Vender 134 produz 4.020. O resultado da conta vale para os dados fornecidos. Se a fonte não estiver disponível, registre a impossibilidade de verificar. Para prazo ou qualidade, escolha a medida, a unidade, o limite e o sentido da comparação antes de informar o observado. Uma nova revisão pede nova confirmação.

## Decisão e público

- O Conselho recomenda manter o preço. Você escolhe um desconto de 10%. Deixe a execução vazia. A oferta continua inalterada. Registre uma previsão se quiser compará-la depois.
- Somente você vê a ficha. Alterar um campo mantém os demais na mesma rodada. Uma decisão revista substitui a anterior. A ficha mostra até 12 registros recentes, enquanto a origem continuar acessível. Apagar um dos Agentes consultados apaga também as fichas dos conselhos de que ele participou. Uma nota já compartilhada com o projeto permanece.
- Para o projeto, revise um texto de até 500 caracteres. Todos com acesso ao projeto poderão ler a nota. A conversa, os participantes e os anexos não acompanham o texto. Cancele para não publicar. Outra edição ou nova composição do público exige revisão.
- O caderno aceita 24 decisões. Apague uma nota pelo próprio caderno. Limpar o histórico particular não apaga cópias que já foram compartilhadas nem as lições que você aprovou.

## O que deve acontecer com o lembrete

| Situação                                                         | Comportamento                                                               |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------- |
| A data chegou ou o trabalho escolhido terminou depois do pedido  | O Diretor marca a ficha para revisão uma vez na próxima visita possível.    |
| Só o prazo mudou, ou outro trabalho de mesmo nome terminou       | Aguarda o trabalho escolhido.                                               |
| Foco, silêncio, Não perturbe ou Diretor desligado                | Pausa. Confere a validade antes de mostrar novamente.                       |
| Frequência do Diretor alterada                                   | Pausa até a pessoa confirmar um novo agendamento ou restaurar a frequência. |
| Acesso ao trabalho perdido                                       | Indica que não pôde verificar sem revelar o título.                         |
| Prazo final atingido, decisão substituída ou lembrete dispensado | Encerra a espera. A decisão permanece.                                      |

Não há consulta contínua a serviços externos. O período máximo da espera é de 180 dias. O aviso está na ficha privada e na Torre. Não há envio de mensagem ou alteração automática de preço.

## Aprendizado

Compare a previsão com o observado. Se houve feriado e campanha, registre ambos. Uma semana de boas vendas não demonstra a causa. Uma lição possível para esse projeto seria “Antes de recomendar descontos, comparar semanas com eventos equivalentes”. Verifique a frase, o motivo e o destino. Feche sem confirmar para não ensinar nada. O Diretor usa a lição apenas no trabalho ou projeto aprovado. Edite ou remova na área de lições. O limite é de 30. A consulta continua possível com memória desligada.

## Referência para manutenção

- A [referência do Threadbear](https://github.com/mikecann/threadbear/blob/92751c4293d74a9cd3b382d548330931c40b42b6/runner/src/council.ts) inspirou as opiniões separadas, a crítica sem autoria e a exposição das lacunas. O registro humano, o vínculo com a Torre, os lembretes e o aprendizado usam mecanismos do Power.
- O cliente exige a capacidade council. As rotas privadas de berga/council e berga/decisions recusam tokens de serviço. A análise sem ferramentas exige uma rota autorizada da IA da Mexerica. Não há chave nova, alteração de permissão, nova integração de e-mail ou instalação de MCP. O piloto é para o Desktop. A versão anterior não mostra a entrada.
- Cada rodada tem teto de quatro tentativas em dez minutos. A confirmação identifica uma decisão no escopo de equipe, pessoa e conversa. Cada tentativa é reservada antes do envio. Simule uma interrupção entre reserva e resposta. A retomada deve indicar incerteza e nunca repetir automaticamente a chamada. Ao desligar, escolha se quer interromper os pedidos já abertos.
- Validar em banco de teste com transações, dados fictícios e respostas controladas. Cobrir os testes de council e decision no servidor e na interface, a tabela de acesso e o descarte de dados da equipe. Antes do uso amplo, comparar o Berga sozinho com o Conselho sob o mesmo orçamento e conferir qualidade com casos de resultado conhecido. Testes automatizados não comprovam ganho de qualidade em decisões reais.
