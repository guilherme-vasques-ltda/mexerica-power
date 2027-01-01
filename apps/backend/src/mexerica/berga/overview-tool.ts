import { overviewQueues } from './agent-queues'
import { berga } from './hooks'
import { bergaProjects } from './project-bots'
import { toldRequests } from './told-requests'

type Reader = {
  scope: { teamId: string; userId: string }
  actor: { sessionId: string }
}

/** What Berga reads before it chooses who does the work. */
export async function overview({ scope, actor }: Reader) {
  const { towerPage, catalogBerga, listBergaOverviewRequests, bergaBrief } = berga()
  const [page, bots, { requests, more }, brief, guide, projects] = await Promise.all([
    towerPage(scope, undefined, true),
    catalogBerga(scope, { forAgent: true }),
    listBergaOverviewRequests({ ...scope, sessionId: actor.sessionId }),
    bergaBrief(scope, { forAgent: true }),
    berga().delegationGuide?.(scope) ?? null,
    bergaProjects(scope),
  ])

  return {
    bots,
    ...projects,
    queues: await overviewQueues(scope, bots),
    requests: await toldRequests(actor.sessionId, requests.slice(0, 12)),
    recent: page.items.slice(0, 16).map(({ sessionId, title, status, botName, updatedAt }) => ({
      sessionId,
      title,
      status,
      botName,
      updatedAt,
    })),
    more: more || Boolean(page.nextCursor) || page.items.length > 16 || requests.length > 12,
    brief: brief.items.slice(0, 5),
    ...(guide ? { delegationGuide: guide } : {}),
  }
}
