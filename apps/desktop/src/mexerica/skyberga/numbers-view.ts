// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What the bar says while there are numbers on screen. Pure, like `bar-view.ts`.
import type { BarNumbers } from '../../../../../packages/skyberga/src/bar.ts'
import type { SkyKey } from './copy.ts'

type Say = (key: SkyKey, vars?: Record<string, string>) => string

/**
 * What the numbers put on the bar. While something else waits for the person, only what they said
 * to choose, so they see what the question is about.
 */
export function numbersPart(numbers: BarNumbers | null | undefined, say: Say, waiting: boolean) {
  if (!numbers) return null
  const said = numbers.said && { said: { who: 'user' as const, text: numbers.said } }

  if (waiting) return { ...said }
  const { title, detail } = numbersWords(numbers, say)
  const { state } = numbers

  return {
    title,
    short: title,
    detail,
    attention: true,
    phase: state === 'clicking' ? ('working' as const) : ('ready' as const),
    tone: 'brand' as const,
    // With numbers on screen the way out is theirs: Hide, Esc or Stop.
    ...(state !== 'clicking' && state !== 'clicked' && state !== 'lost' && { action: null }),
    // Once it clicked, what was said has had its answer.
    ...(state !== 'clicked' && said),
  }
}

function numbersWords(numbers: BarNumbers, say: Say) {
  const { state, asked = 0, from = 1, to = 1, total = 0, label } = numbers
  const range = { from: String(from), to: String(to) }
  // An example that is on screen: the seventh of these, or the twelfth of a later page.
  const n = String(from > 1 ? from + 11 : Math.min(7, to))
  const how =
    from > 1
      ? say('Say “click {n}” or “previous”.', { n })
      : total > to
        ? say('Say “click {n}” or “next”.', { n })
        : say('Say “click {n}”.', { n })

  switch (state) {
    case 'showing':
      return { title: say('Choose a number'), detail: how }
    case 'renewed':
      return { title: say('New numbers'), detail: how }
    case 'changed':
      return {
        title: say('The window changed'),
        detail: say('The numbers come back when it stops.'),
      }
    case 'missing':
      return {
        title: say('There is no number {n}', { n: String(asked) }),
        detail: say('Choose from {from} to {to}.', range),
      }
    case 'lost':
      return {
        title: say('Ask again'),
        detail: say('The connection dropped for a moment. Ask for the numbers again.'),
      }
    case 'clicking':
      return {
        title: say('Clicking'),
        detail: label ? `${String(asked)}: ${label}` : String(asked),
      }
    case 'clicked':
      return {
        title: say('Ready'),
        detail: label
          ? say('I clicked {n}: {name}.', { n: String(asked), name: label })
          : say('I clicked {n}.', { n: String(asked) }),
      }
  }
}
