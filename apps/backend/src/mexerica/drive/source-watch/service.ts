import { createHash, randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { canReadPinnedPage, pinPageReading, readPinnedPage } from '@/mexerica/research/pinned-page'

import { sameHeads, proposalsFor } from './documents'
import { fingerprint, findProposal, observedFact, olderValues } from './fact'

import type { WatchDocuments } from './documents'
import type { SourceWatch, SourceWatchStore, WatchOwner } from './store'
import type { ResearchRunDeps } from '@/mexerica/research/run'
import type { ResearchService } from '@/mexerica/research/services'

type CreateWatch = {
  botId: string
  documentIds: string[]
  statement: string
  url: string
  service: ResearchService
}

export type WatchDeps = {
  store: SourceWatchStore
  docs: WatchDocuments
  research: ResearchRunDeps
}

type Approval = { documentId: string; revision: string; version: number; sequence: number }

const lost = () => new AppError(404, 'not_found', 'Source watch unavailable')
const changed = () =>
  new AppError(409, 'drive_version_conflict', 'The source watch or document changed')
const LEASE_MS = 3 * 60_000
const ownerOf = ({ teamId, userId }: SourceWatch): WatchOwner => ({ teamId, userId })

async function liveHeads(deps: WatchDeps, watch: SourceWatch) {
  return deps.docs.capture(ownerOf(watch), watch.botId, watch.documentIds).catch(() => null)
}

async function liveSource(deps: WatchDeps, watch: SourceWatch) {
  return canReadPinnedPage(deps.research, watch.pin.bot, watch.pin)
}

const summary = (watch: SourceWatch) => ({
  id: watch._id,
  revision: watch.revision,
  url: watch.pin.url,
  service: watch.pin.access.service,
  label: watch.latest?.excerpt,
})

export async function listWatches(deps: WatchDeps, owner: WatchOwner) {
  return (await deps.store.list(owner)).map(summary)
}

async function get(deps: WatchDeps, owner: WatchOwner, id: string) {
  const watch = await deps.store.get(owner, id)

  if (!watch) throw lost()

  return watch
}

export async function showWatch(deps: WatchDeps, owner: WatchOwner, id: string) {
  const watch = await get(deps, owner, id)
  const now = deps.research.now()

  if (watch.pending && now.getTime() - watch.pending.at.getTime() > LEASE_MS) {
    await deps.store.complete(watch, watch.pending.id, {
      previous: watch.previous,
      last: { status: 'unavailable', checkedAt: now.toISOString(), calls: 0, usageUnknown: true },
    })

    return showWatch(deps, owner, id)
  }
  const heads = await liveHeads(deps, watch)
  const base = { ...summary(watch), last: watch.last, proposals: [] }

  if (!heads || !(await liveSource(deps, watch))) return { ...base, status: 'blocked' as const }
  if (watch.pending) return { ...base, status: 'checking' as const }
  const proposals = await proposalsFor(heads, watch, deps.docs.read).catch(() => null)
  const current = await deps.store.get(owner, id)
  const after = await liveHeads(deps, watch)

  if (
    !proposals ||
    current?.revision !== watch.revision ||
    current.pending ||
    !after ||
    !sameHeads(heads, after) ||
    !(await liveSource(deps, watch))
  )
    return { ...base, status: 'unavailable' as const }

  return {
    ...base,
    status: watch.last?.status === 'unavailable' ? ('unavailable' as const) : ('ready' as const),
    evidence: watch.latest,
    proposals,
  }
}

export async function createWatch(deps: WatchDeps, owner: WatchOwner, input: CreateWatch) {
  const documentIds = [...new Set(input.documentIds)].sort((a, b) => a.localeCompare(b))
  const context = fingerprint(input.statement)

  if (!context)
    throw new AppError(422, 'invalid_input', 'Enter one statement with a value and its context')
  if (!(await deps.docs.capture(owner, input.botId, documentIds))) throw lost()
  const bot = { ...owner, sessionId: input.botId }
  const pin = await pinPageReading(deps.research, bot, input.url)

  if (!pin || pin.access.service !== input.service) throw lost()
  const _id = createHash('sha256')
    .update(JSON.stringify([owner, input.botId, pin.url, context, documentIds]))
    .digest('hex')
  const watch: SourceWatch = {
    ...owner,
    _id,
    botId: input.botId,
    documentIds,
    context,
    pin,
    revision: randomUUID(),
    previous: [],
    createdAt: deps.research.now(),
  }

  if (!(await deps.store.create(watch))) return showWatch(deps, owner, _id)
  if (await deps.research.deletionPending(owner.userId)) {
    await deps.store.stop(owner, _id)
    throw lost()
  }

  return checkWatch(deps, owner, _id, watch.revision)
}

export async function checkWatch(deps: WatchDeps, owner: WatchOwner, id: string, revision: string) {
  const watch = await get(deps, owner, id)

  if (watch.revision !== revision || watch.pending) return showWatch(deps, owner, id)
  const heads = await liveHeads(deps, watch)

  if (!heads || !(await liveSource(deps, watch))) return showWatch(deps, owner, id)
  const readable = await Promise.all(heads.map(deps.docs.read)).then(
    () => true,
    () => false,
  )

  if (!readable)
    return { ...(await showWatch(deps, owner, id)), status: 'unavailable' as const, proposals: [] }
  const pending = { id: randomUUID(), at: deps.research.now() }

  if (!(await deps.store.claim(watch, pending))) return showWatch(deps, owner, id)
  const authorize = async () => {
    const current = await deps.store.get(owner, id)
    const after = await liveHeads(deps, watch)

    return (
      current?.revision === revision &&
      current.pending?.id === pending.id &&
      Boolean(after && sameHeads(heads, after))
    )
  }
  const read = await readPinnedPage(
    deps.research,
    watch.pin.bot,
    { sessionId: watch.botId, turnKey: `source-watch:${pending.id}` },
    watch.pin,
    authorize,
  )
  const observation =
    read.status === 'read' && !read.truncated ? observedFact(read.text, watch.context) : null
  const { checkedAt, calls, usageUnknown } = read

  await deps.store.complete(watch, pending.id, {
    last: {
      status: observation ? 'observed' : 'unavailable',
      checkedAt,
      calls,
      ...(usageUnknown && { usageUnknown }),
    },
    latest: observation ? { ...observation, checkedAt } : watch.latest,
    previous:
      observation && watch.latest
        ? olderValues(watch.latest, observation, watch.previous)
        : watch.previous,
  })

  return showWatch(deps, owner, id)
}

export async function approveWatch(
  deps: WatchDeps,
  owner: WatchOwner,
  id: string,
  input: Approval,
) {
  const watch = await get(deps, owner, id)

  if (
    watch.revision !== input.revision ||
    watch.pending ||
    !watch.latest ||
    watch.last?.status !== 'observed' ||
    !(await liveSource(deps, watch))
  )
    throw changed()
  const heads = await liveHeads(deps, watch)
  const row = heads?.find((doc) => doc._id === input.documentId)

  if (!row || row.sequence !== input.sequence || row.head.version !== input.version) throw changed()
  const content = await deps.docs.read(row)
  const proposal = findProposal(content, watch.context, watch.previous, watch.latest)

  if (!proposal) throw changed()
  const { start, original, replacement } = proposal
  const next = content.slice(0, start) + replacement + content.slice(start + original.length)
  const version = await deps.docs.save(row, next, async (session) => {
    if (!(await liveSource(deps, watch)) || !(await deps.store.reserveApproval(watch, session)))
      throw changed()
  })

  return { version }
}
