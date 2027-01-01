// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { connectDb, closeDb } from '@/lib/db'
import { digest, settings } from '@/mexerica/memory-control/settings'
import * as host from '@/mexerica/memory-hybrid/encoder'

import { setupTeamMemoryIndexes } from './store/indexes'
import { personalRecall } from './store/personal-recall'
import { searchMemoryRecords, searchTeamPlaybooks } from './store/search'
import { agentMemories, teamMemories } from './store/shared'
import { createMemoryGetTool } from './tools-get'

import type { AgentMemoryRecord, AgentTeamMemory } from './types'

const userId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const owner = { userId, teamId }
const key = digest(userId, teamId)
const directory = config.memoryEncoderDir
const phrase = 'Where are purchases recorded?'
const answer = 'O histórico de pedidos está na base principal.'
const changes: string[][] = []
let before: (texts: string[]) => Promise<void>
let result: (text: string) => number[]
let spy: { mockRestore(): void }

function vector(similarity = 1) {
  const values = Array<number>(384).fill(0)

  values[0] = similarity
  values[1] = Math.sqrt(1 - similarity * similarity)

  return values
}

function record(extra: Partial<AgentMemoryRecord> = {}): AgentMemoryRecord {
  return {
    _id: new ObjectId(),
    teamId,
    scope: 'personal',
    ownerUserId: userId,
    conversationId: 'safe',
    text: answer,
    type: 'fact',
    categories: ['sales'],
    source: 'save_memory',
    createdAt: new Date(),
    updatedAt: new Date(),
    revision: 1,
    ...extra,
  }
}

function playbook(title: string, conversationId: string): AgentTeamMemory {
  const _id = new ObjectId()

  return {
    _id,
    teamId,
    lineageId: _id.toHexString(),
    revision: 1,
    status: 'active',
    updatedAt: new Date(),
    createdAt: new Date(),
    createdBy: userId,
    updatedBy: userId,
    gene: { title, triggerSignals: ['ERP'], investigationPath: [], traps: [], doNotUseWhen: [] },
    capsules: [
      {
        conversationId,
        authorUserId: userId,
        problem: 'private case',
        actions: [],
        verification: [],
        outcome: 'confirmed',
        observedAt: new Date(),
        toolCallIds: [],
      },
    ],
  }
}

const search = (query = phrase) =>
  searchMemoryRecords(userId, teamId, query, 5, {
    scope: 'personal',
    tags: ['sales'],
    sessionId: 'task',
  })

describe.skipIf(!process.env.TEST_MONGODB_URI)('local hybrid retrieval on MongoDB', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/iu.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    await setupTeamMemoryIndexes()
  })
  beforeEach(async () => {
    changes.length = 0
    before = async () => {}
    result = () => vector()
    config.memoryEncoderDir = '/local/mock'
    spy = spyOn(host, 'localEncoder').mockReturnValue({
      close() {},
      async encode(texts) {
        changes.push(texts)
        await before(texts)

        return texts.map(result)
      },
    })
    await settings().insertOne({
      _id: key,
      ...owner,
      paused: false,
      ignoredSources: ['hidden'],
      temporaryTasks: ['temp'],
      revision: 1,
      reviewEnabled: false,
    })
  })
  afterEach(async () => {
    config.memoryEncoderDir = directory
    spy.mockRestore()
    await settings().deleteOne({ _id: key })
    await agentMemories().deleteMany({ $or: [{ teamId }, { ownerUserId: userId }] })
    await teamMemories().deleteMany({ teamId })
  })
  afterAll(closeDb)
  test('expands a phrase before discarding common words, with and without the encoder', async () => {
    const duty = record({ text: 'O plantão começa amanhã.' })

    await agentMemories().insertMany([duty, record({ text: 'O almoço da sexta mudou.' })])
    result = (text) => vector(text === 'on call rotation' || text === 'mapa da floresta' ? 1 : 0.1)
    for (const dir of ['/local/mock', undefined]) {
      config.memoryEncoderDir = dir
      expect((await search('on call rotation')).map((row) => row.text)).toEqual([duty.text])
      expect(await search('mapa da floresta')).toEqual([])
    }
  })

  test('applies all source, task, owner, tag, status and scope filters before encoding', async () => {
    const visible = record()
    const blocked: Partial<AgentMemoryRecord>[] = [
      { teamId: 'elsewhere' },
      { ownerUserId: 'other' },
      { restrictedToSessionId: 'elsewhere' },
      { categories: ['other'] },
      { scope: 'team', ownerUserId: null },
      { feedback: 'wrong' },
      { disabledAt: new Date() },
      { forgottenAt: new Date() },
      { validUntil: new Date(1) },
      { conversationId: 'hidden' },
      { conversationId: 'temp' },
    ]

    await agentMemories().insertMany([
      visible,
      ...blocked.map((x) => record({ ...x, text: 'Not visible' })),
    ])
    expect((await search()).map((x) => x.text)).toEqual([answer])
    expect(changes.flat()).toEqual([phrase, answer])
    expect(await agentMemories().countDocuments({ teamId, hybridVector: { $exists: true } })).toBe(
      1,
    )
    const cached = await agentMemories().findOne({ _id: visible._id })

    expect(cached?.updatedAt).toEqual(visible.updatedAt)
    expect(cached?.hybridVector?.data).toBeString()
    expect((await search())[0]).not.toHaveProperty('hybridVector')
    expect(changes.flat()).toEqual([phrase, answer, phrase])
    config.memoryEncoderDir = undefined
    expect((await search('pedidos'))[0]).not.toHaveProperty('hybridVector')
    expect(await search()).toEqual([])
  })
  test('a removed, edited or ignored record cannot be indexed or returned by a slow search', async () => {
    const removed = record()
    const edited = record()
    const ignored = record({ conversationId: 'mute' })

    await agentMemories().insertMany([removed, edited, ignored])
    before = async (texts) => {
      if (!texts.includes(answer)) return
      await agentMemories().deleteOne({ _id: removed._id })
      await agentMemories().updateOne(
        { _id: edited._id },
        { $set: { text: 'New subject' }, $inc: { revision: 1 } },
      )
      await settings().updateOne({ _id: key }, { $push: { ignoredSources: 'mute' } })
    }
    expect(await search()).toEqual([])
    expect(await agentMemories().countDocuments({ teamId, hybridVector: { $exists: true } })).toBe(
      0,
    )
  })
  test('failed, malformed or weak inference preserves keyword matches and real misses', async () => {
    await agentMemories().insertOne(record())
    before = async () => {
      throw new Error('model offline')
    }
    expect((await search('pedidos'))[0]?.text).toBe(answer)
    before = async () => {}
    result = () => [NaN]
    expect((await search('pedidos'))[0]?.text).toBe(answer)
    result = (text) => vector(text === answer ? 0.12 : 1)
    expect(await search()).toEqual([])
    expect((await search('pedidos'))[0]?.text).toBe(answer)
  })
  test('paused tasks bypass even query encoding; a pause in flight suppresses both branches', async () => {
    await agentMemories().insertOne(record())
    before = async () => {
      await settings().updateOne({ _id: key }, { $set: { paused: true } })
    }
    expect(await search('pedidos')).toEqual([])
    changes.length = 0
    expect(await search()).toEqual([])
    expect(changes).toEqual([])
  })
  test('Playbooks expose summaries only and never embed cases, removed or excluded sources', async () => {
    const first = playbook('Vendas', 'safe')
    const second = playbook('Secret', 'hidden')

    await teamMemories().insertMany([
      first,
      second,
      { ...playbook('retired', 'safe'), status: 'rejected' },
    ])
    const found = await searchTeamPlaybooks(teamId, phrase, owner)

    expect(found.map((x) => x.title)).toEqual(['Vendas'])
    expect(changes.flat()).toEqual([phrase, 'Vendas ERP'])
    expect(found[0]).not.toHaveProperty('hybridVector')
    await teamMemories().updateOne({ _id: first._id }, { $unset: { hybridVector: '' } })
    before = async (texts) => {
      if (texts.includes('Vendas ERP'))
        await teamMemories().updateOne({ _id: first._id }, { $set: { status: 'rejected' } })
    }
    expect(await searchTeamPlaybooks(teamId, phrase, owner)).toEqual([])
    expect((await teamMemories().findOne({ _id: first._id }))?.hybridVector).toBeUndefined()
  })
  test('memory_get respects explicit personal narrowing and reports only the final hits', async () => {
    const play = playbook('Instruções', 'safe')
    const item = record()

    await agentMemories().insertMany([
      item,
      record({ scope: 'team', ownerUserId: null, text: 'Team fact' }),
    ])
    await teamMemories().insertOne(play)
    const observed: string[] = []
    const tool = createMemoryGetTool({
      ...owner,
      onMemoryFetched: (id) => {
        observed.push(id)
      },
    })
    const response = await tool.execute!(
      { label: 'test', query: phrase, scope: 'personal' },
      { toolCallId: 'test', messages: [], context: {} },
    )

    expect(response).toMatchObject({ results: [{ text: answer }] })
    expect(JSON.stringify(response)).not.toContain('hybridVector')
    expect(changes.flat()).toEqual([phrase, answer])
    for (const [row, scope] of [
      [item, 'team'],
      [play, 'personal'],
    ] as const) {
      const denied = await tool.execute!(
        { label: 'test', memoryId: row._id.toHexString(), scope },
        { toolCallId: 'test', messages: [], context: {} },
      )

      expect(denied).toEqual({ ok: false, error: 'memory not found' })
    }
    expect(observed).toEqual([item._id.toHexString()])
  })
  test('says whether words, meaning or both found each memory, keeping the order', async () => {
    const words = record({ text: 'Os pedidos antigos ficam no arquivo.' })
    const meaning = record({ text: 'Compras registradas no ERP.' })
    const both = record({ text: 'Os pedidos novos ficam na base.' })

    await agentMemories().insertMany([words, meaning, both])
    result = (text) => vector(text === words.text ? 0.1 : 1)
    const found = await search('pedidos')

    expect(Object.fromEntries(found.map((x) => [x.text, x.matchedBy]))).toEqual({
      [words.text]: 'text',
      [meaning.text]: 'meaning',
      [both.text]: 'both',
    })
    expect(found[0]?.text).toBe(both.text)

    const observed: unknown[] = []
    const tool = createMemoryGetTool({
      ...owner,
      onMemoryFetched: (id, _kind, _scope, _label, matchedBy) => {
        observed.push([id, matchedBy])
      },
    })
    const response = await tool.execute!(
      { label: 'test', query: 'pedidos', scope: 'personal' },
      { toolCallId: 'test', messages: [], context: {} },
    )

    expect(observed).toContainEqual([meaning._id.toHexString(), 'meaning'])
    expect(JSON.stringify(response)).toContain('"matchedBy":"both"')
    expect(JSON.stringify(response)).not.toContain('"score"')
  })
  test('without an encoder, or when it fails, every match is by words', async () => {
    await agentMemories().insertMany([record(), record({ text: 'Outros pedidos.' })])
    before = async () => {
      throw new Error('model offline')
    }
    expect((await search('pedidos')).map((x) => x.matchedBy)).toEqual(['text', 'text'])
    config.memoryEncoderDir = undefined
    expect((await search('pedidos')).map((x) => x.matchedBy)).toEqual(['text', 'text'])
  })
  test('a single ticket must match before applying the two automatic slots', async () => {
    const exact = record({ text: 'TR-25. Liberado.', recallTerms: ['liberado'] })
    const near = ['TR-251', 'XTR-25', 'TR-25.1', 'TR-25-A'].map((code) =>
      record({ text: code, recallTerms: ['xtr'] }),
    )

    await agentMemories().insertMany([
      exact,
      ...near,
      record({ text: 'TR-25 sem consentimento' }),
      record({ text: 'TR-25 oculto', conversationId: 'hidden', recallTerms: ['oculto'] }),
    ])
    const recall = (query: string) => personalRecall({ ...owner, query })

    expect((await recall('tr-25')).map((item) => item.text)).toEqual([exact.text])
    expect((await recall('Status TR-25, prazo tr-25?')).map((item) => item.text)).toEqual([
      exact.text,
    ])
    expect(await recall('Qual o status do TR-26?')).toEqual([])
    expect(await recall('/abrir TR-25')).toEqual([])
    expect(changes).toEqual([])
  })

  test('the numeric term narrows candidates without granting access to a similar ticket', async () => {
    const visible = record({ title: 'Lote [XY-0012]', text: 'Aprovado.', recallTerms: ['lote'] })
    const hidden = record({
      text: 'XY-0012 restrito',
      restrictedToSessionId: 'elsewhere',
      recallTerms: ['lote'],
    })
    const near = ['ZZ-0012', 'XY-0012.3', 'XY-0012-A', 'XY-12', 'XY-00120'].map((text) =>
      record({ text, recallTerms: ['lote'] }),
    )

    await agentMemories().insertMany([
      visible,
      hidden,
      record({ text: 'XY-0012 sem adesão' }),
      ...near,
    ])
    const results = await personalRecall({ ...owner, query: 'Status do xy-0012?' })

    expect(results.map((item) => item.text)).toEqual([visible.text])
  })

  test('explicit negation keeps literal matches without consulting the encoder', async () => {
    const policy = record({ text: 'O depósito não aceita vidros.' })

    const opposite = record({ text: 'A oficina aceita vidros.' })

    await agentMemories().insertMany([policy, opposite])
    for (const query of [
      'Quem não aceita vidros?',
      'quem nao aceita vidros',
      'not accepting vidros',
      'sem vidros',
      'without vidros',
      "I don't accept vidros",
      'I can’t accept vidros',
    ]) {
      expect((await search(query)).map((row) => row.text)).toContain(policy.text)
    }
    expect(changes).toEqual([])
  })

  test('automatic recall is opt-in, stricter, limited to two and separate from profile', async () => {
    const shown = record({ recallTerms: ['pedidos'] })

    await agentMemories().insertMany([
      shown,
      record({ profileSlot: 0, text: 'Fixed' }),
      record({ text: 'Manual' }),
      record({ recallTerms: ['other'], text: 'Other' }),
    ])
    result = (text) => vector(text === 'Other' ? 0.5 : 1)
    const results = await personalRecall({ ...owner, query: phrase })

    expect(results.map((x) => x.text)).toEqual(['Fixed', answer])
    expect(changes.flat()).not.toContain('Manual')
    expect(changes.flat()).not.toContain('Fixed')
    await agentMemories().updateOne({ _id: shown._id }, { $unset: { recallTerms: '' } })
    expect((await personalRecall({ ...owner, query: phrase })).map((x) => x.text)).toEqual([
      'Fixed',
    ])
  })
  test('a failed incremental batch preserves cached matches that still pass live access', async () => {
    await agentMemories().insertOne(record())
    expect(await search()).toHaveLength(1)
    await agentMemories().insertOne(record({ text: 'New candidate' }))
    before = async (texts) => {
      if (texts.includes('New candidate')) throw new Error('timeout')
    }
    expect((await search()).map((x) => x.text)).toEqual([answer])
  })
})
