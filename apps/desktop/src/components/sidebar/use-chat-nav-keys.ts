import { useEffect, useRef } from 'react'

import { useAgentRuntimeStates } from '../../lib/agentRuntimeStates'
import {
  findNextPendingChatRow,
  notifyNextPendingConversation,
  registerNextPendingConversation,
} from '../../mexerica/quick-send/nextPendingConversation'

import { chatNavKey, chatRowNeedsAttention, chatRowToward } from './chat-nav'

import type { Item, Section } from './types'

/**
 * ⌥↑ / ⌥↓ open the previous / next chat in the sidebar; ⌥⇧↑ / ⌥⇧↓ skip to
 * the next one needing attention, i.e. showing its dot or the error mark.
 * Also registers the live pending-conversation planner used by quick-send.
 */
export function useChatNavKeys(
  sections: Section[],
  isGroupCollapsed: (section: Pick<Section, 'title' | 'defaultCollapsed'>) => boolean,
  onSelect: (key: string) => void,
  live: boolean,
) {
  const runtimeStates = useAgentRuntimeStates()
  const latest = useRef({ sections, isGroupCollapsed, onSelect, runtimeStates })

  useEffect(() => {
    latest.current = { sections, isGroupCollapsed, onSelect, runtimeStates }
    notifyNextPendingConversation()
  })

  useEffect(() => {
    const planNext = () => {
      const now = latest.current
      const needsAttention = (item: Item) =>
        chatRowNeedsAttention(item, now.runtimeStates.get(item.key.slice('agent-session:'.length)))
      const target = findNextPendingChatRow(now.sections, now.isGroupCollapsed, needsAttention)

      if (!target) return undefined

      return () => {
        if (target.onActivate) target.onActivate(false)
        else now.onSelect(target.key)
      }
    }

    return registerNextPendingConversation(planNext)
  }, [])

  useEffect(() => {
    // Behind an overlay the keys stay with its text fields.
    if (!live) return
    const onKeyDown = (event: KeyboardEvent) => {
      const nav = chatNavKey(event)

      if (!nav) return
      event.preventDefault()
      const now = latest.current
      const needsAttention = (item: Item) =>
        chatRowNeedsAttention(item, now.runtimeStates.get(item.key.slice('agent-session:'.length)))
      const target = chatRowToward(
        now.sections,
        now.isGroupCollapsed,
        nav.step,
        nav.attentionOnly ? needsAttention : undefined,
      )

      if (!target) return
      if (target.onActivate) target.onActivate(false)
      else now.onSelect(target.key)
    }

    window.addEventListener('keydown', onKeyDown)

    return () => window.removeEventListener('keydown', onKeyDown)
  }, [live])
}
