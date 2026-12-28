import assert from 'node:assert/strict'
import { test } from 'node:test'

import { strFromU8, unzipSync } from 'fflate'

import { approvedZip } from './approvedZip.ts'
import { deliverablesRequest } from './contract.ts'
import { listApprovals } from './history.ts'

const projectId = '00000000-0000-4000-8000-000000000001'
const deliverableId = '10000000-0000-4000-8000-000000000001'
const at = '2026-12-19T18:00:00.000Z'
const v = {
  kind: 'plan',
  status: 'done',
  title: 'Plano',
  author: { by: 'person', userId: 'a' },
  createdAt: at,
  folder: '',
  deliverableId,
  revision: 2,
  approval: { id: 'receipt', userId: 'b', at },
}
const rows = [{ ...v, revision: 3, approval: { ...v.approval, id: 'next' } }, v]

test('only explicit approvals, exact content, deterministic order, no stale or partial download', async () => {
  let available = rows
  let active = true
  let afterRead = () => {}
  const mexericaProjects = async (_team: string, op: { kind: string; revision?: number }) => {
    if (op.kind === 'deliverableApprovals') return { ok: true, value: { items: available } }
    assert.equal(op.kind, 'deliverableVersion')
    const row = rows.find((r) => r.revision === op.revision)

    afterRead()

    return {
      ok: true,
      value: { item: { ...row, content: row?.revision === 2 ? 'text 2\n  ' : 'text 3' } },
    }
  }

  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { api: { mexericaProjects } },
  })
  const picked = await listApprovals('team', projectId)
  const pack = (selected = picked) => approvedZip('team', projectId, selected, () => active)
  const built = await pack()

  assert.ok(built?.ok)
  const files = unzipSync(built.bytes)

  assert.deepEqual(Object.keys(files), ['01 · v2 · Plano.md', '02 · v3 · Plano.md'])
  assert.equal(strFromU8(Object.values(files)[0]!), 'text 2\n  ')
  assert.equal(strFromU8(Object.values(files)[1]!), 'text 3')
  assert.equal(await pack(Array.from({ length: 201 }, () => picked[0]!)), null)
  afterRead = () => {
    available = [rows[0]!]
  }
  assert.equal(await pack(), null)
  afterRead = () => {
    available = [{ ...v, approval: { ...v.approval, id: 'reapproved' } }]
  }
  assert.equal(await pack([picked[0]!]), null)
  afterRead = () => {
    active = false
  }
  available = rows
  assert.equal(await pack(), null)
})

test('review requests validate identity, revision and receipt at the bridge', () => {
  const op = {
    kind: 'decideApproval' as const,
    projectId,
    deliverableId,
    revision: 2,
    expectedApproval: null,
  }

  assert.throws(() => deliverablesRequest('team-a', { ...op, expectedApproval: 'wrong' }))
  assert.throws(() => deliverablesRequest('team-a', { ...op, revision: -1 }))
  assert.match(deliverablesRequest('team-a', op).path, /versions\/2\/approval$/u)
})
