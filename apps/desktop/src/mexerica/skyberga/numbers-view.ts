// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What the bar says while there are numbers on screen. Pure, like `bar-view.ts`.
import type { BarNumbers } from '../../../../../packages/skyberga/src/bar.ts'
import type { SkyKey } from './copy.ts'

type Say = (key: SkyKey, vars?: Record<string, string>) => string

/** What the numbers put on the bar, or nothing when something else waits for the person. */
export function numbersPart(numbers: BarNumbers | null | undefined, say: Say) {
  if (!numbers) return null
  const { title, detail } = numbersWords(numbers, say)

  return {
    title,
    short: title,
    detail,
    attention: true,
    ...(numbers.said && { said: { who: 'user' as const, text: numbers.said } }),
  }
}

function numbersWords(numbers: BarNumbers, say: Say) {
  const { state, asked = 0, from = 1, to = 1, label } = numbers
  const range = { from: String(from), to: String(to) }
  const how = say('Say “click 7” or type the number.')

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
