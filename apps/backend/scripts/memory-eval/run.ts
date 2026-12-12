// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { spyOn } from 'bun:test'
import * as guidance from '@/mexerica/memory-guidance'

import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { setupPersonalRecallIndex } from '@/lib/agent/memory-native/store/indexes'
import { searchMemoryRecords } from '@/lib/agent/memory-native/store/search'
import { closeDb, connectDb, db } from '@/lib/db'
import { localEncoder, closeLocalEncoder } from '@/mexerica/memory-hybrid/encoder'

import cases from './cases.json'

// These are six topical groups of synthetic fixtures for the same real Mongo ranker.
// No customer data. A random namespace isolates the run inside a local test DB.
if (
  !/^mongodb:\/\/(?:127\.0\.0\.1|localhost):\d+\//.test(config.mongoUri) ||
  !/^nuphos_memory_eval_test$/.test(config.mongoDb)
)
  throw new Error('Use an isolated local nuphos_memory_eval_test database')
const baseline = process.argv.includes('--baseline')

const overflow = process.argv.includes('--overflow')
const scale = overflow || process.argv.includes('--scale')
const hybrid = process.argv.includes('--hybrid')

if (hybrid && baseline) throw new Error('Choose a single mode.')
if (!hybrid) config.memoryEncoderDir = undefined
if (baseline) spyOn(guidance, 'recallAlternatives').mockReturnValue([])
const byTopic: Record<string, number> = Object.fromEntries(
  Object.keys(cases).map((key) => [key, 0]),
)
const user = new ObjectId().toHexString()
const team = new ObjectId().toHexString()
const rows = Object.entries(cases).flatMap(([group, items]) =>
  items.map(([text, query], i) => ({
    group,
    text,
    query,
    id: new ObjectId(),
    split: i < 5 ? 'development' : 'heldOut',
  })),
)

await connectDb()
const records = db().collection('agent_memories')
const time: number[] = []
const hits = { development: 0, heldOut: 0 }
const top = []

try {
  await setupPersonalRecallIndex()
  const base = {
    scope: 'personal',
    ownerUserId: user,
    teamId: team,
    createdAt: new Date(),
    updatedAt: new Date(),
    categories: [],
    type: 'fact',
    source: 'save_memory',
  }

  await records.insertMany(
    rows.flatMap((r) => [
      { ...base, _id: r.id, text: r.text },
      { ...base, teamId: 'forbidden', text: r.query },
      { ...base, restrictedToSessionId: 'forbidden', text: r.query },
      { ...base, disabledAt: new Date(), text: r.query },
      { ...base, validUntil: new Date(0), text: r.query },
      { ...base, feedback: 'wrong', text: r.query },
      { ...base, scope: 'team', ownerUserId: null, text: r.query },
    ]),
  )
  // Saturate the semantic window with authorized but unrelated records.
  // This measures bounded work and ranking under repetition, not domain diversity.
  const extras = Array.from({ length: scale ? 1024 - rows.length : 0 }, (_, i) => ({
    ...base,
    _id: new ObjectId(),
    text:
      [
        'Inventário dos armários no edifício',
        'Relatório de despesas do escritório',
        'Weekly maintenance log for the printer',
        'Atualização do endereço de entrega',
        'Workspace schedule for building',
        'Protocolo de instalação do monitor',
      ][i % 6] +
      ' ' +
      String(i),
  }))

  if (extras.length) await records.insertMany(extras)
  const old = Array.from({ length: overflow ? 1024 : 0 }, (_, i) => ({
    ...base,
    _id: new ObjectId(),
    updatedAt: new Date(1),
    text: 'archiveprobe ' + String(i),
  }))

  if (old.length) await records.insertMany(old)
  const ids = [...rows, ...extras].map((r) => ('id' in r ? r.id : r._id))
  const allowed = new Set(ids.map((id) => id.toHexString()))

  let warmupMs = 0

  if (hybrid) {
    const start = performance.now()

    assert(config.memoryEncoderDir, 'Set MEXERICA_MEMORY_ENCODER_DIR to the offline installation.')
    while (!localEncoder(config.memoryEncoderDir)) {
      assert(performance.now() - start < 15_000, 'Encoder did not start.')
      await Bun.sleep(50)
    }
    const indexed = () =>
      records.countDocuments({ ownerUserId: user, hybridVector: { $exists: true } })

    for (let i = 0; i < Math.ceil(ids.length / 12) + 12 && (await indexed()) < ids.length; i++) {
      await searchMemoryRecords(user, team, 'initial indexing', 5, { scope: 'personal' })
    }
    assert.equal(await indexed(), ids.length)
    assert.equal(
      await records.countDocuments({
        _id: { $nin: ids },
        $or: [{ ownerUserId: user }, { teamId: team }],
        hybridVector: { $exists: true },
      }),
      0,
    )
    warmupMs = performance.now() - start
  }
  if (old.length) {
    const archived = await searchMemoryRecords(user, team, 'archiveprobe', 5, { scope: 'personal' })

    assert(archived.some((item) => old.some((o) => o._id.equals(item._id))))
    assert.equal(
      await records.countDocuments({
        ownerUserId: user,
        updatedAt: new Date(1),
        hybridVector: { $exists: true },
      }),
      0,
    )
  }
  for (const item of rows) {
    const start = performance.now()
    const found = await searchMemoryRecords(user, team, item.query, 5, { scope: 'personal' })

    time.push(performance.now() - start)
    assert(found.every((x) => allowed.has(x._id.toHexString())))
    const ranked = found.map((x) => rows.findIndex((r) => r.id.equals(x._id)))

    top.push(ranked)
    if (ranked.includes(rows.indexOf(item))) {
      hits[item.split as keyof typeof hits]++
      byTopic[item.group] = (byTopic[item.group] ?? 0) + 1
    }
  }
  const controls = [
    'lunar eclipse',
    'dinossauros da Patagônia',
    'cotação de soja',
    'qual o sobrenome do contador',
    'seguro do veículo',
    'dieta do cachorro',
    'nome do cachorro do pedro',
    'qwerty',
    'quem é o médico',
    'quais ingredientes da pizza',
    'solar system',
    'Where is the air conditioner?',
  ]
  let nonempty = 0

  for (const query of controls) {
    const found = await searchMemoryRecords(user, team, query, 5, { scope: 'personal' })

    assert(found.every((x) => allowed.has(x._id.toHexString())))
    if (found.length) nonempty++
  }
  if (hybrid) assert(localEncoder(config.memoryEncoderDir), 'Encoder failed during evaluation.')
  time.sort((a, b) => a - b)
  console.log(
    JSON.stringify({
      size: ids.length + old.length,
      baseline,
      hybrid,
      warmupMs,
      controls: { nonempty, total: controls.length },
      hits,
      byTopic,
      p95Ms: time[Math.ceil(0.95 * time.length) - 1],
      top,
    }),
  )
} finally {
  closeLocalEncoder()
  await records.deleteMany({ $or: [{ ownerUserId: user }, { teamId: team }] })
  await closeDb()
}
