// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { spyOn } from 'bun:test'
import * as guidance from '@/mexerica/memory-guidance'

import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { setupPersonalRecallIndex } from '@/lib/agent/memory-native/store/indexes'
import { searchMemoryRecords } from '@/lib/agent/memory-native/store/search'
import { closeDb, connectDb, db } from '@/lib/db'

import cases from './cases.json'

// These are six topical groups of synthetic fixtures for the same real Mongo ranker.
// No customer data. A random namespace isolates the run inside a local test DB.
if (
  !/^mongodb:\/\/(?:127\.0\.0\.1|localhost):\d+\//.test(config.mongoUri) ||
  !/^nuphos_memory_eval_test$/.test(config.mongoDb)
)
  throw new Error('Use an isolated local nuphos_memory_eval_test database')
const baseline = process.argv.includes('--baseline')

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
  const allowed = new Set(rows.map((r) => r.id.toHexString()))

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
  time.sort((a, b) => a - b)
  console.log(
    JSON.stringify({
      baseline,
      hits,
      byTopic,
      p95Ms: time[Math.ceil(0.95 * time.length) - 1],
      top,
    }),
  )
} finally {
  await records.deleteMany({ ownerUserId: user })
  await closeDb()
}
