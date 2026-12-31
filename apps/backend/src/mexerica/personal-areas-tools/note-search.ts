// Queries for the private chat only. The Notes app keeps its literal search.
import { escapeRegExp } from '@/lib/identity/shared'

import { PREVIEW_LENGTH } from '../personal-notes/model'

const variants: Record<string, string> = {
  a: 'aáàâãä',
  e: 'eéèêë',
  i: 'iíìîï',
  o: 'oóòôõö',
  u: 'uúùûü',
  c: 'cç',
  n: 'nñ',
}
const word = /[\p{L}\p{M}\p{N}_]/u
const fold = (text: string) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')

function pattern(text: string) {
  const chars = Array.from(text.normalize('NFC'))
  const source = chars
    .map((ch) => {
      const alternatives = variants[fold(ch)]

      return alternatives ? `[${alternatives}][\u0300-\u036f]?` : escapeRegExp(ch)
    })
    .join('')
  const left = word.test(chars[0] ?? '') ? '(?<![\\p{L}\\p{M}\\p{N}_])' : ''
  const right = word.test(chars.at(-1) ?? '') ? '(?![\\p{L}\\p{M}\\p{N}_])' : ''

  return new RegExp(left + source + right, 'iu')
}

const filler = new Set(
  'qual quais quem onde quando como que o a os as um uma e foi esta da das de do dos na nas no nos em ao para por sobre meu minha'.split(
    ' ',
  ),
)
const aspect = new Set(
  'prazo data entrega valor custo orcamento verba responsavel aprova aprovou assina assinou'.split(
    ' ',
  ),
)

// Bun can serialize accented regex literals as Unicode escapes unsupported by MongoDB.
const duration = String.raw`\d{1,4} (?:dias?|horas?|semanas?|m[\xEAe]s|meses)`
const deadline = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(?:prazo|${duration})(?![\p{L}\p{N}])`,
  'iu',
)

/** Keep adjacent names together. Never interpret user input as a regex or drop a negation. */
export function notePatterns(query: string) {
  if (!query) return []
  const quoted = /^(?:"([^"]+)"|“([^”]+)”)$/u.exec(query)

  if (quoted) return [pattern(query.slice(1, -1))]
  if (!/^[\p{L}\p{M} ]+\??$/u.test(query)) return [pattern(query)]
  const raw = query.replace(/\?$/u, '').trim().split(/ +/u)

  if (raw.length > 12) return [pattern(query.replace(/\?$/u, '') || query)]
  const groups: string[] = []
  let name: string[] = []
  const flush = () => {
    if (name.length) groups.push(name.join(' '))
    name = []
  }

  // In questions the verb may precede the subject. Keep both, but allow either order.
  const question = query.endsWith('?') || /^(?:qual|como|quando|quem|onde) /iu.test(query)

  if (
    question &&
    /^(?:como|onde|quando)$/iu.test(raw[0] ?? '') &&
    /^(?:deve|devem|posso|podemos|vamos)$/iu.test(raw[1] ?? '') &&
    /(?:ar|er|ir)$/iu.test(raw[2] ?? '')
  ) {
    groups.push(raw.slice(1, 3).join(' '))
    raw.splice(0, 3)
  }

  for (const part of raw) {
    const token = fold(part)

    if ((filler.has(token) && !/^[A-Z]$/u.test(part)) || aspect.has(token)) {
      flush()
      if (aspect.has(token)) groups.push(part)
    } else name.push(part)
  }
  flush()

  if (!groups.length) return [pattern(query)]

  // In a deadline question, a concrete duration may carry the answer without naming the field.
  return [...new Set(groups)].map((part) =>
    question && groups.length > 1 && fold(part) === 'prazo' ? deadline : pattern(part),
  )
}

/** Frame the matching text in the original string, without splitting a surrogate pair. */
export function noteExcerpt(body: string, patterns: RegExp[], title = '', category = '') {
  const missing = patterns.filter((re) => !re.test(title) && !re.test(category))
  const matches = (missing.length ? missing : patterns).flatMap((re) => {
    const match = re.exec(body)

    return match ? [match] : []
  })
  const chars = Array.from(body)

  if (chars.length <= PREVIEW_LENGTH) return { preview: body }
  const around = (offset: number, width: number, budget: number) => {
    const start = Math.max(
      0,
      Math.min(chars.length - budget, offset - Math.max(0, Math.floor((budget - width) / 2))),
    )

    return chars.slice(start, start + budget).join('')
  }
  const ordered = matches.toSorted((a, b) => a.index - b.index)
  const first = ordered[0]
  const last = ordered.at(-1)

  // A title-only match on a long note often puts the decision at the end.
  // Keep the opening for context and mark the gap without increasing the budget.
  if (!first && patterns.length && !missing.length) {
    const head = Math.floor((PREVIEW_LENGTH - 3) / 2)
    const tail = PREVIEW_LENGTH - head - 3
    const preview = chars.slice(0, head).join('') + ' … ' + chars.slice(-tail).join('')

    return { preview, clipped: true }
  }
  if (!first || !last) return { preview: around(0, 0, PREVIEW_LENGTH), clipped: true }
  const start = Array.from(body.slice(0, first.index)).length
  const width = Array.from(body.slice(first.index, last.index + last[0].length)).length

  if (width <= PREVIEW_LENGTH)
    return { preview: around(start, width, PREVIEW_LENGTH), clipped: true }
  // Distant terms must not look like a single statement.
  const firstSize = Array.from(first[0]).length
  const lastSize = Array.from(last[0]).length
  const extra = Math.max(0, PREVIEW_LENGTH - 3 - firstSize - lastSize)
  const left = Math.min(PREVIEW_LENGTH - 3, firstSize + Math.floor(extra / 2))
  const head = around(start, firstSize, left)
  const tail = around(start + width - lastSize, lastSize, PREVIEW_LENGTH - 3 - left)

  return { preview: `${head} … ${tail}`, clipped: true }
}
