import { withTransaction } from '@/lib/db'

import { lockMemoryPreferences, memoryAllowed } from '../../memory-control/settings'
import { actionUnavailable, councilChanged } from '../council/policy'
import { accessCouncilDocument } from '../council/service'
import { councils, documentKey, isOpen, scopeOf } from '../council/store'
import { readDirector } from '../director-store'

import { learn } from './learn'
import { destinations, publish, published } from './share'
import { schedule, watchChoices, watchState } from './watch'

import type { DecisionChange, Journal } from './policy'
import type { ProjectActor } from '../../projects/service'
import type { CouncilDocument, CouncilScope } from '../council/types'

export function journalKey(doc: CouncilDocument) {
  return { ...documentKey(doc), 'journal.sequence': doc.journal?.sequence ?? { $exists: false } }
}

export async function readJournal(scope: CouncilScope, id: string, now = new Date()) {
  const doc = await accessCouncilDocument(scope, id)
  const { journal, current } = doc
  const decision = journal?.history[0]
  const watch = decision?.version === current.version ? journal?.watch : undefined
  const [state, projects, choices, allowed, publication, director] = await Promise.all([
    watchState(doc, now),
    destinations(scope),
    watchChoices(scope),
    memoryAllowed(scope.userId, scope.teamId, doc.originSessionId),
    published(scope, journal?.publication),
    readDirector(scope),
  ])
  const lesson = director?.lessons?.find(
    (item) =>
      item.councilSource?.id === id &&
      item.councilSource.recordedAt.getTime() === decision?.recordedAt.getTime(),
  )

  return {
    sequence: journal?.sequence ?? 0,
    version: current.version,
    history: journal?.history ?? [],
    publication,
    projects,
    ...choices,
    memoryAllowed: allowed,
    lesson: lesson && { words: lesson.words, meaning: lesson.meaning, evidence: lesson.evidence },
    watch: watch && {
      condition: state === 'unavailable' ? undefined : watch.condition,
      until: watch.until,
      minutes: watch.minutes,
      state: state === 'ready' && !watch.seenAt ? 'waiting' : state,
    },
  }
}

export async function updateJournal(
  actor: ProjectActor,
  id: string,
  input: DecisionChange,
  now = new Date(),
) {
  const scope = scopeOf(actor)
  const doc = await accessCouncilDocument(scope, id)
  const { change, version, sequence } = input

  if (doc.current.version !== version || (doc.journal?.sequence ?? 0) !== sequence)
    throw councilChanged()
  const current = doc.current
  const old = doc.journal ?? { history: [], sequence: 0 }
  const next: Journal = { ...old, sequence: sequence + 1 }

  if (change.action === 'clear') {
    next.history = []
    delete next.watch
    delete next.publication
  } else if (change.action === 'record') {
    if (isOpen(current) || (!current.result && !current.opinions.a && !current.opinions.b))
      throw actionUnavailable()
    next.history = [
      {
        ...change.choice,
        version,
        recordedAt: now,
        recommendation: current.result?.recommendation,
      },
      ...old.history.slice(0, 11),
    ]
    delete next.watch
  } else {
    if (old.history[0]?.version !== version) throw councilChanged()
    if (change.action === 'dismiss') delete next.watch
    if (change.action === 'watch') next.watch = await schedule(doc, change, now)
  }
  await withTransaction(async (session) => {
    if (change.action === 'publish' || change.action === 'learn') {
      if (!(await lockMemoryPreferences(scope, doc.originSessionId, session)))
        throw actionUnavailable()
      if (change.action === 'publish') next.publication = await publish(actor, old, change, session)
      else await learn(doc, change, now, session)
    }
    const result = await councils().updateOne(
      journalKey(doc),
      { $set: { journal: next } },
      { session },
    )

    if (!result.matchedCount) throw councilChanged()
  })

  return readJournal(scope, id, now)
}
