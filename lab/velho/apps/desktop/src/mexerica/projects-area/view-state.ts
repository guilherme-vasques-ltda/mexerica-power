// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { STATE_ORDER } from './model.ts'

import type { AreaTask, TaskState } from './model.ts'

export type AreaView = 'list' | 'cards' | 'board'
export type BoardBy = 'state' | 'group'

const VIEW_KEY = 'mexerica.projects.view'

/** The chosen view, kept on this computer. */
export function useAreaView() {
  const [view, setView] = useState<AreaView>(() => {
    const saved = localStorage.getItem(VIEW_KEY)

    return saved === 'cards' || saved === 'board' ? saved : 'list'
  })

  return [
    view,
    (next: AreaView) => {
      localStorage.setItem(VIEW_KEY, next)
      setView(next)
    },
  ] as const
}

/** The states that always show; a stopped or failed column appears only when it has tasks. */
export function boardStates(tasks: AreaTask[]): TaskState[] {
  return STATE_ORDER.filter(
    (state) =>
      state === 'waiting' ||
      state === 'working' ||
      state === 'done' ||
      tasks.some((task) => task.state === state),
  )
}

const HINT_KEY = 'mexerica.projects.dragHint'

/** The board says how to drag until the person has moved a task once. */
export const dragHintSeen = () => localStorage.getItem(HINT_KEY) === 'seen'
export const markDragHintSeen = () => localStorage.setItem(HINT_KEY, 'seen')

/** The place a list is scrolled to, so clearing a filter gives it back. */
export function keepScroll(from: Element | null): () => void {
  let node = from?.parentElement ?? null

  while (
    node &&
    !(node.scrollHeight > node.clientHeight && /auto|scroll/.test(getComputedStyle(node).overflowY))
  )
    node = node.parentElement
  const target = node ?? document.scrollingElement
  const top = target?.scrollTop ?? 0

  return () => {
    if (target) target.scrollTop = top
  }
}
