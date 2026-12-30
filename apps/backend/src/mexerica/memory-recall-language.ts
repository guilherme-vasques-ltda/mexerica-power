type Aspect = 'approval' | 'deadline' | 'owner' | 'budget'
export const UNRESOLVED_RECALL_SUBJECT = 'unresolved'

const questions: readonly [Aspect, RegExp][] = [
  [
    'approval',
    /^(?:(?:e )?a aprovacao|quem (?:e que )?(?:(?:pode|deve|vai|precisa(?: de)?) )?(?:aprova(?:r)?|autoriza(?:r)?|valida(?:r)?|assina(?:r)?|libera(?:r)?|da o (?:aval|aceite)))$/u,
  ],
  [
    'deadline',
    /^(?:(?:qual (?:(?:e|era) )?|e )?(?:o prazo|a data(?: limite| de entrega)?|a entrega)(?: final| previsto| prevista)?|quando (?:vence|entrega|(?:precisamos|temos que|a gente precisa) entregar)|ate quando(?: (?:temos|tem que entregar|da para entregar))?|tem data(?: para entregar)?)$/u,
  ],
  [
    'owner',
    /^(?:(?:quem|qual pessoa) (?:e|fica|ficou|vai ficar|se torna) (?:o |a )?(?:pessoa )?responsavel|quem (?:cuida|vai cuidar|fica|ficou)|com quem (?:fica|ficou) (?:isso|a responsabilidade)|(?:e )?(?:o|a) responsavel)$/u,
  ],
  [
    'budget',
    /^(?:(?:qual (?:(?:e|era) )?|de quanto e |e )?(?:(?:o|a) (?:orcamento|verba|custo|valor))(?: total| previsto| prevista| disponivel| estimado| estimada)?|quanto (?:custa|vai custar|ficou|(?:se |podemos |da para )?gastar|(?:temos|ha|foi aprovado) de verba|foi reservado))$/u,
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

export function recallFollowUpWords(question: string): readonly string[] | undefined {
  const text = question.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
  const core = text
    .replace(/^(?:ta|certo|entao|beleza|ok),[ \t]*/u, '')
    .replace(/^(?:e[ ,]+|por favor,? )/u, '')
    .replace(/^(?:me (?:diga|informe|conte)|pode (?:me )?dizer|voce sabe|quero saber) /u, '')
    .replace(/\?$/u, '')
    .replace(/(?:,? (?:por favor|mesmo))$/u, '')
    .replace(
      / (?:por isso|para isso|pra isso|disso|isso|dele|dela|nele|nela|desse (?:cliente|projeto)|dessa campanha)$/u,
      '',
    )
  const aspect = questions.find(([, shape]) => shape.test(core.trim()))?.[0]

  return aspect && aspectWords[aspect]
}

const label =
  /(?<![\p{L}\p{M}\p{N}_])(cliente|projeto|campanha)(s?)(?![\p{L}\p{M}\p{N}_])(?:[ \t]*:[ \t]*|[ \t]+)/giu
const word = /^[\p{L}\p{M}\p{N}]+(?:[-’'][\p{L}\p{M}\p{N}]+)*/u
const named = /^[\p{Lu}\p{Lt}]/u
const connector = /^(?:da|das|de|do|dos)$/u
const coordinated =
  /^(?:[ \t]+(?:[Ee]|[Oo]u|versus|vs\.?)[ \t]+|[ \t]*[-–—/&+|]|,[ \t]+(?=[\p{Lu}\p{Lt}]))/u
const joinedPunctuation = /^[.:][\p{L}\p{M}\p{N}]/u
const nameBoundary =
  /^(?:[ \t]*(?:$|[,.;:!?)\]\n\r])|[ \t]+(?:é|era|são|está|estão|tem|teve|será|vai|fica|ficou|precisa|requer|aprova|autorizou|autoriza|pediu|entrega)(?![\p{L}\p{M}\p{N}_]))/u
const negationOrReport =
  /(?:\b(?:nao|nem|exceto|ignore|esqueca|segundo|disse|dizem|falou|falaram|comentou|pediu|escreveu|relatou|encaminhei|recebi|repasse|troque|troca|mudamos|substitua)\b|\bem vez d[aoe]\b|\bde acordo com\b)/u
const subjectShift =
  /\b(?:esquec[ea]|ou melhor|quer dizer|corrigindo|correcao|(?:trocamos|mudamos|mudou) (?:de assunto|o assunto|a pauta)|(?:agora|na verdade) (?:e outr[oa]|passamos|vamos (?:falar|tratar))|substitu[íi](?:d[ao]|mos|u)|(?:outr[oa]|nov[oa]) (?:campanha|cliente|projeto))\b/iu
const quoted = /["“”«»`>\n\r\p{Cf}]|(?:^|\s)['‘]/u
const inquiry =
  /^(?:e[ ,]+)?(?:(?:me (?:diga|informe|conte)|pode (?:me )?dizer|voc[eê] sabe|quero saber) )?(?:quem|qual|quanto|quando|at[eé] quando|[oa] (?:prazo|data|respons[aá]vel|verba|orçamento|valor))\b/iu

export const isRecallInquiry = (text: string): boolean => inquiry.test(text.trim())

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

  if (
    !name ||
    name.length > 90 ||
    parts.length > 8 ||
    coordinated.test(remaining) ||
    joinedPunctuation.test(remaining) ||
    !nameBoundary.test(remaining)
  )
    return

  return name
}

/** A full, typed name. Reject lists, split references and more than one distinct entity. */
export function namedRecallSubject(value: string): string | undefined {
  const text = value.normalize('NFC')
  const changed = subjectShift.test(text.normalize('NFD').replace(/\p{M}/gu, ''))
  let subject: string | undefined

  for (const match of text.matchAll(label)) {
    const kind = match[1]!.toLowerCase()
    const rest = text.slice(match.index + match[0].length)

    if (match[2] || changed) return UNRESOLVED_RECALL_SUBJECT
    const name = nameAfter(rest)

    if (!name) return subject || named.test(rest) ? UNRESOLVED_RECALL_SUBJECT : undefined
    const key = `${kind} ${name.toLowerCase()}`

    if (subject && key !== subject) return UNRESOLVED_RECALL_SUBJECT
    subject = key
  }

  return subject
}

export function subjectFromTurn(text: string): string | undefined {
  const normalized = text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

  if (
    quoted.test(text) ||
    negationOrReport.test(normalized) ||
    /^(?:obrigad[oa]|valeu|ok|beleza)\b/u.test(normalized)
  )
    return

  const subject = namedRecallSubject(text)

  return subject && /[.!?;][ \t]+\S/u.test(text) ? UNRESOLVED_RECALL_SUBJECT : subject
}
