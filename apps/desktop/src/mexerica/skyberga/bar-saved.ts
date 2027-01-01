// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The bar while a saved request is done again: its name, the step it is at and how it ended.
import { barView, NO_ACTIVITY } from './bar-view.ts'
import { sky, skyLanguage } from './copy.ts'

import type { BarSaved } from '../../../../../packages/skyberga/src/bar.ts'
import type { PartStatus } from '../delegation-card/delegation.ts'
import type { BarInput, BarView } from './bar-view.ts'

function wheelOf({ at, total, state }: BarSaved): PartStatus[] {
  return Array.from({ length: total }, (_, index) => {
    if (index < at || state === 'done') return 'done'
    if (index > at) return 'queued'

    return state === 'running' ? 'running' : 'failed'
  })
}

/** What the person has to answer or to know comes first, and the bar stays as it was. */
export function savedBarView(input: BarInput): BarView {
  const { snapshot, update = NO_ACTIVITY, language = skyLanguage() } = input
  const { saved, halt } = update
  const view = barView(input)
  const paused = snapshot?.state === 'paused_human'

  if (!saved || view.attention || (paused && halt !== 'stopped')) return view
  const { name, state, step, help } = saved
  const place = { at: saved.at + 1, total: saved.total }
  const named = { ...view, title: name, short: name, wheel: wheelOf(saved) }

  if (paused)
    return state === 'running'
      ? { ...named, detail: sky('Paused at {at} of {total}.', place, language) }
      : view
  if (state === 'running')
    return {
      ...named,
      mascot: 'trabalhando',
      tone: 'brand',
      running: true,
      detail: help
        ? sky(
            '{at} of {total}: I did not find “{name}”. AI is looking.',
            { ...place, name: step },
            language,
          )
        : sky('{at} of {total}: {step}', { ...place, step }, language),
    }
  const over = { ...named, running: false, action: null, end: 'close' } as const

  return state === 'done'
    ? {
        ...over,
        mascot: 'livre',
        tone: 'neutral',
        detail: sky(help ? 'Done, with help from AI.' : 'Done.', undefined, language),
      }
    : {
        ...over,
        mascot: 'erro',
        tone: 'danger',
        detail: sky('I stopped at step {at} of {total}.', place, language),
      }
}
