// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Adapted from T3 Code advanceToNextThread.ts (MIT, pingdotgg/t3code).
import { useSyncExternalStore } from 'react'

import { sectionFolds } from '../../components/sidebar/chat-sections.ts'

import type { Item, Section } from '../../components/sidebar/types'

export type NextPendingPlanner = () => (() => void) | undefined
export type ActiveChatKeyReader = () => string | undefined

let activePlanner: NextPendingPlanner | undefined
let activeKeyReader: ActiveChatKeyReader | undefined
let hasPending = false
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

function getHasPendingSnapshot() {
  return hasPending
}

/**
 * Registers the mounted sidebar's planner for navigating to the next
 * conversation that needs attention, plus an optional reader for the currently
 * active chat key (to avoid late navigation if the user switches chats during
 * an async send). Returns an unregister callback.
 */
export function registerNextPendingConversation(
  planner: NextPendingPlanner,
  initialHasPending?: boolean,
  getActiveKey?: ActiveChatKeyReader,
): () => void {
  activePlanner = planner
  activeKeyReader = getActiveKey
  hasPending = initialHasPending ?? Boolean(planner())
  emit()

  return () => {
    if (activePlanner !== planner) return
    activePlanner = undefined
    activeKeyReader = undefined
    hasPending = false
    emit()
  }
}

/** Refreshes whether a next pending conversation currently exists. */
export function notifyNextPendingConversation(nextHasPending?: boolean): void {
  const value = activePlanner ? (nextHasPending ?? Boolean(activePlanner())) : false

  if (value === hasPending) return
  hasPending = value
  emit()
}

/** Returns a navigation callback for the next pending conversation, if any. */
export function planNextPendingConversation(): (() => void) | undefined {
  return activePlanner?.()
}

/** Subscribes to whether the sidebar currently has another pending conversation. */
export function useHasNextPendingConversation(): boolean {
  return useSyncExternalStore(subscribe, getHasPendingSnapshot, getHasPendingSnapshot)
}

/**
 * Runs `submit` and, only if the send was accepted, navigates to the next
 * pending conversation. For async sends, re-checks that the user is still on
 * the same conversation and re-plans from current sidebar state before jumping.
 */
export function runSendAndNext(submit: () => boolean | Promise<boolean>): void {
  const initialActiveKey = activeKeyReader?.()
  const syncNavigate = planNextPendingConversation()
  const accepted = submit()

  if (typeof accepted === 'boolean') {
    if (accepted) syncNavigate?.()

    return
  }
  void accepted
    .then((sent) => {
      if (!sent) return
      if (initialActiveKey !== undefined && activeKeyReader?.() !== initialActiveKey) return
      const nextNavigate = planNextPendingConversation() ?? syncNavigate

      nextNavigate?.()
    })
    .catch(() => {})
}

/** Finds the key of the active chat row in the visible sidebar sections, if any. */
export function activeChatRowKey(
  sections: readonly Section[],
  isCollapsed: (section: Pick<Section, 'title' | 'defaultCollapsed'>) => boolean,
): string | undefined {
  const rows = sections
    .filter((section) => !section.title || !isCollapsed(section))
    .flatMap((section) => sectionFolds(section, isCollapsed).nest())
    .filter(({ item }) => item.key.startsWith('agent-session:'))

  const active = rows.find(
    ({ item, hidden }) => item.active === true || hidden.some((row) => row.active),
  )

  return active?.item.key
}

/**
 * Finds the next chat row needing attention after the active row, wrapping
 * around to the first eligible non-active row if none follow. Skips collapsed
 * sections and folded children; a folded parent stands in for its hidden rows.
 */
export function findNextPendingChatRow(
  sections: readonly Section[],
  isCollapsed: (section: Pick<Section, 'title' | 'defaultCollapsed'>) => boolean,
  needsAttention: (item: Item) => boolean,
): Item | undefined {
  const rows = sections
    .filter((section) => !section.title || !isCollapsed(section))
    .flatMap((section) => sectionFolds(section, isCollapsed).nest())
    .filter(({ item }) => item.key.startsWith('agent-session:'))

  if (rows.length === 0) return undefined

  const current = rows.findIndex(
    ({ item, hidden }) => item.active === true || hidden.some((row) => row.active),
  )
  const matches = (row: (typeof rows)[number]) =>
    needsAttention(row.item) || row.hidden.some(needsAttention)

  if (current === -1) {
    return rows.find(matches)?.item
  }

  for (let i = current + 1; i < rows.length; i++) {
    if (matches(rows[i])) return rows[i].item
  }
  for (let i = 0; i < current; i++) {
    if (matches(rows[i])) return rows[i].item
  }

  return undefined
}
