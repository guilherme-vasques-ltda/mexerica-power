import { useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { clockLabel, useClockPresentation } from '../clock-format/preference'

import { statusSummaryQuery } from './queries'
import { statusText } from './statusSentence'

/** What the Bot conversations add up to on the Stats screen: a title, the counts and their source. */
export function TeamStatusLine({ teamId }: { teamId: string }) {
  const userId = useCurrentUser()?.id ?? ''
  const { timeZone } = useClockPresentation()
  const query = useQuery(
    { ...statusSummaryQuery(teamId, userId), enabled: Boolean(teamId && userId) },
    queryClient,
  )

  if (query.isPending)
    return (
      <div aria-hidden="true" className="min-h-15 space-y-1">
        <div className="h-5 w-1/4 animate-pulse rounded-md bg-surface-muted motion-reduce:animate-none" />
        <div className="h-5 w-2/3 animate-pulse rounded-md bg-surface-muted motion-reduce:animate-none" />
        <div className="h-4 w-1/3 animate-pulse rounded-md bg-surface-muted motion-reduce:animate-none" />
      </div>
    )

  const text =
    query.data && !query.isError
      ? statusText(query.data, {
          now: new Date(),
          locale,
          zone: timeZone,
          time: (at) => clockLabel(at, { timeZone }),
        })
      : null

  if (!text) return null

  return (
    <section aria-label={t('Summary of Bot conversations')} className="space-y-1">
      <h2 className="text-sm font-medium text-main">{t('Summary of Bot conversations')}</h2>
      <div aria-live="polite" className="text-sm text-secondary">
        {text.lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
      <p className="text-xs text-tertiary">{text.seal}</p>
    </section>
  )
}
