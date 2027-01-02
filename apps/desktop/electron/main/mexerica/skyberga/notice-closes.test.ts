// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A click is taken as done for having closed its own notice only when nothing else explains it.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { skybergaFixtures } from '../../../../../../packages/skyberga/src/fixtures.ts'

import { createActionRunner } from './action-runner.ts'
import { createAxResolver } from './ax-resolver.ts'
import { onlyCloses } from './notice-closes.ts'

import type { ActionIntent } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { DriverResult } from './session-controller.ts'

const { overlay: target, sessionId, generation } = skybergaFixtures.awaiting_approval
const evidence = { via: 'ax-press', verified: true, observedSummary: 'window_changed' } as const
const CLOSED: DriverResult = { verification: 'verified', evidence, closed: true }

type Case = {
  name?: string
  says?: string
  /** The other button of the notice. */
  beside?: string
  cut?: true
  result?: DriverResult
  /** What the gate answers after the press. */
  after?: 'allowed' | 'policy_denied' | 'busy_human' | 'comm_error'
  fails?: boolean
  during?: (stop: AbortController) => void
}

/** What is told of a click on this button of a notice, when its window is not in front any more. */
async function press({
  name = 'Continue',
  says = 'Welcome to Notes',
  beside = 'Other',
  cut,
  result = CLOSED,
  after = 'policy_denied',
  fails,
  during,
}: Case = {}) {
  let sent = false
  let looks = 0
  const stop = new AbortController()
  const at = { ...target, semantic: { ...target.semantic, role: 'AXButton', redactedLabel: name } }
  const intent = {
    action: 'click',
    args: { button: 'left' },
    browser: null,
    requestId: 'one',
    grant: {
      deviceId: 'mac',
      userId: 'ana',
      conversationId: 'chat',
      sessionId,
      generation,
      mode: 'act',
    },
    target: at,
  } as ActionIntent
  const gate = () => {
    if (!sent) return { kind: 'allowed' } as const

    return after === 'allowed'
      ? ({ kind: 'allowed' } as const)
      : after === 'busy_human'
        ? ({ kind: after, status: 409 } as const)
        : after === 'comm_error'
          ? ({ kind: after } as const)
          : ({ kind: after, status: 403 } as const)
  }
  const runner = createActionRunner({
    browser: {} as never,
    current: () => true,
    admit: () => ({ kind: 'allowed' }),
    review: async () => gate() as never,
    resolver: createAxResolver(async () => ({ ok: false, reason: 'consent_required' })),
    monotonicNow: () => 1000,
    highlight: async () => () => true,
    snapshot: async () => {
      const id = `read-${String(++looks)}`
      const node = (index: number, parent: number | null, role: string, label: string) => ({
        index,
        parent_index: parent,
        depth: parent === null ? 0 : 1,
        frame: index === 2 ? target.bounds : { x: 1, y: 1, width: 1, height: 1 },
        role,
        label,
        element_token: `${id}:${String(index)}`,
        ...(role === 'AXSheet' && { notice: true }),
      })

      return {
        snapshot_id: id,
        observedAt: 1000,
        pid: target.appPid,
        window_id: target.windowId,
        frontmost: true,
        surfaceIdentity: 'same',
        windowFrame: target.bounds,
        displayId: target.displayId,
        scale: target.scale,
        appName: 'Notes',
        windowTitle: 'Notes',
        ...(cut && { cut }),
        nodes: [
          node(0, null, 'AXSheet', ''),
          node(1, 0, 'AXStaticText', says),
          node(2, 0, 'AXButton', name),
          node(3, 0, 'AXButton', beside),
        ],
      } as never
    },
    prepare: async () => ({
      child: {} as never,
      write: async () => {
        sent = true
        during?.(stop)
        if (fails) throw new Error('gone')
      },
      verify: async () => result,
      discard() {},
    }),
  })
  const found = await runner.resolve(intent, stop.signal)

  assert.ok(found && 'intent' in found, name)
  const ready = await runner.prepareDispatch(found, stop.signal)

  return ready!.send()
}

test('a button that puts its own notice away is done', async () => {
  for (const name of ['Continue', 'OK', 'Concluído', 'Not Now', 'Agora Não', 'Cancelar', '続ける'])
    assert.deepEqual(await press({ name }), CLOSED, name)
  // A way out of a question does none of what the question asks.
  assert.deepEqual(await press({ name: 'Cancel', says: 'Send 3 messages?' }), CLOSED)
})

test('a notice that is gone with no proof that the press closed it is not done', async () => {
  const moved: DriverResult = { verification: 'verified', evidence }
  const unseen = { ...evidence, verified: false, observedSummary: 'no_change' } as const

  for (const result of [moved, 'unknown', { verification: 'unknown', evidence: unseen }] as const)
    assert.equal(await press({ result }), 'unknown')
  assert.equal(await press({ fails: true }), 'unknown')
})

test('what the person does meanwhile is never taken for the effect of the press', async () => {
  assert.equal(await press({ after: 'busy_human' }), 'unknown')
  assert.equal(await press({ after: 'comm_error' }), 'unknown')
  assert.equal(await press({ during: (stop) => stop.abort() }), 'unknown')
})

test('a button that may send, pay, delete or agree is not done for having closed its notice', async () => {
  for (const name of ['Send', 'Pay now', 'Delete', 'Apagar', 'Allow', 'Permitir', 'Accept', 'Book'])
    assert.equal(await press({ name }), 'unknown', name)
  for (const says of [
    'Send 3 messages?',
    'Enviar para Ana?',
    'Delete 12 files for good?',
    'Move to Trash?',
    'Pay $50 to the Store?',
    'Book the table?',
    'Marcar consulta?',
    'Top up your balance?',
    'Fazer PIX',
    'Allow access to your contacts?',
    'Create an account?',
  ])
    for (const name of ['OK', 'Continue'])
      assert.equal(await press({ name, says }), 'unknown', `${name}: ${says}`)
  assert.equal(await press({ cut: true }), 'unknown')
})

test('a name that says something else than closing is not done for it', async () => {
  for (const name of [
    'Subscribe',
    'Publish',
    'Share',
    'Invite',
    'Revogar',
    'Start Listening',
    'Cancelar assinatura',
    'No',
  ])
    assert.equal(await press({ name }), 'unknown', name)
  for (const says of ['R$ 50,00 serão cobrados', 'Formatar o disco?', 'Abrir o anexo?'])
    assert.equal(await press({ name: 'OK', says }), 'unknown', says)
  for (const [name, says] of [
    ['Cancel', 'Cancel your subscription?'],
    ['Cancelar', 'Cancelar o pedido 410?'],
    ['Anuluj', 'Anulować subskrypcję?'],
    ['Abbrechen', 'Abbruch der Bestellung'],
  ] as const)
    assert.equal(await press({ name, says }), 'unknown', says)
})

test('what goes on with a way out beside it, or from a notice that says nothing, is not done', async () => {
  for (const [name, beside, says] of [
    ['OK', 'Cancel', 'Your card will be charged'],
    ['OK', 'Agora não', 'Sua assinatura será cancelada.'],
    ['Continuar', 'Cancelar', 'O disco será formatado.'],
    ['Weiter', 'Abbrechen', 'Ana verliert den Zugriff.'],
  ] as const) {
    assert.equal(await press({ name, beside, says }), 'unknown', says)
    assert.deepEqual(await press({ name: beside, beside: name, says }), CLOSED, beside)
  }
  assert.equal(await press({ name: 'OK', says: ' ' }), 'unknown')
  assert.deepEqual(await press({ name: 'OK', beside: 'Learn More' }), CLOSED)
})

test('an OK counts only in a notice that says something and leaves nothing to decide', () => {
  const aim = { role: 'AXButton', name: 'OK', beside: null, row: null, ends: null } as const
  const closes = (...parts: [role: string, label: string, inside?: number][]) =>
    onlyCloses(
      {
        nodes: [
          ['AXSheet', ''] as const,
          ['AXButton', 'OK'] as const,
          ...parts.map(([role, label, inside = 0]) => [role, label, inside] as const),
        ].map(([role, label, parent = 0], index) => ({
          index,
          parent_index: index ? parent : null,
          depth: index ? 1 : 0,
          role,
          label,
          element_token: String(index),
          ...(!index && { notice: true }),
        })),
      },
      aim,
    )
  const text = ['AXStaticText', 'Your card will be charged'] as [string, string]

  assert.equal(closes(text), true)
  assert.equal(closes(text, ['AXLink', 'See how your data is used']), true)
  for (const way of [
    'No',
    'Não',
    'Back',
    'Voltar',
    'Go Back',
    'Don’t Allow',
    'Não Permitir',
    'Skip',
  ])
    assert.equal(closes(text, ['AXButton', way]), false, way)
  for (const way of ['Decline', 'Recusar', 'Keep Editing', 'Nein', 'いいえ', '拒绝'])
    assert.equal(closes(text, ['AXButton', way]), false, way)
  assert.equal(closes(text, ['AXLink', 'Cancel']), false)
  for (const part of [
    ['AXImage', 'alert'],
    ['AXCheckBox', 'Don’t ask again'],
    ['AXStaticText', 'OK', 1],
  ] as [string, string, number?][])
    assert.equal(closes(part), false, part.join())
})

test('a button that may pay where a card is asked for is not done for it either', () => {
  const window: Parameters<typeof onlyCloses>[0] = {
    nodes: [
      { index: 0, parent_index: null, depth: 0, role: 'AXSheet', element_token: 'a', notice: true },
      {
        index: 1,
        parent_index: 0,
        depth: 1,
        role: 'AXStaticText',
        label: 'Almost there',
        element_token: 'b',
      },
    ],
  }
  const aim = { role: 'AXButton', name: 'Next', beside: null, row: null, ends: null } as const

  assert.equal(onlyCloses(window, aim), true)
  assert.equal(onlyCloses(window, { ...aim, charges: true }), false)
  assert.equal(onlyCloses(window, { ...aim, unsaid: true }), false)
  assert.equal(onlyCloses(window, null), false)
  assert.equal(onlyCloses({ nodes: [] }, aim), false)
})
