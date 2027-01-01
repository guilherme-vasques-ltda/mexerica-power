// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
const PREFIX = [
  'me avise quando ',
  'avise-me quando ',
  'avise quando ',
  'me diga quando ',
  'let me know when ',
  'tell me when ',
  'avísame cuando ',
  'avisame cuando ',
  'préviens-moi quand ',
  'prévenez-moi quand ',
  'sag mir, wenn ',
  'avisami quando ',
  'powiadom mnie, gdy ',
  'сообщи мне, когда ',
  'повідом мені, коли ',
  'beri tahu saya saat ',
  'บอกฉันเมื่อ',
  'मुझे बताओ जब ',
  'আমাকে জানাও যখন ',
  'مجھے بتائیں جب ',
  'eikuaauka chéve ',
]
const SUFFIX = ['ときに知らせて', '되면 알려줘', '时告诉我', '時告訴我']
const STOP = /^(?:pare de vigiar|stop watching)[.!?]?$/iu

export const stopWords = (text: string) => STOP.test(text.trim())

export function conditionOf(text: string) {
  const given = text.trim().replace(/[.!?。！？]$/u, '')
  const words = given.toLowerCase()
  const from = PREFIX.find((entry) => words.startsWith(entry))
  const until = SUFFIX.find((entry) => words.endsWith(entry))

  if (from) return given.slice(from.length).trim().slice(0, 400)
  if (until) return given.slice(0, -until.length).trim().slice(0, 400)
}

const textKey = (value: string) =>
  value.trim().normalize('NFKC').replace(/[.!]$/u, '').toLowerCase()

const FILE_EXPORTED =
  /^[\p{L}\p{N}][\p{L}\p{N} _-]{0,79}\.[a-z0-9]{1,8} (foi exportad[oa] com sucesso|was exported successfully)$/u
const REPORTED_STATUS =
  /(?:^|[\s_-])(?:não|se|talvez|exemplo|erro|falha|not|if|maybe|example|error|failure)(?=[\s_.-]|$)/u

export function localEvidence(condition: string, fresh: readonly string[]) {
  const literal = /^(?:(?:aparecer|it shows|you see) )?[“"‘'«„「『]([^”"“’'»」』]+)[”"“’'»」』]$/iu
    .exec(condition)?.[1]
    ?.trim()
  const status = new Set<string>()

  if (literal) {
    if (fresh.includes(literal)) return 'found' as const

    return 'wait' as const
  }
  const words = textKey(condition)
  const exportInPortuguese = /^(?:a )?exportação terminar$/u.test(words)
  const exportInEnglish = /^(?:the )?export finishes$/u.test(words)

  if (exportInPortuguese) status.add('exportação concluída')
  if (exportInEnglish) status.add('export complete')
  const batch = /^(?:o )?lote (\d{1,8}) terminar$/u.exec(words)?.[1]

  if (batch) {
    status.add(`lote ${batch} concluído`)
    status.add(`lote ${batch} pronto`)
  }
  if (fresh.some((line) => status.has(textKey(line)))) return 'found' as const
  const only = fresh.length === 1 && fresh[0] ? textKey(fresh[0]) : ''

  if (
    (exportInPortuguese || exportInEnglish) &&
    FILE_EXPORTED.test(only) &&
    !REPORTED_STATUS.test(only)
  )
    return 'found' as const
  if (fresh.every((line) => !/\p{L}{3}/u.test(line) || /^(?:\d+%|tempo:|time:)/iu.test(line)))
    return 'wait' as const

  return 'uncertain' as const
}
