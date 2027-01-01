// The page a person reads: only what every source of it lets them see, without counts or hints of
// what stayed hidden, plus the latest changes and the repositories a GitHub account would open.
import { canEditProject } from '../access'

import { wikiEyes } from './access'
import { closedRepos } from './gaps'
import { CREATION, WIKI_LIMITS, sourcesOf } from './schema'
import { usedToday } from './store'

import type { ProjectDoc } from '../schema'
import type { ProjectActor } from '../service'
import type { WikiBlock, WikiDoc, WikiOutdated, WikiPage } from './schema'
import type { WikiVersionHead } from './store'

const pageView = ({ changedAt, ...page }: WikiPage) => ({
  ...page,
  changedAt: changedAt.toISOString(),
})

const outdatedView = ({ at, sources: _sources, ...outdated }: WikiOutdated) => ({
  ...outdated,
  at: at.toISOString(),
})

export const blockView = ({ outdated, ...block }: WikiBlock) => ({
  ...block,
  ...(outdated ? { outdated: outdatedView(outdated) } : {}),
})

export async function wikiView(
  project: ProjectDoc,
  actor: ProjectActor,
  doc: WikiDoc | null,
  versions: readonly WikiVersionHead[],
  now: Date,
) {
  const book = doc ?? { pages: [], blocks: [] }
  const reasons = versions.flatMap((row) => row.changes.flatMap((change) => change.sources ?? []))
  const eyes = await wikiEyes(project, actor.userId, [...sourcesOf(book), ...reasons])
  const shown = eyes.book(book)
  const blocks = new Map(shown.blocks.map((block) => [block.id, block]))
  const toWrite = new Set(doc?.toWrite)
  const waiting = shown.pages.filter((page) => toWrite.has(page.id)).length
  const auto = doc?.auto ?? { on: false, userId: '', perDay: WIKI_LIMITS.defaultPerDay }
  const mine = Boolean(auto.userId) && auto.userId === actor.userId
  // When a page this person sees last changed; the record itself also moves for work still to do.
  const latest = shown.pages.reduce<Date | undefined>(
    (last, { changedAt }) => (last && last >= changedAt ? last : changedAt),
    undefined,
  )
  const why = doc?.pending?.until && doc.pending.until > now ? doc.pending.why : undefined

  return {
    revision: doc?.revision ?? 0,
    state: doc?.state ?? 'idle',
    ...(doc?.error ? { error: doc.error } : {}),
    pending: Boolean(doc?.pending),
    ...(why && why !== 'queue' ? { waiting: why } : {}),
    ...(waiting || (doc?.revision === 0 && shown.pages.length)
      ? { progress: { done: shown.pages.length - waiting, total: shown.pages.length } }
      : {}),
    canEdit: canEditProject(project, actor.userId, actor.role),
    auto: {
      on: auto.on,
      perDay: auto.perDay,
      mine,
      ...(mine && auto.runtimeId ? { runtimeId: auto.runtimeId } : {}),
      ...(mine && auto.model ? { model: auto.model } : {}),
    },
    usedToday: usedToday(doc, now),
    pages: shown.pages.map(pageView),
    blocks: shown.blocks.map(blockView),
    closedRepos: await closedRepos(project, actor.userId, book, shown),
    changes: versions
      .filter((row) => !row.reasons.includes(CREATION))
      .flatMap((row) =>
        row.changes.flatMap((change) => {
          const block = change.kind === 'removed' ? undefined : blocks.get(change.id)

          return block
            ? [
                {
                  page: block.page,
                  ...(block.heading ? { heading: block.heading } : {}),
                  ...(change.reason && eyes.sees(change.sources ?? [])
                    ? { reason: change.reason }
                    : {}),
                  at: row.at.toISOString(),
                },
              ]
            : []
        }),
      )
      .slice(0, WIKI_LIMITS.recentChanges),
    ...(latest ? { updatedAt: latest.toISOString() } : {}),
  }
}
