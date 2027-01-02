import { useQuery } from '@tanstack/react-query'

import { api } from '../../api'
import { relativeTimeFromNow } from '../../components/agent/panel/textUtils'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { pullNews } from './pulls'

import type { PullNews } from './pulls'

export type PullsOf = { teamId: string; sessionId: string; since: number }

function newsLabel(what: PullNews['what']): string {
  if (what === 'merged') return t('Pull request merged')
  if (what === 'passed') return t('Checks passed')

  return what === 'failed' ? t('Checks failed') : t('Pull request linked')
}

/** One line per pull request with news. Without an answer from the server, nothing. */
export function FreshPulls({ teamId, sessionId, since }: PullsOf) {
  const { data } = useQuery(
    {
      queryKey: ['where-you-left-off-pulls', teamId, sessionId],
      queryFn: () => api.agentGetSessionResources(sessionId, teamId),
      retry: false,
      staleTime: 0,
      gcTime: 0,
    },
    queryClient,
  )

  return pullNews(data?.resources ?? [], since).map(({ id, number, title, what, at }) => (
    <span key={id} className="w-full truncate" title={title}>
      {[
        ...(number ? [`#${String(number)}`] : []),
        newsLabel(what),
        relativeTimeFromNow(new Date(at).toISOString()),
      ].join(' · ')}
    </span>
  ))
}
