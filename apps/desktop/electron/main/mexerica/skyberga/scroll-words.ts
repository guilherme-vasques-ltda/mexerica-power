// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The words that scroll, already folded: a number of lines, a page, or on until the person says so.
import { QUICK_LIMITS } from '../../../../../../packages/skyberga/src/quick.ts'

import {
  PAGE_DOWN_PHRASES,
  PAGE_UP_PHRASES,
  REPEAT_SCROLL_PHRASES,
  SCROLL_A_LITTLE,
  SCROLL_DIRECTION_MAP,
  SCROLL_FILLERS,
} from './instant-tables.ts'

import type { InstantIntent, ScrollDirection } from './instant.ts'

/** How the request ends when it goes on: the rest of it says the way. */
const ENDS_PT = [
  / sem parar$/,
  / ate eu parar$/,
  / ate eu (?:falar|dizer|disser|pedir|mandar) (?:que )?(?:pra |para )?(?:pare|para|parar|chega|stop)$/,
]
const ENDS_EN = [
  / without stopping$/,
  / nonstop$/,
  / until i say (?:stop|so)$/,
  / until i tell you (?:to stop|so)$/,
]
const GOING_PT = /^(?:continua|continue|segue|fica|vai) (?=(?:rolando|descendo|subindo)\b)/
const GOING_EN = /^(?:keep on|keep|continue) (?=scroll)/
const WAY_PT = /^(\p{L}+)(?: a pagina| a tela)?(?: (?:para|pra) (baixo|cima))?$/u
const WAY_EN = /^scroll(?:ing)?(?: the page)?(?: (up|down))?$/
const VERBS_PT: Readonly<Record<string, 'up' | 'down'>> = Object.freeze({
  rola: 'down',
  role: 'down',
  rolar: 'down',
  rolando: 'down',
  desce: 'down',
  descer: 'down',
  descendo: 'down',
  sobe: 'up',
  subir: 'up',
  subindo: 'up',
})

/** What is left without the words that make it go on, or null when there are none. */
function goesOn(words: string, going: RegExp, ends: readonly RegExp[]): string | null {
  const end = ends.find((pattern) => pattern.test(words))
  const bare = end ? words.replace(end, '') : words
  const rest = bare.replace(going, '')

  return end || rest !== bare ? rest.replace(/^(?:continua|continue) /, '') : null
}

/** "Rola para baixo" is one scroll; "vai rolando" and "rola até eu falar pare" go on. */
function keepsScrolling(folded: string): 'up' | 'down' | null {
  const words = folded.replace(/["'“”‘’«»]/gu, '')
  const en = WAY_EN.exec(goesOn(words, GOING_EN, ENDS_EN) ?? '')

  if (en) return en[1] === 'up' ? 'up' : 'down'
  const pt = WAY_PT.exec(goesOn(words, GOING_PT, ENDS_PT) ?? '')
  const verb = pt?.[1] ?? ''

  if (!Object.hasOwn(VERBS_PT, verb)) return null
  if (pt?.[2]) return pt[2] === 'cima' ? 'up' : 'down'

  return VERBS_PT[verb]!
}

const PACES: Readonly<Record<string, 1 | -1>> = Object.freeze({
  'mais rapido': 1,
  'mais depressa': 1,
  'rola mais rapido': 1,
  faster: 1,
  'scroll faster': 1,
  'speed up': 1,
  'mais devagar': -1,
  'mais lento': -1,
  'rola mais devagar': -1,
  slower: -1,
  'scroll slower': -1,
  'slow down': -1,
})

/** "Faster" or "slower", which only mean something while the page is scrolling. */
export function paceOf(text: string): 1 | -1 | null {
  const words = text
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
    .replace(/[.!]{1,3}$/u, '')

  return Object.hasOwn(PACES, words) ? PACES[words]! : null
}

export function parseScroll(folded: string): InstantIntent | null {
  const keep = keepsScrolling(folded)

  if (keep)
    return {
      kind: 'scroll',
      direction: keep,
      unit: 'notches',
      amount: QUICK_LIMITS.defaultScrollNotches,
      keep: true,
    }
  if (REPEAT_SCROLL_PHRASES.has(folded)) {
    return {
      kind: 'scroll',
      direction: 'down',
      unit: 'notches',
      amount: QUICK_LIMITS.defaultScrollNotches,
      repeat: true,
    }
  }
  if (PAGE_DOWN_PHRASES.has(folded))
    return { kind: 'scroll', direction: 'down', unit: 'page', amount: 1 }
  if (PAGE_UP_PHRASES.has(folded))
    return { kind: 'scroll', direction: 'up', unit: 'page', amount: 1 }

  const little = SCROLL_A_LITTLE.find((phrase) => folded.includes(phrase))
  const tokens = (little ? folded.replace(little, '') : folded).split(' ')
  const first = tokens[0]

  if (
    first !== 'rola' &&
    first !== 'rolar' &&
    first !== 'desce' &&
    first !== 'descer' &&
    first !== 'sobe' &&
    first !== 'subir' &&
    first !== 'scroll'
  )
    return null
  let dir: ScrollDirection | undefined = SCROLL_DIRECTION_MAP[first]
  let amount: number = little ? 1 : QUICK_LIMITS.defaultScrollNotches
  let countSeen = false

  for (const tok of tokens.slice(1)) {
    if (SCROLL_FILLERS.has(tok)) continue
    if (Object.hasOwn(SCROLL_DIRECTION_MAP, tok) && !dir) {
      dir = SCROLL_DIRECTION_MAP[tok]
      continue
    }
    if (/^\d{1,3}$/.test(tok) && !countSeen) {
      amount = Number(tok)
      countSeen = true
      continue
    }

    return null
  }
  if (!dir || amount < 1 || amount > QUICK_LIMITS.maxScrollNotches) return null

  return { kind: 'scroll', direction: dir, unit: 'notches', amount }
}
