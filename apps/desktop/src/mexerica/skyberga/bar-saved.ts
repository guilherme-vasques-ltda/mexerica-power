// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The bar while a saved request is done again: its name, the step it is at and how it ended.
import { barView, NO_ACTIVITY } from './bar-view.ts'
import { sky, skyLanguage } from './copy.ts'

import type { BarSaved } from '../../../../../packages/skyberga/src/bar.ts'
import type { PartStatus } from '../delegation-card/delegation.ts'
import type { SkyLanguage } from './copy.ts'
import type { BarInput, BarView } from './bar-view.ts'

function wheelOf({ at, total, state }: BarSaved): PartStatus[] {
  return Array.from({ length: total }, (_, index) => {
    if (index < at || state === 'done') return 'done'
    if (index > at) return 'queued'

    return state === 'running' ? 'running' : 'failed'
  })
}

/** The person types the password, and Continue is theirs to choose at any time. */
function yoursPart(saved: BarSaved, language: SkyLanguage) {
  const step = sky(
    saved.yours === 'leave'
      ? 'Leave the password field, then choose Continue.'
      : 'Type the password on the page, then choose Continue.',
    undefined,
    language,
  )

  return {
    title: saved.name,
    short: saved.name,
    wheel: wheelOf(saved),
    mascot: 'precisa-resposta',
    tone: 'attention',
    running: false,
    attention: true,
    action: 'resume',
    canResume: true,
    byHand: true,
    detail: sky(
      '{at} of {total}: {step}',
      { at: saved.at + 1, total: saved.total, step },
      language,
    ),
    back: sky('The password stays with you and is never saved.', undefined, language),
    warning: null,
    left: null,
  } as const
}

/** What the person has to answer or to know comes first, and the bar stays as it was. */
export function savedBarView(input: BarInput): BarView {
  const { snapshot, update = NO_ACTIVITY, language = skyLanguage() } = input
  const { saved, halt } = update
  const view = barView(input)
  const paused = snapshot?.state === 'paused_human'

  // The field holds the session while the person types, so this comes before any pause.
  if (saved?.yours && !view.ending) return { ...view, ...yoursPart(saved, language) }

  // Which request is asking, and at which step. The question itself is below it.
  if (saved && view.ending) {
    const { name, step } = saved
    const detail = sky(
      '{at} of {total}: {step}',
      { at: saved.at + 1, total: saved.total, step },
      language,
    )

    return { ...view, title: name, short: name, wheel: wheelOf(saved), detail }
  }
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
