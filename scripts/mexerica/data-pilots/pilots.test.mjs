import assert from 'node:assert/strict'
import test from 'node:test'

import { createDriveFolderProof } from './drive.mjs'
import { previewSheet, sheetAppendProof } from './sheets.mjs'
import { createTransitionProof } from './transitions.mjs'

const sheet = {
  accountId: 'test-account',
  spreadsheetId: 'test-spreadsheet',
  sheetId: 0,
  range: "'Pedidos'!A1:C100",
  revision: 'snapshot-16',
  complete: true,
  columns: ['Pedido', 'Estado', 'Total'],
  rows: [
    ['0017', 'aberto', 120],
    ['17', 'pago', 150],
    ['0032', 'aberto', 75],
    ['0032', 'aberto', 90],
    ['0039', 'aberto', { formula: '=SUM(C2:C5)' }],
  ],
}
const grant = { accountId: sheet.accountId, operations: ['append_values'] }
const propose = (...rows) => ({ keyColumn: 'Pedido', rows })

test('Sheets preserves leading zeros and classifies duplicate keys and formula conflicts', () => {
  const proposed = propose(
    ['0017', 'pago', 120],
    ['17', 'pago', 150],
    ['0025', 'aberto', 30],
    ['0032', 'pago', 75],
    ['0039', 'aberto', 529],
    ['0040', 'aberto', 22],
    ['0040', 'pago', 22],
    ['0041', 'aberto', { formula: '=SUM(C2:C5)' }],
    [17, 'pago', 150],
  )
  const preview = previewSheet(sheet, proposed)

  assert.equal(preview.state, 'preview')
  assert.deepEqual(preview.counts, { new: 1, changed: 1, equal: 1, ambiguous: 6 })
  assert.deepEqual(preview.entries.slice(0, 2), [
    { key: '0017', status: 'changed' },
    { key: '17', status: 'equal' },
  ])
  assert.deepEqual(preview.append, [['0025', 'aberto', 30]])
  assert.equal(
    previewSheet(sheet, { ...proposed, keyColumn: 'Inexistente' }).state,
    'invalid_snapshot',
  )
  assert.equal(previewSheet({ ...sheet, complete: false }, proposed).state, 'invalid_snapshot')
  assert.equal(
    previewSheet({ ...sheet, rows: [[17, 'pago', 150]] }, proposed).state,
    'invalid_snapshot',
  )
})

test('Sheets binds approval to the current values and the exact tab, range and write grant', async () => {
  const proposed = propose(['0088', 'aberto', 39])
  const { approval: approved } = previewSheet(sheet, proposed)
  const calls = []
  const attempt = sheetAppendProof(async (arg) => {
    calls.push(arg)

    return 'accepted'
  })
  const request = { approved, proposed, current: sheet, grant }

  for (const changes of [
    { revision: 'snapshot-17' },
    { sheetId: 913 },
    { accountId: 'another-account' },
    { range: "'Pedidos'!A1:C95" },
    { rows: [...sheet.rows, ['0088', 'pago', 39]] },
  ]) {
    assert.equal(await attempt({ ...request, current: { ...sheet, ...changes } }), 'stale')
  }
  assert.equal(
    await attempt({ ...request, grant: { ...grant, operations: ['get_values'] } }),
    'denied',
  )
  assert.equal(await attempt({ ...request, grant: { ...grant, accountId: 'other' } }), 'denied')
  const changed = propose(['0017', 'pago', 120])

  assert.equal(
    await attempt({
      ...request,
      proposed: changed,
      approved: previewSheet(sheet, changed).approval,
    }),
    'requires_review',
  )
  assert.equal(calls.length, 0)
  assert.equal(await attempt(request), 'accepted')
  assert.deepEqual(calls, [
    {
      scope: [sheet.accountId, sheet.spreadsheetId, 0, sheet.range],
      rows: proposed.rows,
      inputMode: 'RAW',
    },
  ])
})

test('Sheets records an uncertain append and refuses another write for the same approval', async () => {
  const proposed = propose(['0088', 'aberto', 39])
  const { approval: approved } = previewSheet(sheet, proposed)
  let sends = 0
  const attempt = sheetAppendProof(async () => {
    sends++
    throw new Error('synthetic lost acknowledgment')
  })
  const request = { approved, proposed, current: sheet, grant }

  assert.equal(await attempt(request), 'uncertain')
  assert.equal(await attempt(request), 'uncertain')
  assert.equal(sends, 1)
})

const folder = 'application/vnd.google-apps.folder'
const shortcut = 'application/vnd.google-apps.shortcut'
const driveScope = {
  teamId: 'test-team',
  agentId: 'sales-agent',
  connectionId: 'test-drive',
  folderId: 'proposals',
  revision: 'reviewed-1',
}

function driveFixture() {
  const object = (id, name, parents, mimeType = 'application/pdf', driveId = 'sales-drive') => ({
    id,
    name,
    parents,
    mimeType,
    driveId,
    trashed: false,
  })
  const data = new Map([
    ['proposals', object('proposals', 'Propostas', [], folder)],
    ['early', object('early', 'Em avaliação', ['proposals'], folder)],
    ['offer', object('offer', 'Proposta 0017', ['proposals'])],
    ['nested', object('nested', 'Proposta 0020', ['early'])],
    ['finance', object('finance', 'Financeiro', [], folder)],
    ['invoice', object('invoice', 'Fatura reservada', ['finance'])],
    [
      'link',
      {
        ...object('link', 'Atalho', ['proposals'], shortcut),
        shortcutDetails: { targetId: 'invoice' },
      },
    ],
    [
      'shared',
      object(
        'shared',
        'Documento de outro drive',
        ['proposals'],
        'application/pdf',
        'external-drive',
      ),
    ],
  ])
  const calls = { body: [], metadata: [] }
  const live = { ...driveScope, active: true }
  const force = { revokeDuringOpen: false, missingPage: false }
  const access = createDriveFolderProof({
    scope: driveScope,
    loadPolicy: async () => live,
    head: async (id) => {
      calls.metadata.push(id)

      return data.get(id)
    },
    children: async () => ({
      complete: !force.missingPage,
      ids: ['offer', 'invoice', 'link', 'early', 'shared'],
    }),
    body: async (id) => {
      calls.body.push(id)
      if (force.revokeDuringOpen) live.active = false

      return 'conteúdo sintético'
    },
  })

  return { access, data, calls, live, force }
}

test('Drive lists and counts only proven children, opens descendants and blocks alternate operations', async () => {
  const { access, calls } = driveFixture()

  for (const operation of ['search', 'download', 'write', 'export', 'get_token']) {
    assert.deepEqual(await access({ operation, id: 'invoice' }), { state: 'denied' })
  }
  assert.deepEqual(calls, { body: [], metadata: [] })
  assert.deepEqual(await access({ operation: 'list', id: 'proposals' }), {
    state: 'allowed',
    data: [
      { id: 'offer', name: 'Proposta 0017' },
      { id: 'early', name: 'Em avaliação' },
    ],
  })
  assert.deepEqual(await access({ operation: 'count', id: 'proposals' }), {
    state: 'allowed',
    data: 2,
  })
  assert.deepEqual(await access({ operation: 'open', id: 'nested' }), {
    state: 'allowed',
    data: 'conteúdo sintético',
  })
  for (const id of ['invoice', 'link', 'shared']) {
    assert.deepEqual(await access({ operation: 'open', id }), { state: 'denied' })
  }
  assert.deepEqual(calls.body, ['nested'])
})

test('Drive omits files without a MIME type or with shortcut metadata from reads, listings and counts', async () => {
  const { access, data, calls } = driveFixture()
  const offer = data.get('offer')
  const shortcutDetails = { targetId: 'invoice' }

  for (const metadata of [
    { ...offer, mimeType: undefined, shortcutDetails },
    { ...offer, mimeType: undefined },
    { ...offer, shortcutDetails },
  ]) {
    data.set('offer', metadata)
    assert.deepEqual(await access({ operation: 'open', id: 'offer' }), { state: 'denied' })
    assert.deepEqual(await access({ operation: 'list', id: 'proposals' }), {
      state: 'allowed',
      data: [{ id: 'early', name: 'Em avaliação' }],
    })
    assert.deepEqual(await access({ operation: 'count', id: 'proposals' }), {
      state: 'allowed',
      data: 1,
    })
  }
  data.get('early').shortcutDetails = shortcutDetails
  assert.deepEqual(await access({ operation: 'open', id: 'nested' }), { state: 'denied' })
  data.get('proposals').shortcutDetails = shortcutDetails
  assert.deepEqual(await access({ operation: 'list', id: 'proposals' }), { state: 'denied' })
  assert.deepEqual(calls.body, [])
})

test('Drive rechecks moved folders, incomplete listings and revocation during reads', async () => {
  const { access, data, calls, live, force } = driveFixture()

  data.get('early').parents = ['finance']
  assert.deepEqual(await access({ operation: 'open', id: 'nested' }), { state: 'denied' })
  assert.deepEqual(calls.body, [])
  force.missingPage = true
  assert.deepEqual(await access({ operation: 'count', id: 'proposals' }), { state: 'denied' })
  force.revokeDuringOpen = true
  assert.deepEqual(await access({ operation: 'open', id: 'offer' }), { state: 'denied' })
  assert.deepEqual(calls.body, ['offer'])
  live.active = true
  live.revision = 'changed-scope'
  assert.deepEqual(await access({ operation: 'open', id: 'offer' }), { state: 'denied' })
  assert.deepEqual(calls.body, ['offer'])
})

const watch = {
  accountId: 'test-orders',
  resource: 'checked-orders',
  keyField: 'order',
  field: 'state',
  target: 'pago',
  destination: 'private-task',
  revision: 'approved-1',
}
const records = (...pairs) => ({
  complete: true,
  rows: pairs.map(([order, state]) => ({ order, state })),
})

test('Transitions establish a baseline after an empty read and ignore reorder, duplicates and unseen matches', () => {
  const monitor = createTransitionProof({ watch, standing: () => true })

  assert.deepEqual(monitor.preview(), {
    resource: watch.resource,
    keyField: 'order',
    field: 'state',
    target: 'pago',
  })
  assert.equal(monitor.observe(records()).state, 'no_observations')
  assert.deepEqual(monitor.observe(records(['0001', 'pago'], ['0002', 'aberto'])), {
    state: 'baseline',
    pending: [],
  })
  assert.deepEqual(
    monitor.observe(records(['0002', 'aberto'], ['0001', 'pago'], ['0003', 'pago'])).pending,
    [],
  )
  assert.equal(
    monitor.observe(records(['0002', 'pago'], ['0002', 'aberto'])).state,
    'invalid_snapshot',
  )
  assert.equal(
    monitor.observe({ ...records(['0002', 'pago']), complete: false }).state,
    'incomplete',
  )
  assert.deepEqual(monitor.observe(records(['0002', 'pago'])).pending, ['1'])
  assert.deepEqual(monitor.observe(records(['0002', 'pago'])).pending, [])
})

test('Transitions recheck authorized private destination and record an indeterminate delivery once', async () => {
  const live = { ...watch, active: true }
  const monitor = createTransitionProof({
    watch,
    standing: (configured) =>
      live.active &&
      live.revision === configured.revision &&
      live.destination === configured.destination,
  })
  let sends = 0
  const send = async () => {
    sends++
    throw new Error('synthetic lost acknowledgment')
  }

  monitor.observe(records(['0001', 'aberto'], ['0002', 'aberto']))
  const {
    pending: [first, second],
  } = monitor.observe(records(['0002', 'pago'], ['0001', 'pago']))

  assert.equal(await monitor.deliver(first, send), 'uncertain')
  assert.equal(await monitor.deliver(first, send), 'uncertain')
  live.destination = 'public-channel'
  assert.equal(await monitor.deliver(second, send), 'denied')
  live.destination = watch.destination
  live.active = false
  assert.equal(await monitor.deliver(second, send), 'denied')
  assert.deepEqual(monitor.observe(records(['0002', 'aberto'])), { state: 'denied' })
  assert.equal(sends, 1)
})
