type Aspect = 'approval' | 'deadline' | 'owner' | 'budget'
const questions: readonly [Aspect, readonly RegExp[]][] = [
  [
    'approval',
    [
      /^a aprovacao$/u,
      /^quem (?:aprovar?|autorizar?|validar?|assinar?|liberar?)$/u,
      /^quem (?:da|deu) (?:o (?:aval|aceite)|a palavra final)$/u,
      /^quem bateu? o martelo$/u,
    ],
  ],
  [
    'deadline',
    [
      /^(?:o prazo|a entrega|a data(?: limite| de entrega)?)(?: final| previst[oa])?$/u,
      /^quando (?:vence|entrega|precisamos entregar|temos que entregar|a gente precisa entregar)$/u,
      /^ate quando(?: (?:temos|(?:tem que|temos que|precisamos|a gente precisa|da para) entregar))?$/u,
      /^tem data(?: para entregar)?$/u,
    ],
  ],
  [
    'owner',
    [
      /^[oa] responsavel$/u,
      /^quem (?:cuida|cuidar|toca|tocar|fica|ficou)$/u,
      /^(?:quem|pessoa) (?:e|fica|ficou|vai ficar|se torna) (?:[oa] )?(?:pessoa )?responsavel$/u,
      /^quem (?:fica|ficou|vai ficar) com (?:a|essa|esta) parte$/u,
      /^quem (?:e|era) [oa] don[oa] d(?:[ae]|ess[ae]|est[ae]) (?:entrega|tarefa|parte)$/u,
      /^com quem (?:fica|ficou) (?:isso|a responsabilidade)$/u,
    ],
  ],
  [
    'budget',
    [
      /^[oa] (?:orcamento|verba|custo|valor)(?: total| previst[oa]| disponivel| estimad[oa])?$/u,
      /^quanto (?:custa|vai custar|ficou|foi reservado)$/u,
      /^quanto (?:se |podemos |a gente pode |da (?:para|pra) )?gastar$/u,
      /^quanto (?:temos|ha|foi aprovado) de verba$/u,
    ],
  ],
]
const aspectWords: Record<Aspect, readonly string[]> = {
  approval:
    'aprova aprovar aprovação autoriza autorizar aval aceite validação valida validar assinatura assina assinar liberação libera liberar'.split(
      ' ',
    ),
  deadline: ['prazo', 'data limite', 'entrega', 'entregar', 'vencimento', 'vence', 'cronograma'],
  owner: 'responsável responsabilidade encarregado encarregada cuida cuidar dono dona toca'.split(
    ' ',
  ),
  budget: [
    'orçamento',
    'verba',
    'custo',
    'custa',
    'custar',
    'valor',
    'limite de gastos',
    'gasta',
    'gastar',
    'reservado',
  ],
}

export function aspectWordsFor(core: string) {
  const aspect = questions.find(([, shapes]) => shapes.some((shape) => shape.test(core)))?.[0]

  return aspect && aspectWords[aspect]
}
