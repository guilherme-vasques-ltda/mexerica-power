import { useSyncExternalStore } from 'react'

import { botTopicOf } from '../../../shared/mexerica/bot-topics'
import { api } from '../../api'
import { composerDraftKey, loadComposerDraft } from '../../components/agent/panel/composerDrafts'
import { t } from '../../i18n'
import { NOW, queryClient } from '../../lib/query/client'
import { OUTBOX_KEY } from '../files/keep-send'

import { topicAnswerKey, topicTitle } from './topics'

import type { BotTopic } from '../../../shared/mexerica/bot-topics'
import type { OutboxReply } from '../../../shared/mexerica/offline-outbox'

export type TopicTab = { id: string; name: string; archived: boolean; pending?: boolean }

const event = 'mexerica-topic-tabs'
const fallback = new Map<string, string>()

function subscribe(update: () => void) {
  window.addEventListener(event, update)
  window.addEventListener('storage', update)

  return () => {
    window.removeEventListener(event, update)
    window.removeEventListener('storage', update)
  }
}

// The server excludes archived sessions from every topic listing. Archive the tab
// on this device only, so its history and pending decisions remain reachable.
export function useArchivedTabs(team: string, bot: string | undefined) {
  const key = JSON.stringify(['mexerica-topic-tabs', team, bot])

  function read() {
    try {
      return fallback.get(key) ?? window.localStorage.getItem(key) ?? '[]'
    } catch {
      return fallback.get(key) ?? '[]'
    }
  }
  const raw = useSyncExternalStore(subscribe, read)

  function ids(value: string) {
    try {
      const list: unknown = JSON.parse(value)

      return new Set<string>(Array.isArray(list) ? list.filter((id) => typeof id === 'string') : [])
    } catch {
      return new Set<string>()
    }
  }
  function setArchived(id: string, archive: boolean) {
    const next = ids(read())

    if (archive) next.add(id)
    else next.delete(id)
    const value = JSON.stringify([...next])

    try {
      window.localStorage.setItem(key, value)
      fallback.delete(key)
    } catch {
      fallback.set(key, value)
    }
    window.dispatchEvent(new window.Event(event))
  }

  return { archived: ids(raw), setArchived }
}

export const normalize = (value: string) => value.trim().normalize('NFKC').toLocaleLowerCase()
const draft = (team: string, id: string) => loadComposerDraft(composerDraftKey(team, id))

export function topicTabs(
  team: string,
  topics: BotTopic[],
  archived: Set<string>,
  answered: ReadonlyMap<string, number>,
  preview?: { id: string; text: string },
): TopicTab[] {
  const main = t('Main|topic tab')
  const names = new Set([normalize(main)])

  return [
    { id: '', name: main, archived: false },
    ...topics.map((topic, index) => {
      const id = topic.sessionId
      const base =
        topic.title.trim() ||
        (preview?.id === id ? preview.text : draft(team, id)?.text)?.trim().slice(0, 100) ||
        topicTitle(topic, index)
      let name = base
      let n = 1

      while (names.has(normalize(name))) name = `${base} (${String(++n)})`
      names.add(normalize(name))

      const pending = topic.decisions?.some(
        (decision) => !answered.has(topicAnswerKey(id, decision.id)),
      )

      return { id, name, archived: archived.has(id), pending }
    }),
  ]
}

// An absent title alone says nothing about messages, including queued sends.
export async function reusableTopic(team: string, bot: string, candidates: BotTopic[]) {
  async function check(id: string) {
    const waiting = queryClient
      .getQueriesData<OutboxReply>({ queryKey: [OUTBOX_KEY] })
      .some(([, result]) => result?.items.some((item) => item.sessionId === id))

    if (waiting) return
    const detail = await queryClient
      .query({
        queryKey: ['team', team, 'mexerica-topic-empty', id],
        queryFn: () => api.agentGetConversation(id, team, { tail: 1 }),
        retry: false,
        ...NOW,
        gcTime: 0,
      })
      .catch(() => null)

    if (
      detail &&
      botTopicOf(detail) === bot &&
      detail.sessionId === id &&
      detail.isOwner !== false &&
      !detail.readOnly &&
      !detail.instructions &&
      !detail.archivedAt &&
      detail.runtimeState?.state !== 'active' &&
      !detail.activeRun &&
      !detail.title.trim() &&
      !detail.firstMessage &&
      !detail.messages.length &&
      detail.messageCount === 0 &&
      !draft(team, id)
    )
      return id
  }

  // Limit simultaneous reads even if there are many old, untitled conversations.
  const possible = candidates.filter(
    ({ title, decisions, sessionId }) =>
      !title.trim() && !decisions?.length && !draft(team, sessionId),
  )

  for (let start = 0; start < possible.length; start += 3) {
    const results = await Promise.all(
      possible.slice(start, start + 3).map((topic) => check(topic.sessionId)),
    )
    const empty = results.find((id) => id && !draft(team, id))

    if (empty) return empty
  }
}
