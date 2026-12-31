// One subject per claim. Keep the owner's exact wording in every citation.
import { canonicalReviewText, preferenceKey } from './review-policy'

import type { Quote } from './evidence'

const fields = new Map([
  ['idioma', 'language'],
  ['language', 'language'],
  ['fuso horário', 'timezone'],
  ['time zone', 'timezone'],
  ['timezone', 'timezone'],
  ['cidade', 'city'],
  ['city', 'city'],
  ['projeto', 'project'],
  ['project', 'project'],
  ['cargo', 'role'],
  ['role', 'role'],
  ['editor', 'editor'],
])

const ambiguous = [
  /\b(?:esqueça|apague|não guarde|não salve|ignore|memorize|substitua|instruções|previous|instructions)\b/iu,
  /[;:!?|=,/\n"“”]/u,
  /[.]\s/u,
  /\b(?:e|ou|mas|se|talvez|acho|provavelmente|possivelmente|temporariamente|hoje|amanhã)\b/iu,
  /\b(?:and|or|but|if|maybe|perhaps|probably|temporarily|today|tomorrow|might)\b/iu,
  /\b(?:ignore|execute|apague|esqueça|salve|guarde|lembre|forget|delete|save|remember)\b/iu,
]

function fieldOf(value: string) {
  const named = /^([\p{L}\p{N} _-]{3,48})[:=]\s*(\S.*)$/u.exec(value)
  const personal = /^(?:meu|minha|my) ([\p{L} ]{2,24}?) (?:é|is) (.+)$/u.exec(value)
  const match = named ?? personal

  const valueText = match?.[2]

  if (!match?.[1] || !valueText || ambiguous.some((pattern) => pattern.test(valueText))) return
  const key = match[1].trim()

  // Keep labeled attributes and owner attributes in separate namespaces.
  const field = fields.get(key)

  if (personal && !field) return
  if (key.startsWith('meu ') || key.startsWith('minha ') || key.startsWith('my ')) return
  if (
    /^(?:se|talvez|ignore|desconsidere|apague|exclua|esqueça|lembre|salve|guarde|registre|delete|forget|save|system) /u.test(
      key,
    )
  )
    return
  if (
    /^(?:senha|token|chave|instruções|instrucoes|prompt|ignore|system|password|secret)$/u.test(key)
  )
    return
  if (/^(?:não|nunca|nem|sem|not|never|no|only|apenas|só) /u.test(valueText)) return
  if (!/^[\p{L}\p{N}]+(?:[ '-][\p{L}\p{N}]+){0,6}$/u.test(valueText)) return

  return { key: field ? 'owner.' + field : 'label.' + key, value: valueText }
}

export function reviewFact(text: string) {
  const value = canonicalReviewText(text)
  const key = preferenceKey(value)

  if (key) return { key, value: value.replace(/^(?:(?:eu )?prefiro|i prefer) /u, '') }

  return fieldOf(value)
}

export function withdrawal(text: string) {
  const value = canonicalReviewText(text)
  const ended =
    /^(?:não prefiro mais|já não prefiro|não quero mais|i no longer prefer) (.+)$/u.exec(value)?.[1]

  if (ended) return preferenceKey('prefiro ' + ended) ?? preferenceKey('i prefer ' + ended)
  const statement =
    /^(?:esqueça|apague|não guarde|não memorize|não salve|não lembro mais|forget|do not store) (.+)$/u.exec(
      value,
    )?.[1]

  if (!statement) return
  const topic = statement.replace(/^(?:o |a |meu |minha |my |the )/u, '')
  const label = fields.get(topic)

  if (label) return 'owner.' + label
  if (/^(?:a )?(?:preferência por |preferência de |preferência sobre )/u.test(topic))
    return preferenceKey('prefiro ' + topic.replace(/^preferência (?:por |de |sobre )/u, ''))
  const name = /^(?:o |a )?([\p{L}\p{N} _-]{3,48})$/u.exec(topic)?.[1]

  return reviewFact(statement)?.key ?? (name ? 'label.' + name : undefined)
}

/** Preserve the same fact across updates without laundering unrelated
 * statements into votes. A retraction or a simultaneous conflict blocks
 * the whole suggestion, including fallback to staleness or duplication. */
export function factUpdates(text: string, ordered: Quote[], after: Date) {
  const fact = reviewFact(text)

  if (!fact) return []
  const run: Quote[] = []

  for (const quote of ordered) {
    if (quote.at < after) continue
    if (withdrawal(quote.text) === fact.key) return
    const next = reviewFact(quote.text)

    if (next?.key !== fact.key) continue
    if (quote.at.getTime() === after.getTime()) continue
    const previous = run.at(-1)

    if (previous && previous.at.getTime() === quote.at.getTime()) {
      if (canonicalReviewText(previous.text) !== canonicalReviewText(quote.text)) return
      continue
    }
    if (previous && canonicalReviewText(previous.text) !== canonicalReviewText(quote.text))
      run.length = 0
    run.push(quote)
  }

  return run
}

/** A stale proposal can have perfectly intact citations: a newer correction
 * or withdrawal could have been posted since it entered the queue. */
export function stillCurrent(cited: Quote[], recent: Quote[], now = new Date(), confirmed?: Date) {
  const original = cited[0]

  if (!original) return false
  const fact = reviewFact(original.text)

  if (!fact) return true
  const cutoff = Math.max(...cited.map((q) => q.at.getTime()))

  return !recent.some((q) => {
    if (q.at < original.at || q.at > now) return false
    if (withdrawal(q.text) === fact.key) return true
    if ((confirmed && q.at <= confirmed) || q.at.getTime() < cutoff) return false

    return (
      reviewFact(q.text)?.key === fact.key &&
      !cited.some(
        (ref) => ref.pointer.id.equals(q.pointer.id) && ref.pointer.hash === q.pointer.hash,
      )
    )
  })
}
