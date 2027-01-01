import { describe, expect, test } from 'bun:test'

import { relevantToQuestion, skipPersonalContext } from './automatic-context'

describe('automatic context is optional', () => {
  for (const query of [
    'Obrigado pela ajuda!',
    'Bom dia!',
    '/help',
    'No tools. Who am I?',
    'Não busque nada. Quero apenas reescrever este texto.',
    'Use apenas a memória da equipe.',
    'Use exclusivamente as memórias da empresa. Quem autoriza viagens?',
    'Consulte só o anexo. Qual é o horário habitual?',
    'Use somente o arquivo que anexei e diga o nome do hotel.',
    'Leia apenas a mensagem anterior para conferir meu pedido.',
    'Na agenda e só nela, veja minhas reuniões.',
    'Responda só com o que está nesta frase. Que cidade foi citada?',
    'Ignore o histórico e as memórias salvas. Qual é meu estilo habitual?',
    'Desconsidere tudo o que guardou sobre mim. Qual é o destino?',
    'Sem usar dados salvos sobre mim, invente um lema.',
    'Transforme em título a frase “Chove no litoral”.',
    'Resuma o texto abaixo em uma linha. Meu irmão voltou.',
    'Repita exatamente “Meu trem chegou”.',
    'Conte quantas palavras tem a frase “O livro sumiu”.',
    'Liste em ordem alfabética as palavras pinho, uva e maçã.',
    'Se cada revista custa oito euros, quanto custam duas revistas?',
    'Uma caixa tem doze lápis. Quantos lápis têm cinco caixas?',
    'Apenas o que está nesta conversa.',
    'Na Wiki apenas, qual o prazo do projeto?',
    'Veja só a nota do projeto',
    'Só neste chat, que número eu disse?',
    'Não procure nada externo.',
    'O prazo do projeto Safira é hoje. Só corrija a pontuação.',
    'Só ajuste a ortografia: Ana saiu.',
    'Use somente as Notas para procurar a reunião.',
    'Leia somente a Wiki da empresa',
    'Use apenas as minhas notas',
    'Use só o CRM',
    'Responda sem memória',
    'Responda sem usar o histórico',
    'Não use minhas memórias. Como envio recibos?',
    'Sem consultar fontes, escreva um parabéns.',
    'Use the Wiki only.',
    'Only in my notes, when is our launch?',
    'Traduza para português\nI love Paris',
    'Rewrite this: The meeting is over.',
    'O total é R$ 1.200. Quanto dá a metade?',
    'Calcule 5 + 6 + 7',
    'Traduza para inglês “O dentista está aqui”.',
    'Passe “papel” para o plural.',
    'Coloque “sol” e “lua” em ordem alfabética.',
    'Se comprar 5 sacos com oito frutas em cada um, quantas frutas recebo?',
    'Quanto é três vezes três?',
    'Só neste recado coloque um emoji.',
    'Que prazo acabei de mencionar?',
  ])
    test(`skip ${query}`, () => expect(skipPersonalContext(query)).toBe(true))

  for (const query of [
    'Obrigado, e a reunião?',
    'Não ignore o histórico. Quando costumo comprar passagens?',
    'Ela pediu “ignore o histórico”. O que costumo fazer?',
    'Ignore o histórico de vendas. Como prefiro escrever?',
    'Não use só as memórias da equipe. Inclua minhas preferências.',
    'Compare o anexo com o que eu costumo escrever.',
    'Use apenas o anexo e minhas preferências.',
    'Quais memórias da equipe contradizem meu histórico?',
    'Se cada revista custa oito euros, quanto custam duas assinaturas?',
    'Uma caixa tem doze lápis. Quantos lápis têm minhas caixas?',
    'Liste em ordem alfabética os nomes das minhas amigas.',
    'Quando faço minha conferência?',
    'Traduza no meu estilo habitual: Start here.',
    'Reescreva conforme minhas preferências: Olá',
    'Como fica o orçamento do projeto Lua?',
    'Quem não aprova propostas? Não execute nada.',
    'Que música eu prefiro?',
    'Como costumo redigir uma nota?',
    'Onde anotei minhas preferências?',
    'Quanto é a minha comissão?',
    'Preciso comparar a minha preferência atual com a Wiki.',
    'Quando volto do almoço?',
    'Traduza “obrigado” no meu estilo habitual.',
    'Se eu receber três pacotes com dez livros cada, quantos livros faltam para a minha meta?',
    'Coloque os fornecedores em ordem alfabética.',
    'Status de CX-18?',
    'O que escrevi sobre o CRM?',
  ])
    test(`allow ${query}`, () => expect(skipPersonalContext(query)).toBe(false))

  for (const [query, accept, reject] of [
    ['Qual o telefone de Maria Flor?', 'O ramal de Maria Flor é 83.', 'Maria Flor tem 32 anos.'],
    ['Onde meu avô nasceu?', 'Meu avô veio ao mundo em Santos.', 'Meu avô vive em Santos.'],
    [
      'Qual o orçamento do projeto Aurora?',
      'O projeto Aurora ainda não tem orçamento definido.',
      'O gerente fechou uma reunião no projeto Aurora.',
    ],
    ['Qual o telefone da Lina?', 'Lina, celular 11 99999 0000.', 'Lina lidera as vendas.'],
    ['Quem faz a entrega na vila?', 'Na vila é a gráfica.', 'No centro é a gráfica.'],
    ['Quantas portas tem o carro?', 'O carro tem quatro portas.', 'Meu carro é branco.'],
    ['Quanto custa o ingresso?', 'O ingresso é cortesia.', 'O teatro abre no sábado.'],
    ['Em qual cidade nasceu meu pai?', 'Meu pai é natural de Belém.', 'Meu pai mora em Aracaju.'],
    ['Qual é meu chá favorito?', 'Gosto mais de jasmim.', 'Meu telefone mudou.'],
  ] as const)
    test(query, () => {
      const accepts = relevantToQuestion(query)

      expect(accepts(accept)).toBe(true)
      expect(accepts(reject)).toBe(false)
    })

  test('implicit values, negations and follow-ups keep the original path', () => {
    expect(relevantToQuestion('Qual a cor da mala?')('Minha mala é azul.')).toBe(true)
    expect(relevantToQuestion('Qual o endereço do ateliê?')('Fica na avenida Nova.')).toBe(true)
    expect(relevantToQuestion('Quem não revisa gastos?')('Lia não revisa gastos.')).toBe(true)
    expect(relevantToQuestion('E o prazo?')('Entrega na quinta.')).toBe(true)
  })
})

test('the subject and the requested field must agree even if either is implicit', () => {
  for (const [query, answer, unrelated] of [
    ['Qual a cor do casaco?', 'O casaco é cinza.', 'A cor do cachecol é branca.'],
    ['Qual é o prazo da proposta?', 'A proposta vence em junho.', 'A proposta foi aprovada.'],
    ['Quando o trem parte?', 'O trem parte de manhã.', 'O trem parte da estação central.'],
    ['Qual a idade da Nara?', 'Nara fez 31 anos.', 'O celular de Nara é 11911110000.'],
    ['Qual o endereço de Jorge?', 'Jorge vive na Rua Oeste.', 'Jorge aceitou a oferta.'],
    ['Quanto custa o curso?', 'O curso custa 10 reais.', 'O curso tem 10 aulas.'],
    [
      'Com que frequência faço a vistoria?',
      'Faço a vistoria de três em três meses.',
      'Faço a vistoria no galpão.',
    ],
    ['Quando reviso pedidos?', 'Reviso pedidos às quartas.', 'Reviso pedidos online.'],
    ['Quando corro?', 'Corro aos sábados.', 'Corro no parque.'],
    ['Quando abri a loja?', 'Abri a loja em 2018.', 'Abri a loja em Curitiba.'],
    [
      'Quem lidera o inventário da filial?',
      'A responsável pelo inventário da filial é Ana.',
      'O inventário da filial ocorre às sextas.',
    ],
    ['Quem paga a entrega?', 'A loja arca com a entrega.', 'A entrega custa vinte reais.'],
    ['Onde a Lia trabalha?', 'Lia atua no centro.', 'A Lia mora no centro.'],
    ['Qual é o ramal da Rosa?', 'Ligue para Rosa no ramal 32.', 'Rosa tem 32 anos.'],
    ['A que horas abre o museu?', 'O museu abre às 9.', 'O museu abre dia 12 de maio.'],
    [
      'Que horas começa o ensaio?',
      'O ensaio começa ao meio-dia.',
      'O ensaio começa no próximo sábado.',
    ],
    [
      'Em que dia da semana tenho pilates?',
      'Faço pilates às quintas.',
      'Faço pilates toda semana às oito.',
    ],
    [
      'Quanto tempo durou o estágio?',
      'O estágio durou um semestre de seis meses.',
      'O estágio foi numa agência.',
    ],
    [
      'Qual a duração da palestra?',
      'A palestra leva quarenta minutos.',
      'A palestra é sobre entregas.',
    ],
    ['Qual meu filme favorito?', 'Meu filme favorito é O Farol.', 'Prefiro café forte.'],
  ] as const) {
    const matches = relevantToQuestion(query)

    expect(matches(answer)).toBe(true)
    expect(matches(unrelated)).toBe(false)
  }
})
