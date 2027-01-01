// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'
import { decodeDriverAx } from '../driver-window.ts'
import { watchObservation } from './read.ts'

const target = { appPid: 101, windowId: 20 }
const metadata = {
  frontmost: true,
  surfaceIdentity: 'fixture',
  appName: 'Fixture',
  windowTitle: 'Status da bancada',
  displayId: '1',
  scale: 1,
  windowFrame: { x: 0, y: 0, width: 300, height: 200 },
}
const driver = {
  pid: 101,
  window_id: 20,
  snapshot_id: '1',
  total_element_count: 2,
  elements: [
    { element_index: 0, role: 'AXWindow', depth: 0 },
    { element_index: 1, parent_index: 0, role: 'AXTextField', depth: 1 },
  ],
  observations: [
    { role: 'AXStaticText', parent_index: 0, depth: 1, value: 'Exportação concluída' },
    { role: 'AXStaticText', parent_index: 1, depth: 2, label: 'Rascunho em edição' },
    { role: 'AXStaticText', parent_index: 0, depth: 2, label: 'Ancestral desconhecido' },
  ],
}
const decode = (raw: unknown, readWatch = true) =>
  decodeDriverAx(raw, target, metadata, 0, undefined, false, readWatch)

test('unindexed macOS display rows are local evidence only, never action targets', () => {
  const snapshot = decode(driver)

  assert.ok(snapshot)
  assert.equal(snapshot.nodes.length, 2)
  const reading = watchObservation(snapshot)

  assert.equal(reading.kind, 'text')
  if (reading.kind !== 'text') return
  assert.deepEqual(reading.lines, ['Exportação concluída'])
  assert.deepEqual(reading.localOnly, ['Exportação concluída'])
  assert.equal(decode(driver, false)?.watchObservations, undefined)
})

test('unindexed secure controls and truncated observations cannot be watched', () => {
  for (const control of [
    { role: 'AXSecureTextField' },
    { role: 'AXTextField', subrole: 'AXSecureTextField' },
  ]) {
    const secure = decode({ ...driver, observations: [...driver.observations, control] })

    assert.ok(secure)
    assert.deepEqual(watchObservation(secure), { kind: 'unavailable' })
  }
  const cut = decode({ ...driver, observations_truncated: true })

  assert.ok(cut)
  assert.deepEqual(watchObservation(cut), { kind: 'unavailable' })
})

test('secret titles and descriptions on unindexed rows mark the reading as secret', () => {
  for (const field of ['title', 'description']) {
    const snapshot = decode({
      ...driver,
      observations: [...driver.observations, { role: 'AXGroup', [field]: 'Senha do Wi-Fi' }],
    })

    assert.ok(snapshot)
    const result = watchObservation(snapshot)

    assert.equal(result.kind, 'text')
    if (result.kind === 'text') assert.equal(result.secret, true)
  }
})
