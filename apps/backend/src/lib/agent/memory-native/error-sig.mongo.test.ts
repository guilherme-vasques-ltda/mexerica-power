// Error signatures against a real MongoDB: written at publication, matched
// exactly at search, never across teams, states or excluded sources.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { digest, settings } from '@/mexerica/memory-control/settings'

import { computeErrorSig } from './error-sig'
import {
  searchTeamPlaybooks,
  setupTeamMemoryIndexes,
  teamMemories,
  teamMemoryProposals,
} from './store'
import { exactErrorMatches } from './store/error-sig-search'
import { savePlaybook } from './store/publication'

import type { AgentTeamMemory, PlaybookStatus } from './types'

const userId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const otherTeamId = crypto.randomUUID()
const viewer = { userId }
const seenError =
  "ENOENT: no such file or directory, open '/home/ana/shop/src/config.json' (build 7c1e9a40b2)"
const sameErrorElsewhere =
  "ENOENT: no such file or directory, open 'C:\\work\\api\\config.json' (build 0d4f88a1c9e3)"
const sig = computeErrorSig(seenError)!

function book(
  title: string,
  options: {
    team?: string
    status?: PlaybookStatus
    errorSigs?: string[]
    conversationId?: string
    signals?: string[]
  } = {},
): AgentTeamMemory {
  const _id = new ObjectId()
  const at = new Date()

  return {
    _id,
    teamId: options.team ?? teamId,
    lineageId: _id.toHexString(),
    revision: 1,
    status: options.status ?? 'active',
    gene: {
      title,
      triggerSignals: options.signals ?? [],
      investigationPath: [],
      traps: [],
      doNotUseWhen: [],
    },
    capsules: [
      {
        outcome: 'confirmed',
        problem: title,
        actions: [],
        verification: [],
        conversationId: options.conversationId ?? crypto.randomUUID(),
        toolCallIds: [],
        authorUserId: userId,
        observedAt: at,
      },
    ],
    createdBy: userId,
    createdAt: at,
    updatedBy: userId,
    updatedAt: at,
    ...(options.errorSigs ? { errorSigs: options.errorSigs } : {}),
  }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('error signatures with MongoDB', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !config.mongoDb.includes('test'))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    await setupTeamMemoryIndexes()
  })
  afterAll(async () => {
    await teamMemories().deleteMany({ teamId: { $in: [teamId, otherTeamId] } })
    await teamMemoryProposals().deleteMany({ teamId })
    await settings().deleteMany({ teamId })
    await closeDb()
  })

  test('publishing a Playbook stores the signatures of its problem, cause and signals', async () => {
    const conversationId = crypto.randomUUID()
    const published = await savePlaybook({
      teamId,
      userId,
      conversationId,
      playbook: {
        title: 'Missing config after checkout',
        triggerSignals: ['ENOENT config.json', 'ENOENT config.json'],
        investigationPath: [{ action: 'List the folder', check: 'config.json exists' }],
        traps: [],
        doNotUseWhen: [],
      },
      caseRecord: {
        outcome: 'confirmed',
        problem: seenError,
        rootCause: 'The example config was never copied',
        actions: ['Copy the example config'],
        verification: ['Build passes'],
        conversationId,
        toolCallIds: [],
        authorUserId: userId,
        observedAt: new Date(),
      },
    })

    expect(published.ok).toBe(true)
    const stored = await teamMemories().findOne({
      teamId,
      'gene.title': 'Missing config after checkout',
    })

    expect(stored?.errorSigs).toEqual([
      sig,
      computeErrorSig('The example config was never copied')!,
      computeErrorSig('ENOENT config.json')!,
    ])
  })

  test('the same error from another folder finds that Playbook first', async () => {
    await teamMemories().insertOne(
      book('ENOENT no such file or directory config json open loader', {
        signals: ['ENOENT', 'no such file or directory', 'config json open'],
      }),
    )
    const hits = await searchTeamPlaybooks(teamId, sameErrorElsewhere, viewer)

    expect(hits[0]?.title).toBe('Missing config after checkout')
    expect(hits.map((hit) => hit.title)).toContain(
      'ENOENT no such file or directory config json open loader',
    )
  })

  test('exact matches never cross teams, inactive states or sources the person excluded', async () => {
    const excluded = crypto.randomUUID()

    await teamMemories().insertMany([
      book('Other team', { team: otherTeamId, errorSigs: [sig] }),
      book('Under review', { status: 'needs_review', errorSigs: [sig] }),
      book('Superseded', { status: 'superseded', errorSigs: [sig] }),
      book('Removed', { status: 'rejected', errorSigs: [sig] }),
      book('From an excluded task', { errorSigs: [sig], conversationId: excluded }),
    ])
    await settings().updateOne(
      { _id: digest(userId, teamId) },
      { $set: { teamId, temporaryTasks: [excluded] } },
      { upsert: true },
    )
    const exact = await exactErrorMatches(teamId, sameErrorElsewhere, viewer, { gene: 1 }, 10)

    expect(exact.map((doc) => doc.gene.title)).toEqual(['Missing config after checkout'])
    await settings().updateOne({ _id: digest(userId, teamId) }, { $set: { paused: true } })
    expect(await exactErrorMatches(teamId, sameErrorElsewhere, viewer, { gene: 1 }, 10)).toEqual([])
    await settings().updateOne({ _id: digest(userId, teamId) }, { $set: { paused: false } })
  })

  test('Playbooks saved before signatures are still found by keywords', async () => {
    await teamMemories().insertOne(book('Flaky websocket reconnect', { signals: ['websocket'] }))
    const hits = await searchTeamPlaybooks(teamId, 'websocket reconnect', viewer)

    expect(hits.map((hit) => hit.title)).toContain('Flaky websocket reconnect')
  })

  test('the signature index is partial, so old documents carry no entry', async () => {
    const indexes = await teamMemories().listIndexes().toArray()
    const index = indexes.find((spec) => spec.key?.errorSigs === 1)

    expect(index?.key).toEqual({ teamId: 1, status: 1, errorSigs: 1 })
    expect(index?.partialFilterExpression).toEqual({ errorSigs: { $exists: true } })
  })
})
