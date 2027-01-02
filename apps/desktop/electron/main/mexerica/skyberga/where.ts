// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// "Onde está Salvar?", "circle Save": which words to look for in the window, and where they are.
import type { OcrLabel } from './label-match.ts'

export type WhereRequest = {
  /** Folded, without the article or "button". */
  query: string
  circle: boolean
  /** "Mostra…" and "show me…" ask for many other things, so only a whole label answers them. */
  whole: boolean
}

const CIRCLE = ['circula ', 'circule ', 'circular ', 'circle ']
const POINT = [
  'mostra onde clico para ',
  'mostre onde clico para ',
  'mostra onde clico pra ',
  'mostre onde clico pra ',
  'mostra onde clico em ',
  'mostre onde clico em ',
  'mostra onde esta ',
  'mostra onde fica ',
  'mostre onde esta ',
  'mostre onde fica ',
  'me mostra onde esta ',
  'me mostra onde fica ',
  'onde esta ',
  'onde ta ',
  'onde fica ',
  'onde eu clico em ',
  'onde eu clico para ',
  'onde eu clico pra ',
  'onde clico em ',
  'onde clico para ',
  'onde clico pra ',
  'cade ',
  'aponta para ',
  'aponta pra ',
  'aponta ',
  'destaca ',
  'where is ',
  "where's ",
  'where do i click to ',
  'show me where to click to ',
  'point at ',
  'point to ',
  'highlight ',
]
const SHOW = ['me mostra ', 'mostra ', 'mostre ', 'show me ']
const BEFORE = new Set('o a os as the botao aba menu link campo'.split(' '))
const AFTER = new Set('button tab menu link field'.split(' '))
const NOT_A_NAME = new Set('isso isto aquilo ele ela tudo this that it everything'.split(' '))
const MAX_WORDS = 6
const MAX_SHOW_WORDS = 3
const MAX_FOUND = 4

const fold = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[“”"‘]/gu, '')
    .replace(/’/gu, "'")
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

export const whereLabel = (value: string) =>
  fold(value)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

const after = (text: string, starts: readonly string[]) => {
  const start = starts.find((words) => text.startsWith(words))

  return start ? text.slice(start.length) : null
}

export function parseWhere(text: string): WhereRequest | null {
  if (text.length > 120 || /[\r\n]/u.test(text)) return null
  const asked = fold(text).replace(/[?.!]{1,3}$/u, '')
  const circled = after(asked, CIRCLE)
  const pointed = circled ?? after(asked, POINT)
  const rest = pointed ?? after(asked, SHOW)

  if (!rest) return null
  const words = rest.trim().split(' ')

  while (words.length > 1 && BEFORE.has(words[0]!)) words.shift()
  while (words.length > 1 && AFTER.has(words.at(-1)!)) words.pop()
  const query = words.join(' ')
  const whole = pointed === null

  if (query.length < 2 || words.length > (whole ? MAX_SHOW_WORDS : MAX_WORDS)) return null
  if (NOT_A_NAME.has(query)) return null

  return { query, circle: circled !== null, whole }
}

/** The labels that answer it, or null when nothing does or too many do to point at. */
export function findWhere(labels: readonly OcrLabel[], asked: WhereRequest): OcrLabel[] | null {
  const plain = labels.map((label) => ({
    label,
    text: whereLabel(label.text),
  }))
  const query = whereLabel(asked.query)

  if (!query) return null
  const same = plain.filter(({ text }) => text === query)
  const found =
    same.length || asked.whole
      ? same
      : plain.filter(({ text }) => ` ${text} `.includes(` ${query} `))

  return found.length && found.length <= MAX_FOUND ? found.map(({ label }) => label) : null
}
