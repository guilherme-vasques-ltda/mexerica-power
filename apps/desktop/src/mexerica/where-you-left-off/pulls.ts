// What happened to the conversation's pull requests while the person was away (MEP-1777): only what
// the server already holds, each with the time it was read.

import { needsPullReview } from '../pr-watch/prWatch.ts'

import type { SessionResource } from '../../api/session-resource-types'

export type PullNews = {
  id: string
  number?: number
  title: string
  what: 'merged' | 'passed' | 'failed' | 'linked'
  at: number
}

/** The latest thing the server can date about one pull request, or nothing. */
function newsOf(resource: SessionResource): Pick<PullNews, 'what' | 'at'> | null {
  const { state, health, watch, mergedAt, linkedAt } = resource

  if (state === 'merged') return mergedAt ? { what: 'merged', at: Date.parse(mergedAt) } : null
  if (state !== 'open') return null
  const linked = { what: 'linked', at: Date.parse(linkedAt) } as const
  const read = watch?.enabled && watch.updatedAt ? Date.parse(watch.updatedAt) : undefined

  if (read === undefined) return linked
  if (watch?.status === 'green' && !needsPullReview(resource)) return { what: 'passed', at: read }
  if (health === 'checks_failed' && watch?.status !== 'watching')
    return { what: 'failed', at: read }

  return linked
}

export function pullNews(resources: readonly SessionResource[], since: number): PullNews[] {
  return resources.flatMap((resource) => {
    if (resource.provider !== 'github' || resource.kind === 'issue') return []
    const news = newsOf(resource)

    return news && news.at > since
      ? [{ id: resource.id, number: resource.number, title: resource.title, ...news }]
      : []
  })
}
