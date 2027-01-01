import { useLayoutEffect, useRef, useState } from 'react'

import { onlyThisPress } from '../../components/agent/panel/onePress'
import { t } from '../../i18n'
import { announce } from '../a11y/announce'

import type { DecisionQuestion } from '../../components/agent/panel/decisionFormModel'
import type { RefObject } from 'react'

/** Several questions, each with one answer picked from its options, are shown one at a time. */
export const stepsThrough = (questions: readonly DecisionQuestion[]) =>
  questions.length > 1 && questions.every((q) => q.options.length > 0 && !q.multiSelect)

/**
 * Which question of a stepped form is open: the first pending one as the form opens, then the
 * next pending one after each answer. `times` counts the forms: the Bot changing its questions
 * opens a new one.
 */
export function useSteps(
  box: RefObject<HTMLElement | null>,
  slots: readonly string[],
  times: number,
  pending: (index: number) => boolean,
) {
  const firstPending = () => slots.find((_, index) => pending(index))
  const [chosen, setChosen] = useState(firstPending)
  const [seen, setSeen] = useState(times)
  const focus = useRef<number | 'send'>(undefined)

  if (seen !== times) {
    setSeen(times)
    setChosen(firstPending())
  }

  // Once drawn: Send is disabled until the last answer is in the form.
  useLayoutEffect(() => {
    const to = focus.current

    if (to === undefined) return
    focus.current = undefined
    const target = box.current?.querySelectorAll<HTMLElement>(
      to === 'send' ? '[data-step-send]' : '[data-step-header]',
    )[to === 'send' ? 0 : to]

    target?.focus()
    target?.closest('fieldset')?.scrollIntoView?.({ block: 'nearest' })
  })

  return {
    isOpen: (index: number) => slots[index] === chosen,
    open: (index: number) => setChosen(slots[index]),
    close: () => setChosen(undefined),
    restart: () => setChosen(slots[0]),
    /** Opens the next question `stillPending` after `from`, going round; none closes them all. */
    advance: (from: number, stillPending: (index: number) => boolean) => {
      const next = slots
        .map((_, step) => (from + step + 1) % slots.length)
        .find((index) => index !== from && stillPending(index))

      // What is left of this press must not pick in the question that moves under the pointer.
      onlyThisPress()
      setChosen(next === undefined ? undefined : slots[next])
      focus.current = next ?? 'send'
      if (next !== undefined)
        announce(t('Question {n} of {total}', { n: next + 1, total: slots.length }))
    },
  }
}
