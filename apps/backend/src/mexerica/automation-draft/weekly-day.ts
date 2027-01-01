// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
const weekdays = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado']
const weekday = `\\b(${weekdays.join('|')})(?:-feira)?\\b`
const clock = '\\ba(?:s)?\\s+(?:[01]?\\d|2[0-3])(?:h(?:[0-5]\\d)?|:[0-5]\\d)\\b'
const weekdayMentions = new RegExp(weekday, 'g')
const clockMentions = new RegExp(clock, 'g')
const recurrence = new RegExp(
  `^(?:[a-z]+(?:ar|er|ir)\\b[^,?:"“”‘’'«»]*?\\s+)?tod[ao]\\s+${weekday}\\s+${clock}$`,
)
const unclearDirective =
  /\b(?:nao|nunca|evitar|deixar de|se|caso|quando|ou|talvez|quinzenal\w*|alternad\w*|preferir)\b/
const scheduleException =
  /\b(?:exceto|salvo|excetuar|menos|excecao|feriados?|quinzenal\w*|alternad\w*|a cada|de \w+ em \w+ dias)\b/

export function explicitWeeklyDayInBrazilianPortuguese(goal: string) {
  const normalized = goal.trim().normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  // Only use a single recurring weekday with a clock time at the end of the first directive.
  const [first, ...rest] = normalized.split(/[.!\n]/)
  const directive = first?.trim() ?? ''
  const suffix = rest.map((sentence) => sentence.trim()).filter(Boolean)

  // A second schedule or a correction can change the intended weekdays.
  if (
    suffix.length > 1 ||
    (suffix[0] &&
      (!/^(?:avisar|notificar|alertar) (?:so |apenas )?se [a-z ]+$/.test(suffix[0]) ||
        /\b(?:dias?|semanas?|mes|meses|tambem|horas?|corrigindo|todos?|todas?)\b/.test(suffix[0])))
  )
    return undefined

  if (
    unclearDirective.test(directive) ||
    /\b(?:entre|ate|antes|depois|apos|a partir|vez|cada)\b/.test(directive) ||
    scheduleException.test(normalized) ||
    [...normalized.matchAll(weekdayMentions)].length !== 1 ||
    [...normalized.matchAll(clockMentions)].length !== 1
  )
    return undefined

  const weekdayName = directive.match(recurrence)?.[1]

  return weekdayName ? weekdays.indexOf(weekdayName) : undefined
}
