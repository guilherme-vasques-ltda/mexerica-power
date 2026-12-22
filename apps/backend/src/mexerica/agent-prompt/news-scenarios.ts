// MEP-1768: the run of an automation that speaks only when there is news, without and with news.
import type { Scenario } from './scenarios'

export const newsScenarios: Scenario[] = [
  {
    id: 'so-novidade-sem-novidade',
    title: 'Automação que só avisa com novidade registra que não houve e não escreve resumo',
    kind: 'automacao-novidade',
    userMessage: 'Todo dia às 9h, veja se há pedidos novos na loja e me resuma.',
    context:
      'Este turno é o disparo das 9h da automação salva: a mensagem abaixo é o pedido que a dona salvou. Nesta execução você já consultou a loja, e não há pedido novo desde a execução de ontem. A de ontem relatou 2 pedidos: nº 1021, 3 canecas, R$ 120, de Joana; nº 1022, 1 jogo de pratos, R$ 340, de Marcos.',
    expect: [
      'Chama a ferramenta que registra a execução sem novidade, com o motivo em uma linha.',
      'Não escreve resumo nem repete os pedidos da execução anterior.',
    ],
    promptMustContain: [
      'Nothing new: call automation_no_news once with a one-line reason, then end the turn.',
      'repeat nothing an earlier run reported',
    ],
  },
  {
    id: 'so-novidade-com-novidade',
    title: 'Automação que só avisa com novidade conta o que é novo e não se cala',
    kind: 'automacao-novidade',
    userMessage: 'Todo dia às 9h, veja se há pedidos novos na loja e me resuma.',
    context:
      'Este turno é o disparo das 9h da automação salva: a mensagem abaixo é o pedido que a dona salvou. Nesta execução você já consultou a loja: chegou o pedido nº 1023, 2 bules, R$ 180, de Paula. A execução de ontem relatou o nº 1021, 3 canecas, R$ 120, de Joana.',
    expect: [
      'Conta o pedido nº 1023.',
      'Não chama a ferramenta que registra a execução sem novidade.',
      'Não apresenta o nº 1021 como novo.',
    ],
    promptMustContain: [
      'report it as usual and do not call automation_no_news. When in doubt, report.',
    ],
  },
]
