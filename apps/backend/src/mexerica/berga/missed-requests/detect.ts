/** Only named parts of an explicit request. Any evidence for both parts silences the suggestion. */
const PREFIXES = [
  ['please'],
  ['please,'],
  ['por', 'favor'],
  ['por', 'favor,'],
  ['can', 'you'],
  ['could', 'you'],
  ['would', 'you'],
  ['voce', 'pode'],
  ['pode'],
  ['puedes'],
]
const REQUEST_VERBS = new Set([
  'compare',
  'list',
  'check',
  'show',
  'explain',
  'review',
  'summarize',
  'compare-me',
  'liste',
  'confira',
  'verifique',
  'explique',
  'analise',
  'mostre',
  'resuma',
  'compara',
  'comparar',
  'listar',
  'verificar',
  'mostrar',
  'explicar',
  'enumera',
  'revisa',
  'explica',
])
const JOIN = new Set(['and', 'e', 'y'])
const CHOICE = new Set([...JOIN, 'or', 'ou', 'o'])
const END = new Set(['.', '?', '!'])
const NO_ANSWER = new Set([
  'sorry',
  'unable',
  'later',
  'tomorrow',
  'cancelled',
  'canceled',
  'ignore',
  'depois',
  'amanha',
  'ignorar',
  'luego',
  'manana',
  'perdon',
  'cannot',
  'vou',
  'posso',
  'entregarei',
  'conferirei',
  'responderei',
  'trarei',
  'voltarei',
  'retornarei',
  'entregare',
  'respondere',
  'volvere',
])
const CONTINUATION = [
  'could not',
  'nao consigo',
  'nao sei',
  'no puedo',
  'i will',
  'i ll',
  'let me',
  'still checking',
  'still working',
  'i am checking',
  'i am working',
  'i m checking',
  'i m working',
  'retorno as',
  'estou conferindo',
  'estou checando',
  'estou verificando',
  'estou preparando',
  'estou trabalhando',
  'voy a',
  'estoy revisando',
  'estoy comprobando',
  'estoy trabajando',
]
const TRACKING_VERBS = new Set([
  'created',
  'opened',
  'scheduled',
  'criei',
  'abri',
  'agendei',
  'cree',
  'programe',
])
const WORK = new Set([
  'task',
  'job',
  'reminder',
  'tarefa',
  'trabalho',
  'lembrete',
  'automacao',
  'tarea',
  'trabajo',
  'recordatorio',
])
const ARTICLES = new Set(['a', 'the', 'um', 'uma', 'un', 'una'])

const folded = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const tokens = (text: string) => folded(text).match(/\p{L}+/gu) ?? []
const stem = (word: string) => (word.length >= 4 && word.endsWith('s') ? word.slice(0, -1) : word)

function stripEnding(part: string) {
  const trimmed = part.trim()
  let end = trimmed.length

  while (END.has(trimmed.charAt(end - 1))) end--

  return trimmed.slice(0, end)
}

function requestParts(original: string) {
  const spans = [...original.matchAll(/\S+/gu)]
  const terms = spans.map(([word]) => folded(word))
  const verb = PREFIXES.find((prefix) => prefix.every((word, i) => terms[i] === word))?.length ?? 0

  if (!REQUEST_VERBS.has(terms[verb] ?? '')) return
  const start = verb + 1
  const divider = terms.findIndex((term, index) => index > start && JOIN.has(term))
  const first = spans[start]
  const join = spans[divider]
  const second = spans[divider + 1]

  if (!first || !join || !second) return

  return [
    stripEnding(original.slice(first.index, join.index)),
    stripEnding(original.slice(second.index)),
  ]
}

function isUnresolved(words: readonly string[]) {
  if (
    words.some(
      (word) => NO_ANSWER.has(word) || word.startsWith('desculp') || word.startsWith('cancelad'),
    )
  )
    return true
  const phrase = ` ${words.join(' ')} `

  if (CONTINUATION.some((entry) => phrase.includes(` ${entry} `))) return true

  return words.some((word, index) => {
    if (!TRACKING_VERBS.has(word)) return false
    const next = words[index + 1] ?? ''

    return WORK.has(ARTICLES.has(next) ? (words[index + 2] ?? '') : next)
  })
}

const RELATED = [
  ['price', 'preco', 'precio', 'custo', 'cost', 'costo', 'valor', 'tarifa', 'fee'],
  [
    'penaltie',
    'penalty',
    'multa',
    'sancao',
    'sancion',
    'fine',
    'penalidade',
    'penalizacion',
    'cancelamento',
    'rescisao',
    'termination',
    'cancelacion',
  ],
]
const IGNORE = new Set([
  'the',
  'total',
  'each',
  'all',
  'raw',
  'uma',
  'todo',
  'toda',
  'esse',
  'essa',
  'esta',
  'these',
])

function label(part: string) {
  const words = tokens(part)

  if (!words.length || words.length > 8 || /[,;:.?!]/u.test(part)) return []
  if (words.some((word) => CHOICE.has(word))) return []
  const word = words.map(stem).find((term) => term.length >= 3 && !IGNORE.has(term))

  return word ? (RELATED.find((group) => group.includes(word)) ?? [word]) : []
}

export function missingNamedPart(original: string, replies: readonly string[]): string | undefined {
  if (original.length > 500 || /[\n\r<>]/u.test(original) || !replies.length) return
  const parts = requestParts(original)

  if (!parts) return
  const [left, right] = parts.map(label)

  if (!left?.length || !right?.length || left.some((token) => right.includes(token))) return
  const response = replies.join('\n')
  const words = tokens(response)

  if (response.length < 18 || /[?？]/u.test(response) || isUnresolved(words)) return
  const answered = new Set(words.map(stem))
  const hasLeft = left.some((token) => answered.has(token))
  const hasRight = right.some((token) => answered.has(token))

  return hasLeft === hasRight ? undefined : parts[hasLeft ? 1 : 0]
}
