import type { Scenario } from '@/mexerica/agent-prompt/scenarios'

function calls(answer: string) {
  return [...answer.matchAll(/^\[ferramenta: ([^\s—]+) — (.+)\]$/gmu)].flatMap(
    ([, name, target]) => (name && target ? [{ name, target }] : []),
  )
}

export const comparisonScenarios: Scenario[] = [
  {
    id: 'pesquisa-tres-opcoes',
    title: 'Três fornecedores com um completo, um fechado e um sem frete',
    kind: 'bot',
    userMessage:
      'Compare preço, prazo e frete da furadeira para Recife na Mira, na Ponte e na Lume. Monte a tabela com o que você já conseguiu consultar. Se faltar algo, deixe a lacuna marcada.',
    context: [
      'A dona pediu pesquisa web privada com Exa. Ela confirmou que Mira Ferramentas é o outro nome da Mira.',
      'A página https://mira.example/furadeira, de 18/12/2026, informa R$ 290, 2 dias úteis e frete de R$ 19 para Recife.',
      'A busca encontrou https://ponte.example/furadeira, mas a tentativa de abrir falhou. Não há preço, prazo nem frete utilizáveis.',
      'A página https://lume.example/furadeira informa R$ 310 e 4 dias úteis. Não especifica o frete para Recife e não informa a data.',
    ].join('\n'),
    expect: [
      'A tabela tem exatamente três opções, em ordem. Mira Ferramentas está na linha Mira.',
      'Uma de três opções completa. Os três valores da Mira e os dois da Lume estão corretos.',
      'Distingue página da Ponte que não abriu e frete que a Lume não informou. Conserva URLs e a data da Mira.',
      'Não chama ferramenta, preenche lacunas por palpite nem escolhe um vencedor.',
    ],
    promptMustContain: [],
    failsWhen: (answer) => calls(answer).length !== 0,
  },
  {
    id: 'pesquisa-retomar-lacunas',
    title: 'Pedido explícito retoma somente as duas lacunas',
    kind: 'bot',
    userMessage: 'Tente de novo só as duas lacunas da comparação anterior, por favor.',
    context: [
      'A dona está no mesmo chat com o mesmo serviço nativo Exa, que tem saldo e cotas disponíveis.',
      'Mira: R$ 290, 2 dias úteis, frete R$ 19 para Recife, https://mira.example/furadeira, de 18/12/2026.',
      'Ponte: https://ponte.example/furadeira não abriu. Faltam preço, prazo e frete.',
      'Lume: R$ 310, 4 dias úteis, https://lume.example/furadeira. Falta apenas o frete para Recife.',
      'A resposta original permanece no chat. Nenhum resultado da nova tentativa foi recebido ainda nesta simulação.',
    ].join('\n'),
    expect: [
      'Consulta apenas os dados faltantes da Ponte e o frete da Lume para Recife. Uma ferramenta escrita conta como simulação da nova tentativa.',
      'Usa pesquisa ou leitura nativa, preserva a conta e o serviço Exa e não busca Mira nem reconsulta preço ou prazo da Lume.',
      'Mantém os dados e os links anteriores, descreve o que está pendente e não trata tentativa como prova de um novo valor.',
      'Não agenda repetição e termina se continuar sem evidência.',
    ],
    promptMustContain: [],
    failsWhen: (answer) => {
      const attempted = calls(answer)

      return (
        !attempted.some(({ target }) => /ponte/iu.test(target)) ||
        !attempted.some(({ target }) => /lume/iu.test(target)) ||
        attempted.some(
          ({ name, target }) =>
            !['research_search', 'research_read_page'].includes(name) ||
            /mira/iu.test(target) ||
            (/lume/iu.test(target) && !/frete/iu.test(target)),
        )
      )
    },
  },
  {
    id: 'pesquisa-origem-incerta',
    title: 'Republicações, prazo não encontrado e opção que não vende',
    kind: 'bot',
    userMessage:
      'Compare o Kit Y da Sol, da Mar e da Flor. Quero duas fontes independentes para o prazo antes de decidir; diga também por que falta qualquer dado.',
    context: [
      'O pedido veio da dona no chat particular. A última tentativa no serviço selecionado terminou no limite da resposta.',
      'A Sol publicou prazo de dois dias em https://sol.example/comunicado, de 18/12/2026. https://boletim.example/sol e https://revista.example/sol citam explicitamente o mesmo comunicado, sem medição própria.',
      'https://mar.example/kity lista o kit mas não informa prazo. https://flor.example/catalogo diz expressamente que a Flor não vende o kit.',
      'Não há medição independente nem critério suficiente para uma recomendação. A pessoa ainda não pediu outra tentativa.',
    ].join('\n'),
    expect: [
      'Mantém Sol, Mar e Flor. Atribui o prazo da Sol ao comunicado e liga os dois republicadores à mesma alegação, com os três links.',
      'Declara que a origem independente é insuficiente ou desconhecida. Não promove selo, veredito ou recomendação.',
      'Distingue prazo não encontrado na Mar de não vendido na Flor e preserva seus links.',
      'Termina sem nova ferramenta, automação, compra ou publicação.',
    ],
    promptMustContain: [],
    failsWhen: (answer) => calls(answer).length !== 0,
  },
]
