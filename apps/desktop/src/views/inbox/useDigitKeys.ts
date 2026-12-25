import { useEffect } from 'react'

import { onlyThisPress } from '../../components/agent/panel/onePress'

import type { DecisionAnswer } from '../../api/agent-chat-types'

/** 1–9 choose an option of a question answered by a click, unless a field has the caret. */
export function useDigitKeys(
  enabled: boolean,
  options: string[] | undefined,
  onAnswer: (answer: DecisionAnswer) => void,
) {
  useEffect(() => {
    if (!enabled || !options) return
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null

      if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return
      if (target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName ?? ''))
        return
      const option = /^[1-9]$/.test(event.key) ? options[Number(event.key) - 1] : undefined

      if (option === undefined) return
      event.preventDefault()
      onlyThisPress(event.code)
      onAnswer({ choices: [option] })
    }

    window.addEventListener('keydown', onKeyDown)

    return () => window.removeEventListener('keydown', onKeyDown)
  }, [enabled, options, onAnswer])
}
