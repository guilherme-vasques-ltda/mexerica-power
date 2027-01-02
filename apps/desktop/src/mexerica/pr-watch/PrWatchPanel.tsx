import { useEffect, useState } from 'react'

import { api } from '../../api'
import { githubRef } from '../../components/agent/panel/githubRefs'
import { INLINE_LINK } from '../../components/ui/inline-link'
import { t } from '../../i18n'

import { MAX_AUTO_FIXES, watchedPull } from './prWatch'
import { PrWatchSwitch } from './PrWatchSwitch'

import type { SessionResource, SessionResourcesResponse } from '../../api/session-resource-types'

function ReviewTitle({ resource }: { resource: SessionResource }) {
  const ref = githubRef(resource.url)
  const label = `#${resource.number} ${resource.title}`

  // Only navigate to the exact review already linked to this job.
  if (
    ref?.kind !== 'pull' ||
    ref.number !== resource.number ||
    ref.url !== resource.url ||
    (resource.repository !== undefined &&
      resource.repository.toLowerCase() !== `${ref.owner}/${ref.repo}`.toLowerCase())
  )
    return (
      <span className="projects-watch-title" title={resource.title}>
        {label}
      </span>
    )

  return (
    <a
      className={`projects-watch-title ${INLINE_LINK}`}
      href={ref.url}
      target="_blank"
      rel="noopener noreferrer"
      title={ref.url}
    >
      {label}
    </a>
  )
}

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
            <ReviewTitle resource={resource} />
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
