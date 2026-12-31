import { detailSignals, localAnswers } from './memory-attributes'
import { groupScore, journey } from './memory-question-terms'
import { normalize, terms } from './notebooks/terms'

// A field can be expressed through its value. Evidence for the field alone
// doesn't identify the subject; prefer candidates that also name it.
const calendarWords = new Set([
  ...'segunda terca quarta quinta sexta sabado domingo'
    .split(' ')
    .flatMap((day) => [day, `${day}s`]),
  ...'janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro hoje ontem amanha'.split(
    ' ',
  ),
])
const date =
  /\b(?:hora|dia|semana|ano|mes|manha|tarde|noite|madrugada|sempre|nunca|antes|depois|durante|feriado|prazo|data|diari|semanal|mensal)/u
const clockHours = new Set(
  'um uma duas tres quatro cinco seis sete oito nove dez onze doze'.split(' '),
)
const durations = new Set(
  'duracao tempo instante instantes momento momentos segundo segundos minuto minutos hora horas dia dias semana semanas mes meses ano anos decada decadas desde indefinida indefinido'.split(
    ' ',
  ),
)
const timeOfDay = {
  test(body: string) {
    if (/\b(?:horario|horas?|meio[- ]dia|meia[- ]noite|\d{1,2}(?:h|:\d{2}))/u.test(body))
      return true
    const phrases = body.matchAll(/\b(?:a|as|pelas|das) ([a-z]+|\d{1,2})\b/gu)

    for (const [, value] of phrases)
      if (value && (clockHours.has(value) || /^\d/u.test(value))) return true

    return false
  },
}
const duration = {
  test(body: string) {
    return /\d(?:h|min|s)\b/u.test(body) || body.split(/\W+/u).some((word) => durations.has(word))
  },
}
const fields: [RegExp, { test(body: string): boolean }][] = [
  [/\bramal\b/u, /\b(?:ramal|extensao|interno)\b|\b(?:fone|ligue|disque|numero)\D{0,8}\d{2,6}\b/u],
  [
    /^(?:(?:(?:a|ate|a partir de) )?que horas|em (?:que|qual) horario|qual (?:e )?o horario)\b/u,
    timeOfDay,
  ],
  [
    /\bdia da semana\b/u,
    /\b(?:segunda|terca|quarta|quinta|sexta|sabado|domingo)s?\b|\b(?:dia util|fim de semana)\b/u,
  ],
  [/^(?:quanto tempo|qual (?:e )?a duracao)\b/u, duration],
  [/^onde .*\btrabalha\b/u, /\b(?:trabalh|emprego|empresa|escritorio|atua|profiss)/u],
  [
    /\b(?:mercado de trabalho|inicio (?:da|de) carreira)\b/u,
    /\b(?:trabalh|emprego|empresa|carreira|cargo|funcao|ocupacao|profiss|atu[ae]|fui |como )/u,
  ],
  [
    /\bendereco\b(?! eletronico)/u,
    /\b(?:endereco|rua|avenida|alameda|travessa|rodovia|estrada|praca|cep|logradouro|bairro|av\.|r\.)/u,
  ],
  [/\b(?:idade|quantos anos)\b/u, /\b(?:idade|nasc|anos|meses|aniversari)/u],
  [
    /\b(?:cidade|municipio)\b/u,
    /\b(?:cidade|municipio|mor|resid|nasc|natural de|capital|localizad|sede|em [a-z]+)/u,
  ],
  [/\b(?:mor[oa]|resid[eo])\b/u, /\b(?:mor|resid|viv|endereco|domicilio|mud[eo])/u],
  [/\b(?:nasc|natural de)/u, /\b(?:nasc|natural|aniversari|origem|veio ao mundo|vim ao mundo)/u],
  [
    /\b(?:frequencia|quanto em quanto tempo)\b/u,
    /\b(?:cada|tod[ao]|vez|diari|seman|mensal|quinzen|anual|periodic|frequencia|dias|meses|anos|horas)/u,
  ],
]

// Independent content terms can corroborate an implicit attribute without
// attempting to enumerate possible values or all ways to phrase a reply.
export function fieldEvidence(clean: string, groups: string[][][]) {
  const cues = [
    ...fields.filter(([request]) => request.test(clean)).map(([, signal]) => signal),
    ...detailSignals(clean),
  ]
  const local = localAnswers(clean, groups)
  const action = /^quem (?:pode |deve |vai )?([a-z]{4,}) /u.exec(clean)?.[1]
  const leadership = /^(?:coordena|organiza|lidera|gerencia)r?$/u.test(action ?? '')
  const payer = /^(?:pagar?|pagou|banca)$/u.test(action ?? '')
  const deadline = /\b(?:prazo|vencimento|deadline)\b/u.test(clean)
  const when = clean.startsWith('quando ')
  const clockLimit = /^(?:ate|a partir de) que horas\b/u.test(clean)
  const contact = /\bcom quem (?:trato|falo|posso falar|devo falar)\b/u.test(clean)
  const frequency = /\b(?:frequencia|quanto em quanto tempo)\b/u.test(clean)

  return (body: string, words: string[], overlap: number) => {
    if (
      contact &&
      !/\b(?:responsavel|encarregad|cuida|contat|falo|fala|trata|responde|procure|atende|lidera|coordena)\b/u.test(
        body,
      ) &&
      /\b(?:horario|preco|endereco|calendario|expediente)\b/u.test(body)
    )
      return false
    if (payer && !/\b(?:pag|arc[ao]|banca|custe|por conta|responsavel)/u.test(local(body)))
      return false
    if (
      action &&
      !payer &&
      (leadership || overlap < 2) &&
      !words.some((word) => word.startsWith(action.slice(0, -1))) &&
      !(leadership && /\b(?:coordena|organiza|lider|geren)/u.test(body)) &&
      !/\b(?:responsavel|encarregad|cabe|dono|dona|cuida)/u.test(body)
    )
      return false

    if (deadline && /\b(?:prazo|venc|deadline|cronograma|data|ate)/u.test(body)) return true
    if (
      (when || deadline) &&
      !date.test(body) &&
      !words.some((word) => calendarWords.has(word)) &&
      !/\b\d{1,2}(?:[h:/.-]| horas)|\b\d{4}\b/u.test(body)
    )
      return false

    if (clockLimit && !overlap) return false
    if (!cues.length) return true
    const text = local(body)

    if (
      frequency &&
      /\b(?:duracao|dura|demora|leva)\b/u.test(text) &&
      !/\b(?:cada|todo|toda|por|vez|semanal|mensal|anual)\b/u.test(text)
    )
      return false
    if (
      cues.includes(duration) &&
      /\b(?:a cada|toda semana|todo mes)\b/u.test(text) &&
      !/\b(?:duracao|dura|demora|leva)\b/u.test(text)
    )
      return false
    if (
      cues.includes(timeOfDay) &&
      /\b(?:termina|encerra|fecha|ultima)\b/u.test(clean) &&
      /\b(?:comeca|inicio|inicia|primeira)\b/u.test(text) &&
      !/\b(?:termina|encerra|fecha|ultima|ate)\b/u.test(text)
    )
      return false

    return cues.every((signal) => signal.test(text))
  }
}

export function implicitTerms(query: string, groups: string[][][]) {
  const q = normalize(query)
  const words: string[] = []
  const travel = journey(q)

  // One topic has no second search term to bring its aliases into scope.
  // Keep compound alternatives together and never expand a partial phrase.
  if (groups.length === 1 && groups[0] && groups[0].length > 1)
    for (const option of groups[0]) if (option.length === 1) words.push(...option)
  // The automatic index admits 18 terms. Give the destination and any
  // explicit mode priority over the generic movement verbs at the start.
  if (travel) for (const word of terms(q).reverse()) words.push(...(travel.get(word) ?? []))

  if (/\b(?:cidade|municipio|residencia|mora|moro)\b/u.test(q))
    words.push('moro mora resido reside vivo vive morava residia')
  if (/\b(?:frequencia|quanto em quanto tempo)\b/u.test(q))
    words.push('cada semanal mensal diariamente')
  if (/\b(?:telefone|celular|whatsapp)\b/u.test(q))
    words.push('ramal contato fone celular telefone')
  if (/\b(?:casamento|matrimonio|casar)\b/u.test(q)) words.push('casar casamento bodas casou')
  if (/\b(?:preferencia|prefiro)\b/u.test(q)) words.push('prefiro gosto escolho')

  if (!travel && /\b(?:transporte|conducao)\b/u.test(q)) {
    words.push('transporte condução trajeto deslocamento viajo dirijo caminho pedalo')
    if (/\b(?:trabalho|emprego|firma)\b/u.test(q)) words.push('trabalho emprego firma empresa')
  }
  if (/\b(?:descanso|folga)\b/u.test(q)) words.push('folga folgas férias recesso pausa descanso')
  if (/\b(?:nasceu|nasci|nascimento)\b/u.test(q)) words.push('nasceu nasci natural nascimento')

  return words.join(' ')
}

// Rank only a bounded, authorized window. Do not penalize paraphrases for
// differing in length or let repeated occurrences of one word inflate rank.
export function bestAnswers<T extends { matchedBy: string }>(
  groups: string[][][],
  rows: T[],
  text: (row: T) => string,
) {
  if (!groups.length || rows.length < 2) return rows
  const scored = rows.map((row) => {
    const words = new Set(terms(text(row)))
    const score = groupScore(groups, words)

    return { row, score: score + (row.matchedBy === 'text' ? 0 : 1) }
  })
  const best = Math.max(...scored.map((item) => item.score))

  const answers = scored.filter((item) => item.score === best).map((item) => item.row)

  return best === 0 ? answers.slice(0, 1) : answers
}
