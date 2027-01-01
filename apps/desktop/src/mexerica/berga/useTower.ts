import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'

import { setSidebarMode } from '../../components/sidebar/sidebarModeStore'
import { useAgentRuntimeStates } from '../../lib/agentRuntimeStates'
import { queryClient } from '../../lib/query/client'
import { selectInboxQuestion } from '../../views/inbox/inboxSelection'
import { useInboxQuestions } from '../../views/inbox/useInboxQuestions'

import { selectedCouncilQuestion } from './council/model'
import { bergaCapabilitiesQuery, towerQuery } from './queries'
import {
  EMPTY_FILTER,
  filtered,
  filteredRequests,
  grouped,
  inTab,
  mergePages,
  requestDisplayStatus,
  requestPaused,
  tabCounts,
  towerRows,
  withRequestAttention,
} from './tower-model'

import type { TowerPage } from './contract'
import type { TowerFilter, TowerRow } from './tower-model'

function botNames(rows: readonly TowerRow[], page: TowerPage | undefined) {
  const map = new Map<string, string>()

  for (const row of rows) if (row.botId && row.botName) map.set(row.botId, row.botName)
  for (const bot of page?.bots ?? []) if (bot.name) map.set(bot.botId, bot.name)

  return map
}

/** The tower's pages, merged with live run states and the person's Inbox, then filtered. */
export function useTower(teamId: string, userId: string, onOpenInbox: () => void, active = true) {
  const tower = useInfiniteQuery({ ...towerQuery(teamId, userId), enabled: active }, queryClient)
  const runtimes = useAgentRuntimeStates()
  const questions = useInboxQuestions(teamId)
  const [filter, setFilter] = useState<TowerFilter>(EMPTY_FILTER)
  const capabilities = useQuery(
    { ...bergaCapabilitiesQuery(teamId, userId), enabled: active },
    queryClient,
  )
  const enabled =
    !tower.isError && !capabilities.isError && capabilities.data?.requestPause === true
  const merged = useMemo(() => {
    const result = mergePages(tower.data?.pages ?? [])

    if (!result || enabled) return result

    return { ...result, requests: result.requests.map(({ pause: _pause, ...request }) => request) }
  }, [tower.data, enabled])
  const waitingOnYou = useMemo(
    () => new Set((questions ?? []).map((row) => row.conversation.sessionId)),
    [questions],
  )
  const page = useMemo(
    () => withRequestAttention(merged, runtimes, waitingOnYou),
    [merged, runtimes, waitingOnYou],
  )
  const rows = useMemo(
    () => (page ? towerRows(page.items, page.requests, runtimes, waitingOnYou) : []),
    [page, runtimes, waitingOnYou],
  )
  const names = useMemo(() => botNames(rows, page), [rows, page])
  const kept = useMemo(() => filtered(rows, filter), [rows, filter])
  const matching = useMemo(() => filteredRequests(page?.requests ?? [], filter), [page, filter])
  const counts = useMemo(() => tabCounts(kept, matching), [kept, matching])
  const requests = useMemo(
    () =>
      matching.filter(
        (request) =>
          filter.tab === 'all' ||
          (!requestPaused(request) && inTab(requestDisplayStatus(request), filter.tab)),
      ),
    [matching, filter.tab],
  )
  const groups = useMemo(() => grouped(kept, filter.tab), [kept, filter.tab])

  /** The Inbox question a piece of work waits on. */
  function questionFor(row: Pick<TowerRow, 'sessionId' | 'questionId'>) {
    const all = questions ?? []

    return (
      all.find((entry) => row.questionId && entry.request.id === row.questionId) ??
      all.find((entry) => entry.conversation.sessionId === row.sessionId)
    )
  }

  // As the Inbox tab and then the question would: the sidebar shows the Inbox list too.
  function answerInInbox(row: TowerRow) {
    const question = questionFor(row)

    setSidebarMode(teamId, 2)
    if (question) selectInboxQuestion(teamId, question.request.id)
    onOpenInbox()
  }

  return {
    tower,
    page,
    rows,
    names,
    counts,
    requests,
    groups,
    filter,
    setFilter,
    change: (next: Partial<TowerFilter>) => setFilter({ ...filter, ...next }),
    answerInInbox,
    questionFor,
    councilQuestion: (row: TowerRow) =>
      row.owned && row.inbox
        ? selectedCouncilQuestion(
            (questions ?? [])
              .filter((entry) => entry.conversation.sessionId === row.sessionId)
              .map((entry) => entry.request),
            row.questionId,
          )
        : undefined,
  }
}
