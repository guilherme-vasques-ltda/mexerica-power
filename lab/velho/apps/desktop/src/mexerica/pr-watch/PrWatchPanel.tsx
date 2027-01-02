import { useEffect, useState } from 'react'

import { api } from '../../api'
import { t } from '../../i18n'

import { MAX_AUTO_FIXES, watchedPull } from './prWatch'
import { PrWatchSwitch } from './PrWatchSwitch'

import type { SessionResourcesResponse } from '../../api/session-resource-types'

/** A task's linked PRs and their review watch, in the task's window. Nothing shows without one. */
export function PrWatchPanel({ sessionId, teamId }: { sessionId: string; teamId: string }) {
  const [data, setData] = useState<SessionResourcesResponse | null>(null)

  useEffect(() => {
    let disposed = false

    if (sessionId)
      Promise.resolve()
        .then(() => api.agentGetSessionResources(sessionId, teamId))
        .then((result) => {
          if (!disposed) setData(result)
        })
        .catch(() => null)

    return () => {
      disposed = true
    }
  }, [sessionId, teamId])

  const pulls = (data?.resources ?? []).flatMap((resource) => {
    const watch = watchedPull(resource)

    return watch ? [{ resource, watch }] : []
  })

  if (!pulls.length) return null

  return (
    <section className="projects-watch" aria-label={t('Review|pr')}>
      <h3>{t('Review|pr')}</h3>
      <p>
        {t(
          'The Bot fixes failing checks up to {max} times and tells you when it is ready to approve.',
          {
            max: MAX_AUTO_FIXES,
          },
        )}
      </p>
      <ul>
        {pulls.map(({ resource, watch }) => (
          <li key={resource.id}>
            <span className="projects-watch-title" title={resource.title}>
              #{resource.number} {resource.title}
            </span>
            <PrWatchSwitch
              sessionId={sessionId}
              teamId={teamId}
              resource={resource}
              watch={watch}
              canManage={data?.canManage ?? false}
            />
          </li>
        ))}
      </ul>
    </section>
  )
}
