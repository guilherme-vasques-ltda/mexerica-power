/** Only named parts of an explicit request. Any evidence for both parts silences the suggestion. */
const REQUEST =
  /^(?:please,?\s+|por favor,?\s+|(?:can|could|would) you\s+|(?:voc[eê] )?pode\s+|puedes\s+)?(?:compare|list|check|show|explain|review|summarize|compare-me|liste|confira|verifique|explique|analise|mostre|resuma|compara|comparar|listar|verificar|mostrar|explicar|enumera|revisa|explica)\s+(.+?)\s+(?:and|e|y)\s+(.+)$/iu
const ANOTHER_PART = /\b(?:and|or|e|ou|y|o)\b|[,;:.?!]/iu
const NON_ANSWER =
  /\b(?:sorry|unable|later|tomorrow|cancell?ed|ignore|desculp\w*|depois|amanha|cancelad\w*|ignorar|luego|manana|perdon)\b|\b(?:cannot|could not|nao consigo|nao sei|no puedo)\b/iu
const ONGOING = [
  /\b(?:i will|i['’]ll|let me|still (?:checking|working)|i(?: am|['’]m) (?:checking|working)|(?:created|opened|scheduled) (?:a |the )?(?:task|job|reminder))\b/u,
  /\b(?:vou|posso|entregarei|conferirei|responderei|trarei|voltarei|retornarei|retorno as|estou (?:conferindo|checando|verificando|preparando|trabalhando)|(?:criei|abri|agendei) (?:um |uma )?(?:tarefa|trabalho|lembrete|automacao))\b/u,
  /\b(?:voy a|entregare|respondere|volvere|estoy (?:revisando|comprobando|trabajando)|(?:cree|abri|programe) (?:un |una )?(?:tarea|trabajo|recordatorio))\b/u,
]

const folded = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const words = (text: string) =>
  (folded(text).match(/\p{L}+/gu) ?? []).map((word) =>
    word.length >= 4 ? word.replace(/s$/u, '') : word,
  )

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
  const word = words(part).find((token) => token.length >= 3 && !IGNORE.has(token))

  return word ? (RELATED.find((group) => group.includes(word)) ?? [word]) : []
}

export function missingNamedPart(original: string, replies: readonly string[]): string | undefined {
  if (original.length > 500 || /[\n\r<>]/u.test(original) || !replies.length) return
  const request = REQUEST.exec(original.trim())

  if (!request) return
  const parts = request.slice(1).map((part) => part.trim().replace(/[.?!]+$/u, ''))

  if (parts.some((part) => !part || ANOTHER_PART.test(part) || words(part).length > 8)) return
  const [left, right] = parts.map(label)

  if (!left?.length || !right?.length || left.some((token) => right.includes(token))) return
  const response = replies.join('\n')

  const plain = folded(response)

  if (
    response.length < 18 ||
    NON_ANSWER.test(plain) ||
    ONGOING.some((pattern) => pattern.test(plain)) ||
    /[?？]/u.test(response)
  )
    return
  const answered = new Set(words(response))
  const hasLeft = left.some((token) => answered.has(token))
  const hasRight = right.some((token) => answered.has(token))

  return hasLeft === hasRight ? undefined : parts[hasLeft ? 1 : 0]
}
