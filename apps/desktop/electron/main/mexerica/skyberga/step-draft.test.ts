// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'
import { expectedDraft } from './step-draft.ts'
import { readWorkSteps } from './work-step.ts'
import type { AxSnapshot } from './ax-snapshot.ts'

test('a message is bound only to one named field on a complete browser reading', () => {
  const [step] = readWorkSteps([
    { action: 'type', role: 'AXTextField', label: 'Mensagem', text: 'Olá, equipe' },
  ])!
  const field = {
    index: 1,
    parent_index: 0,
    depth: 1,
    role: 'AXTextField',
    label: 'Mensagem',
    frame: { x: 10, y: 10, width: 50, height: 20 },
  }
  const snapshot = {
    appName: 'Microsoft Edge',
    bundleId: 'msedge',
    site: 'https://mensagens.example',
    windowTitle: 'Conversas',
    tab: '1/win32-edge:one:one',
    nodes: [field],
  } as AxSnapshot

  assert.ok(expectedDraft(snapshot, step!, true))
  assert.equal(expectedDraft({ ...snapshot, tab: undefined }, step!, true), null)
  assert.equal(expectedDraft({ ...snapshot, cut: true }, step!, true), null)
  assert.equal(
    expectedDraft({ ...snapshot, nodes: [field, { ...field, index: 2 }] }, step!, true),
    null,
  )
  assert.equal(
    expectedDraft(
      {
        ...snapshot,
        nodes: [field, { ...field, index: 2, role: 'AXSecureTextField' }],
      },
      step!,
      true,
    ),
    null,
  )
})
