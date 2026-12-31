// Saving the book: a person writes over the revision they read, an automatic run over its lease,
// and every change a reader can notice leaves a version with its pages and blocks.
import { randomUUID } from 'node:crypto'

import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { CREATION, WIKI_LIMITS, diffBlocks } from './schema'
import { WIKI_LEASE_MS, prepareWikiStore, projectWikis, projectWikiVersions } from './store'

import type { WikiBook, WikiDoc, WikiPage, WikiVersionDoc, WikiWhy } from './schema'

type WikiProgress = Pick<
  WikiDoc,
  | 'locale'
  | 'heads'
  | 'headEtags'
  | 'itemsAt'
  | 'brief'
  | 'toWrite'
  | 'toName'
  | 'waiting'
  | 'tokens'
>

export type SaveInput = {
  teamId: string
  projectId: string
  now: Date
  when: { revision: number } | { lease: string }
  author: string
  reasons: string[]
  undoOf?: number
  /** Keeps no version: the book is still being written. */
  draft?: boolean
  /** Runs again if the transaction is retried, so it only reads what it is given. */
  apply: (current: WikiDoc) => WikiBook & {
    why?: WikiWhy
    set?: { [K in keyof WikiProgress]?: WikiProgress[K] | undefined }
  }
}
export type SaveResult = { ok: true; doc: WikiDoc } | { ok: false; reason: 'gone' | 'conflict' }

const shape = (pages: readonly WikiPage[]) =>
  JSON.stringify(pages.map(({ changedAt: _changedAt, ...page }) => page))

/** The Wiki after a save, and the version it leaves. `last` is the newest version there is. */
export function nextSave(
  current: WikiDoc,
  last: WikiBook | null,
  input: SaveInput,
): { doc: WikiDoc; version?: WikiVersionDoc } {
  const { teamId, projectId, now, draft, when } = input
  const { why, set, ...next } = input.apply(current)

  if (next.blocks.length > WIKI_LIMITS.blocks || next.pages.length > WIKI_LIMITS.pages)
    throw new AppError(409, 'project_wiki_full', 'The project Wiki is full')
  // An automatic run saves drafts on the way: its version tells what changed since the last one.
  const before = ('lease' in when && last) || current
  const touched = new Set(diffBlocks(current.blocks, next.blocks).map((change) => change.page))
  const pages = next.pages.map((page) =>
    touched.has(page.id) ? { ...page, changedAt: now } : page,
  )
  const creation = current.revision === 0
  const changes = creation ? [] : diffBlocks(before.blocks, next.blocks, why)
  const versioned =
    !draft && (creation || changes.length > 0 || shape(before.pages) !== shape(pages))
  const revision = versioned ? current.revision + 1 : current.revision
  const fields: Record<string, unknown> = {
    ...current,
    ...set,
    pages,
    blocks: next.blocks,
    revision,
    updatedAt: now,
    ...('lease' in when && current.lease
      ? { lease: { ...current.lease, until: new Date(now.getTime() + WIKI_LEASE_MS) } }
      : {}),
  }
  const doc = Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  ) as WikiDoc

  return {
    doc,
    ...(versioned
      ? {
          version: {
            _id: randomUUID(),
            teamId,
            projectId,
            revision,
            pages,
            blocks: next.blocks,
            author: input.author,
            reasons: creation ? [CREATION] : input.reasons,
            changes,
            ...(input.undoOf ? { undoOf: input.undoOf } : {}),
            at: now,
          },
        }
      : {}),
  }
}

export async function saveBook(input: SaveInput): Promise<SaveResult> {
  await prepareWikiStore()
  const { teamId, projectId, when } = input
  const key = { _id: projectId, teamId }
  let result: SaveResult = { ok: false, reason: 'gone' }

  await withTransaction(async (session) => {
    result = { ok: false, reason: 'gone' }
    const current = await projectWikis().findOne(key, { session })

    if (!current || ('lease' in when && current.lease?.id !== when.lease)) return
    if ('revision' in when && current.revision !== when.revision) {
      result = { ok: false, reason: 'conflict' }

      return
    }
    const last = await projectWikiVersions().findOne(
      { teamId, projectId, revision: current.revision },
      { session },
    )
    const { doc, version } = nextSave(current, last, input)

    await projectWikis().replaceOne(key, doc, { session })
    if (version) {
      await projectWikiVersions().insertOne(version, { session })
      await projectWikiVersions().deleteMany(
        { teamId, projectId, revision: { $lte: version.revision - WIKI_LIMITS.versions } },
        { session },
      )
    }
    result = { ok: true, doc }
  })

  return result
}
