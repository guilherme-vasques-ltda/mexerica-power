import { isProtectedMemory } from '@/lib/agent/memory-native/freshness'
import { allows, canonicalReviewText, sameMeaning } from '@/mexerica/memory-control/review-policy'
import { ownerOfRecord } from '@/mexerica/memory-control/unattended-guard'
import { fingerprint, unpack } from '@/mexerica/memory-hybrid/cache'
import { cosine, semanticQuery } from '@/mexerica/memory-hybrid/rank'

import { fileEvidenceTarget, verifyMissingFile } from './gardener-evidence'

import type { FileEvidence, FileFact, ReadPath } from './gardener-evidence'
import type { AgentMemoryRecord } from '@/lib/agent/memory-native/types'
import type { Owner, Preferences } from '@/mexerica/memory-control/settings'
import type { ProjectDoc } from '@/mexerica/projects/schema'

export type FixtureRow = Omit<AgentMemoryRecord, '_id'> & { id: string }
type Source = Owner & { id: string; privateTask: boolean; projectId?: string }
export type Snapshot = {
  owner: Owner
  enabled?: boolean
  teamMember: boolean
  preferences: Preferences
  reviewSeq: number
  rows: FixtureRow[]
  sources: Source[]
  projects: ProjectDoc[]
  facts: FileFact[]
}

type Similar = { kind: 'similar'; ids: [string, string] }
type MissingFile = { kind: 'missing-file'; id: string; before: string; after: string }
type Candidate =
  | { result: Similar; stamps: [string, string] }
  | { result: MissingFile; stamp: string; evidence: FileEvidence }

export type GardenerInput = {
  load: () => Promise<Snapshot>
  readPath: ReadPath
  signal: AbortSignal
}

const BATCH_SIZE = 32
const SIMILARITY = 0.9
const FILE_AGE_MS = 30 * 24 * 60 * 60 * 1_000
const unchanged = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

function fence(snapshot: Snapshot) {
  const { enabled, teamMember, preferences, reviewSeq, owner } = snapshot

  if (!enabled || !teamMember || !preferences.reviewEnabled || preferences.paused) return

  return JSON.stringify([owner.userId, owner.teamId, preferences.revision, reviewSeq])
}

function source(state: Snapshot, row: FixtureRow) {
  const { userId, teamId } = state.owner

  return state.sources.find(
    (s) =>
      s.privateTask && s.id === row.conversationId && s.userId === userId && s.teamId === teamId,
  )
}

function eligible(state: Snapshot, now: number) {
  return state.rows.slice(0, BATCH_SIZE).filter((row) => {
    const task = source(state, row)

    return (
      task &&
      allows(state.preferences, task.id) &&
      row.ownerUserId === state.owner.userId &&
      row.teamId === state.owner.teamId &&
      row.scope === 'personal' &&
      row.restrictedToSessionId === undefined &&
      !row.disabledAt &&
      !row.forgottenAt &&
      row.feedback !== 'wrong' &&
      (!row.validUntil || row.validUntil.getTime() > now) &&
      row.origin !== undefined &&
      row.origin !== 'legacy' &&
      ownerOfRecord(row) === 'bot' &&
      !isProtectedMemory(row)
    )
  })
}

const stamp = (row: FixtureRow) =>
  JSON.stringify([row.id, row.conversationId, row.revision, row.updatedAt, fingerprint(row.text)])

function similar(rows: FixtureRow[]): Candidate[] {
  const vectors = rows.flatMap((row) => {
    const text = row.text.trim()
    const vector =
      text.length <= 450 && semanticQuery(text) && unpack(fingerprint(text), row.hybridVector)

    return vector ? [{ row, vector, exact: canonicalReviewText(text) }] : []
  })
  const pairs: { score: number; a: FixtureRow; b: FixtureRow }[] = []

  for (const [index, left] of vectors.entries()) {
    for (const right of vectors.slice(index + 1)) {
      if (left.row.id === right.row.id || left.exact === right.exact) continue
      if (!sameMeaning(left.row.text, right.row.text)) continue
      const score = cosine(left.vector, right.vector)

      if (score >= SIMILARITY) pairs.push({ score, a: left.row, b: right.row })
    }
  }
  const used = new Set<string>()

  return pairs
    .sort((a, b) => b.score - a.score)
    .flatMap(({ a, b }) => {
      if (used.has(a.id) || used.has(b.id)) return []
      used.add(a.id)
      used.add(b.id)

      return [{ result: { kind: 'similar', ids: [a.id, b.id] }, stamps: [stamp(a), stamp(b)] }]
    })
}

function fileContext(state: Snapshot, row: FixtureRow) {
  const task = source(state, row)
  const project = state.projects.find(
    (p) => p._id === task?.projectId && p.teamId === state.owner.teamId,
  )
  const facts = state.facts.filter((f) => f.id === row.id)
  const fact = facts.length === 1 ? facts[0] : undefined

  if (
    !project ||
    !fact ||
    row.revision !== fact.memoryRevision ||
    fingerprint(row.text) !== fact.textHash ||
    !row.text.split(/[^a-zA-Z0-9_./-]+/u).includes(fact.path)
  )
    return
  const target = fileEvidenceTarget(state.owner, project, fact)

  return target && { target, commit: fact.lastKnownCommit, projectRevision: project.revision }
}

async function missing(
  state: Snapshot,
  row: FixtureRow,
  input: GardenerInput,
  now: number,
): Promise<Candidate | undefined> {
  if (row.type !== 'fact' || row.updatedAt.getTime() > now - FILE_AGE_MS) return
  const context = fileContext(state, row)

  if (!context) return
  const { target, commit, projectRevision } = context
  const evidence = await verifyMissingFile(
    target,
    commit,
    projectRevision,
    input.readPath,
    input.signal,
  )

  if (!evidence) return
  const { before, after } = evidence

  return {
    result: { kind: 'missing-file', id: row.id, before, after },
    stamp: stamp(row),
    evidence,
  }
}

async function select(state: Snapshot, input: GardenerInput, now: number) {
  const rows = eligible(state, now)
  const candidates = similar(rows)

  for (const row of rows) {
    const draft = await missing(state, row, input, now)

    if (draft) candidates.push(draft)
  }

  return candidates
}

function currentCandidate(state: Snapshot, rows: Map<string, FixtureRow>, candidate: Candidate) {
  if ('stamps' in candidate) {
    return candidate.result.ids.every((id, i) => {
      const row = rows.get(id)

      return row && stamp(row) === candidate.stamps[i]
    })
  }
  const row = rows.get(candidate.result.id)

  if (!row || stamp(row) !== candidate.stamp) return false
  const context = fileContext(state, row)
  const { before, after: _after, projectRevision, ...target } = candidate.evidence

  return unchanged(context, { target, commit: before, projectRevision })
}

export async function runGardener(input: GardenerInput): Promise<(Similar | MissingFile)[]> {
  try {
    input.signal.throwIfAborted()
    const initial = structuredClone(await input.load())
    const expected = fence(initial)

    if (!expected) return []
    const candidates = await select(initial, input, Date.now())

    if (!candidates.length) return []
    input.signal.throwIfAborted()
    const current = structuredClone(await input.load())

    if (fence(current) !== expected) return []
    const verified = await select(current, input, Date.now())

    input.signal.throwIfAborted()
    const final = await input.load()

    input.signal.throwIfAborted()
    if (fence(final) !== expected) return []
    const rows = new Map(eligible(final, Date.now()).map((row) => [row.id, row]))

    return candidates
      .filter(
        (draft) =>
          verified.some((next) => unchanged(draft, next)) && currentCandidate(final, rows, draft),
      )
      .map((d) => d.result)
  } catch (error) {
    if (input.signal.aborted) return []
    throw error
  }
}
