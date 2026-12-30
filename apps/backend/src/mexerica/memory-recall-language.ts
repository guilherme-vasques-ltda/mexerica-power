type Aspect = 'approval' | 'deadline' | 'owner' | 'budget'
export const UNRESOLVED_RECALL_SUBJECT = 'unresolved'

const questions: readonly [Aspect, readonly RegExp[]][] = [
  [
    'approval',
    [
      /^a aprovacao$/u,
      /^quem (?:aprovar?|autorizar?|validar?|assinar?|liberar?)$/u,
      /^quem da o (?:aval|aceite)$/u,
    ],
  ],
  [
    'deadline',
    [
      /^(?:o prazo|a entrega|a data(?: limite| de entrega)?)(?: final| previst[oa])?$/u,
      /^quando (?:vence|entrega|precisamos entregar|temos que entregar|a gente precisa entregar)$/u,
      /^ate quando(?: (?:temos|tem que entregar|da para entregar))?$/u,
      /^tem data(?: para entregar)?$/u,
    ],
  ],
  [
    'owner',
    [
      /^[oa] responsavel$/u,
      /^quem (?:cuida|cuidar|fica|ficou)$/u,
      /^(?:quem|pessoa) (?:e|fica|ficou|vai ficar|se torna) (?:[oa] )?(?:pessoa )?responsavel$/u,
      /^com quem (?:fica|ficou) (?:isso|a responsabilidade)$/u,
    ],
  ],
  [
    'budget',
    [
      /^[oa] (?:orcamento|verba|custo|valor)(?: total| previst[oa]| disponivel| estimad[oa])?$/u,
      /^quanto (?:custa|vai custar|ficou|foi reservado)$/u,
      /^quanto (?:se |podemos |da para )?gastar$/u,
      /^quanto (?:temos|ha|foi aprovado) de verba$/u,
    ],
  ],
]
const aspectWords: Record<Aspect, readonly string[]> = {
  approval: [
    'aprova',
    'aprovação',
    'autoriza',
    'aval',
    'aceite',
    'validação',
    'assinatura',
    'liberação',
  ],
  deadline: ['prazo', 'data limite', 'entrega', 'vencimento', 'cronograma'],
  owner: ['responsável', 'responsabilidade', 'encarregado', 'encarregada', 'cuida'],
  budget: ['orçamento', 'verba', 'custo', 'valor', 'limite de gastos'],
}

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const questionWithNoPreamble = (question: string) =>
  fold(question)
    .trim()
    .replace(/^(?:ta|certo|entao|beleza|ok),[ \t]*/u, '')
    .replace(/^(?:e[ ,]+|por favor,? )/u, '')
    .replace(/^me (?:diga|informe|conte) /u, '')
    .replace(/^(?:pode (?:me )?dizer|voce sabe|quero saber) /u, '')
const questionBody = (question: string) =>
  questionWithNoPreamble(question)
    .replace(/\?$/u, '')
    .replace(/(?:,? (?:por favor|mesmo))$/u, '')
    .trim()
const masculineReference = / (?:esse|este|desse|deste|nesse|neste) (cliente|projeto)$/u
const feminineReference = / (?:essa|esta|dessa|desta|nessa|nesta) (campanha)$/u

export function followUpSubjectKind(question: string): string | undefined {
  const text = questionBody(question)

  return masculineReference.exec(text)?.[1] ?? feminineReference.exec(text)?.[1]
}

export function recallFollowUpWords(question: string): readonly string[] | undefined {
  const core = questionBody(question)
    .replace(/ (?:por isso|para isso|pra isso|disso|isso|dele|dela|nele|nela)$/u, '')
    .replace(masculineReference, '')
    .replace(feminineReference, '')
    .replace(/^qual (?:(?:e|era) )?/u, '')
    .replace(/^de quanto e /u, '')
    .replace(/^quem e que /u, 'quem ')
    .replace(/^quem (?:pode|deve|vai|precisa de|precisa) /u, 'quem ')
    .trim()
  const aspect = questions.find(([, shapes]) => shapes.some((shape) => shape.test(core)))?.[0]

  return aspect && aspectWords[aspect]
}

export const isRecallInquiry = (text: string): boolean => {
  const core = questionWithNoPreamble(text)

  return (
    /^(?:quem|qual|quanto|quando|ate quando)\b/u.test(core) ||
    /^[oa] (?:prazo|data|responsavel|verba|orcamento|valor)\b/u.test(core)
  )
}

const label =
  /(?<![\p{L}\p{M}\p{N}_])(cliente|projeto|campanha)(s?)(?![\p{L}\p{M}\p{N}_])(?:[ \t]*:[ \t]*|[ \t]+)/giu
const word = /^[\p{L}\p{M}\p{N}]+(?:[-’'][\p{L}\p{M}\p{N}]+)*/u
const named = /^[\p{Lu}\p{Lt}]/u
const connector = /^(?:da|das|de|do|dos)$/u
const nameTail = /^[,.;:!?)\]\n\r]/u
const boundaryVerbs = new Set(
  'é era são está estão tem teve será vai fica ficou precisa requer aprova autorizou autoriza pediu entrega'.split(
    ' ',
  ),
)
const disallowedOwnerWords = new Set(
  'nao nem exceto ignore esqueca segundo disse dizem falou falaram comentou pediu escreveu relatou encaminhei recebi repasse troque troca mudamos substitua'.split(
    ' ',
  ),
)
const changesOfSubject = [
  /\b(?:esqueca|esquece|ou melhor|quer dizer|corrigindo|correcao)\b/u,
  /\b(?:trocamos|mudamos|mudou) (?:de assunto|o assunto|a pauta)\b/u,
  /\b(?:agora|na verdade) (?:e outr[oa]|passamos|vamos (?:falar|tratar))\b/u,
  /\bsubstitui(?:d[ao]|mos|u)\b/u,
  /\b(?:outr[oa]|nov[oa]) (?:campanha|cliente|projeto)\b/u,
]
const quoted = /["“”«»`>\n\r\p{Cf}]|(?:^|\s)['‘]/u

function endsName(tail: string) {
  if (/^[ \t]+(?:e|ou|versus|vs\.?)[ \t]+/iu.test(tail)) return false
  if (/^[ \t]*[-–—/&+|]|^,[ \t]+[\p{Lu}\p{Lt}]|^[.:][\p{L}\p{M}\p{N}]/u.test(tail)) return false
  const next = tail.replace(/^[ \t]+/u, '')

  return !next || nameTail.test(next) || boundaryVerbs.has(word.exec(next)?.[0] ?? '')
}

function nameAfter(text: string) {
  const parts: string[] = []
  let remaining = text

  for (let index = 0; index < 10; index++) {
    const next = remaining.replace(/^[ \t]+/u, '')
    const found = word.exec(next)?.[0]

    if (!found) break
    const tail = next.slice(found.length)
    const joined = parts.length > 0 && connector.test(found) && named.test(tail.trimStart())
    const number = parts.length > 0 && /^\d{1,6}$/u.test(found)

    if (!named.test(found) && !joined && !number) break
    parts.push(found)
    remaining = tail
  }
  const name = parts.join(' ')

  if (name && name.length <= 90 && parts.length <= 8 && endsName(remaining)) return name
}

/** A full, typed name. Reject lists, split references and more than one distinct entity. */
export function namedRecallSubject(value: string): string | undefined {
  const text = value.normalize('NFC')
  const normalized = fold(text)
  const changed = changesOfSubject.some((pattern) => pattern.test(normalized))
  let subject: string | undefined

  for (const match of text.matchAll(label)) {
    const [, kind, plural] = match
    const rest = text.slice(match.index + match[0].length)

    if (!kind || plural || changed) return UNRESOLVED_RECALL_SUBJECT
    const name = nameAfter(rest)

    if (!name) return subject || named.test(rest) ? UNRESOLVED_RECALL_SUBJECT : undefined
    const key = `${kind.toLowerCase()} ${name.toLowerCase()}`

    if (subject && key !== subject) return UNRESOLVED_RECALL_SUBJECT
    subject = key
  }

  return subject
}

export function subjectFromTurn(text: string): string | undefined {
  const normalized = fold(text)
  const words = normalized.match(/\p{L}+/gu) ?? []

  if (
    quoted.test(text) ||
    words.some((word) => disallowedOwnerWords.has(word)) ||
    /\b(?:em vez d[aoe]|de acordo com)\b/u.test(normalized) ||
    /^(?:obrigad[oa]|valeu|ok|beleza)\b/u.test(normalized)
  )
    return
  const subject = namedRecallSubject(text)

  return subject && /[.!?;][ \t]+\S/u.test(text) ? UNRESOLVED_RECALL_SUBJECT : subject
}
