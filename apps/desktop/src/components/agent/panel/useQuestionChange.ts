// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useLayoutEffect, useRef, useState } from 'react'

import { useStableCallback } from '../../../hooks/useStableCallback'
import { t } from '../../../i18n'
import { announce } from '../../../mexerica/a11y/announce'

import { matchInputRequest } from './replyTarget'

import type { ConnectCardContextValue } from './connectCardContext'
import type { DecisionCardRef } from './replyTarget'

export const questionChangedText = () =>
  t('The Bot changed this question. Read it again before you answer.')

/**
 * What a card does each time the Bot changes its question, the `times` it did: the caret leaves
 * `box`, so the rest of what was being typed for the old question goes nowhere. If they were typing or
 * the person already picked or typed something (`started`), the card warns them (`changed`) and a
 * screen reader hears it, until the person answers again (`onAnswering`).
 */
export function useChangeNotice<Box extends HTMLElement>(times: number, started: boolean) {
  const box = useRef<Box>(null)
  const told = useRef(0)
  const [changed, setChanged] = useState(false)
  const settle = useStableCallback(() => {
    // Drawn again by itself, as a chat shown again is, it changed nothing more.
    if (times === told.current) return
    told.current = times
    const active = document.activeElement
    const typing = active instanceof HTMLElement && box.current?.contains(active)

    if (typing) active.blur()
    if (!typing && !started) return
    setChanged(true)
    announce(questionChangedText())
  })

  // As the change is drawn: no key comes between.
  useLayoutEffect(() => settle(), [settle, times])

  return { box, changed, onAnswering: () => setChanged(false) }
}

/** The same for a card with a secret: what was typed is dropped with `clear`, never as the question closes. */
export function useQuestionChange<Box extends HTMLElement>(
  ctx: ConnectCardContextValue | null,
  card: DecisionCardRef,
  typed: boolean,
  clear: () => void,
) {
  const revision = matchInputRequest(card, ctx?.openQuestions ?? [])?.revision
  const [seen, setSeen] = useState({ revision, times: 0, lost: false })

  if (revision !== undefined && revision !== seen.revision) {
    setSeen({ revision, times: seen.times + 1, lost: typed })
    clear()
  }

  return useChangeNotice<Box>(seen.times, seen.lost)
}
