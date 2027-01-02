import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { createSeenConsent } from './consent.ts'
import { createSeenFlow } from './flow.ts'
import { createSeenPictures } from './pictures.ts'
import { riskAt } from './place-risk.ts'

import type { AxSnapshot } from '../ax-resolver.ts'
import type { HoldFor } from '../hold.ts'
import type { OcrLabel } from '../label-match.ts'
import type { QuickInputOutcome } from '../quick-input.ts'
import type { SeenInput } from './seen-input.ts'

const windowFrame = { x: 0, y: 0, width: 1000, height: 800 }

type Part = Partial<AxSnapshot['nodes'][number]> & { role: string }
const windowOf = (parts: Part[]): AxSnapshot => ({
  snapshot_id: 'read',
  pid: 7,
  window_id: 1,
  frontmost: true,
  observedAt: 0,
  surfaceIdentity: 'window',
  windowFrame,
  displayId: '1',
  scale: 2,
  appName: 'Maps',
  bundleId: 'com.apple.Maps',
  windowTitle: 'Maps',
  nodes: parts.map((part, index) => ({
    index,
    parent_index: index ? 0 : null,
    depth: index ? 1 : 0,
    label: '',
    frame: windowFrame,
    element_token: `token:${String(index)}`,
    ...part,
  })),
})
const middle = { x: 500, y: 400 }
const spot = { x: 480, y: 380, width: 40, height: 40 }
const toolbar = ['Search', 'Directions', 'Zoom in'].map((label, at) => ({
  role: 'AXButton',
  label,
  frame: { x: at * 60, y: 0, width: 50, height: 30 },
}))
const word = (text: string, x = 20, y = 10): OcrLabel => ({
  text,
  rect: { x, y, width: 40, height: 20 },
  windowId: 1,
})
const map = windowOf([{ role: 'AXWindow' }, { role: 'AXImage' }, ...toolbar])
const kindAt = (
  snapshot: AxSnapshot,
  sees = 'a pin; picks the place',
  read: OcrLabel[] | null = [word('Search')],
) => riskAt(snapshot, windowFrame, middle, sees, read).kind

test('a drawing with a named toolbar is pressed, and one that is the whole page is asked about', () => {
  assert.equal(kindAt(map), 'clear')
  assert.equal(kindAt(windowOf([{ role: 'AXWindow' }, { role: 'AXImage' }])), 'point')
})

test('a button with no name is asked about, and one with a name inside it is the ordinary click', () => {
  const button = { role: 'AXButton', frame: spot }

  assert.equal(kindAt(windowOf([{ role: 'AXWindow' }, button, ...toolbar])), 'press')
  const icon = { role: 'AXImage', frame: spot, parent_index: 1, depth: 2 }

  assert.equal(kindAt(windowOf([{ role: 'AXWindow' }, button, icon])), 'press')
  const named = { ...icon, label: 'Send' }

  assert.equal(kindAt(windowOf([{ role: 'AXWindow' }, button, named])), 'named')
  assert.equal(kindAt(windowOf([{ role: 'AXWindow' }, { ...button, label: 'Pay' }, icon])), 'named')
})

test('a dangerous word near it, said by the AI or unread, is asked about', () => {
  assert.equal(kindAt(map, 'the send icon; closes this'), 'press')
  assert.equal(kindAt(map, 'a pin; picks the place', [word('Pagar', 510, 430)]), 'press')
  assert.equal(kindAt(map, 'a pin; picks the place', null), 'press')
  assert.equal(kindAt(map, 'a pin; picks the place', []), 'press')
  assert.equal(
    kindAt(map, 'a harmless icon; only closes this', [word('Enviar', 470, 390)]),
    'press',
  )
})

test('a page inside the page, a field and pieces over each other are refused', () => {
  const page = { role: 'AXWebArea' }

  for (const parts of [
    [page, { role: 'AXWebArea' }, { role: 'AXImage', parent_index: 1, depth: 2 }],
    [page, { role: 'AXTextArea', frame: spot }],
    [page, { role: 'AXImage', frame: spot }, { role: 'AXGroup', frame: spot }],
  ])
    assert.equal(kindAt(windowOf(parts)), 'refused')
})

const grant = {
  userId: 'fixture-owner',
  conversationId: 'fixture-chat',
  deviceId: 'fixture-mac',
  sessionId: 'fixture-session',
  generation: 1,
  mode: 'act' as const,
}
const signal = new AbortController().signal

function rig(
  change: {
    answer?: boolean | null
    says?: 'yes' | 'cancelled' | 'interrupted'
    reads?: AxSnapshot[]
    words?: (OcrLabel[] | null)[]
    outcome?: QuickInputOutcome
    changed?: boolean
  } = {},
) {
  const pictures = createSeenPictures()
  const reads = [...(change.reads ?? [])]
  const words = [...(change.words ?? [])]
  const asked: HoldFor[] = []
  const sent: SeenInput[] = []
  const remembered: unknown[] = []
  let named = 0
  let last = change.reads?.at(-1) ?? map
  const read = async () => {
    last = reads.shift() ?? last

    return { snapshot: last, area: windowFrame, content: JSON.stringify(last.nodes) }
  }
  const flow = createSeenFlow({
    pictures,
    consent: {
      answer: () => (change.answer === undefined ? true : change.answer),
      remember: (...args) => void remembered.push(args),
    },
    hold: {
      async wait(given, what) {
        asked.push(what)

        return change.says && change.says !== 'yes'
          ? change.says
          : { grant: given, lookAgain: false }
      },
    },
    take: async (_grant, turnId) => ({
      id: pictures.keep({
        grant,
        turnId,
        content: JSON.stringify((change.reads?.[0] ?? map).nodes),
        area: windowFrame,
        bytes: new Uint8Array([1]),
      }),
      image: { data: 'small', width: 100, height: 80 },
    }),
    read,
    words: async () => (words.length ? words.shift()! : [word('Search')]),
    cut: () => ({ png: 'AAAA', shown: 'data:image/jpeg;base64,AAAA' }),
    named: async () => {
      named++

      return 'done'
    },
    send: async (_grant, input) => {
      sent.push(input)

      return change.outcome ?? 'sent'
    },
    changed: () => change.changed ?? true,
  })

  flow.serves('Claude')
  flow.turn('turn')
  const see = () => flow.run({ action: 'see_window' }, grant, signal)
  const click = (picture = flow.picture()?.id ?? 'none') =>
    flow.run(
      { action: 'click_seen', picture, x: 500, y: 500, sees: 'a pin; picks the place' },
      grant,
      signal,
    )

  return { flow, see, click, asked, sent, remembered, named: () => named }
}
const unnamed = windowOf([{ role: 'AXWindow' }, { role: 'AXButton', frame: spot }, ...toolbar])

test('the first picture waits for a yes that names the service, and it is asked once', async () => {
  const yes = rig({ answer: null })

  assert.equal(await yes.see(), 'done')
  assert.deepEqual(yes.asked, [{ kind: 'picture', what: 'other', to: 'Maps', service: 'Claude' }])
  assert.deepEqual(yes.remembered, [['Claude', true]])

  const no = rig({ answer: null, says: 'cancelled' })

  assert.equal(await no.see(), 'locked')
  assert.deepEqual(no.remembered, [['Claude', false]])
  assert.equal(no.flow.picture(), null)

  const refused = rig({ answer: false })

  assert.equal(await refused.see(), 'locked')
  assert.equal(refused.asked.length, 0)

  const unknown = rig({ answer: true })

  unknown.flow.serves('')
  assert.equal(await unknown.see(), 'locked')
})

test('a clear place is pressed with no question, once for each picture and place', async () => {
  const { see, click, sent, asked, flow } = rig()

  await see()
  const first = flow.picture()?.id

  assert.equal(await click(), 'done')
  assert.deepEqual(sent[0]?.bounds, { x: 499.5, y: 399.5, width: 1, height: 1 })
  assert.deepEqual(sent[0]?.seen.area, { x: 420, y: 340, width: 160, height: 120 })
  assert.equal(asked.length, 0)
  assert.equal(await click(first), 'target_changed')
  await see()
  assert.equal(await click(), 'target_changed')
  assert.equal(sent.length, 1)
})

test('a button with no name is pressed only after a yes to its own picture', async () => {
  const yes = rig({ reads: [unnamed] })

  await yes.see()
  assert.equal(await yes.click(), 'done')
  assert.deepEqual(yes.asked, [
    { kind: 'press', what: 'other', to: null, crop: 'data:image/jpeg;base64,AAAA' },
  ])
  const no = rig({ reads: [unnamed], says: 'cancelled' })

  await no.see()
  assert.equal(await no.click(), 'locked')
  assert.equal(no.sent.length, 0)
})

test('what changed during the question is not pressed', async () => {
  const other = windowOf([{ role: 'AXWindow' }, { role: 'AXButton', frame: spot }])
  const moved = rig({ reads: [unnamed, other] })

  await moved.see()
  assert.equal(await moved.click(), 'target_changed')
  const reworded = rig({
    reads: [unnamed],
    words: [[word('Salvar', 480, 390)], [word('Pagar', 480, 390)]],
  })

  await reworded.see()
  assert.equal(await reworded.click(), 'target_changed')
  assert.equal(moved.sent.length + reworded.sent.length, 0)
})

test('what has a name takes the ordinary click', async () => {
  const button = windowOf([{ role: 'AXWindow' }, { role: 'AXButton', label: 'Send', frame: spot }])
  const { see, click, sent, named } = rig({ reads: [button] })

  await see()
  assert.equal(await click(), 'done')
  assert.equal(named(), 1)
  assert.equal(sent.length, 0)
})

test('a press nobody saw do anything is unconfirmed, and never a yes', async () => {
  const quiet = rig({ changed: false })

  await quiet.see()
  assert.equal(await quiet.click(), 'unconfirmed')
  const lost = rig({ outcome: 'unknown' })

  await lost.see()
  assert.equal(await lost.click(), 'unconfirmed')
  const refused = rig({ outcome: 'refused' })

  await refused.see()
  assert.equal(await refused.click(), 'target_changed')
})

test('another step or another request leaves the picture behind', async () => {
  const { see, click, flow } = rig()

  await see()
  const id = flow.picture()?.id

  flow.drop()
  assert.equal(await click(id), 'target_changed')
  await see()
  const old = flow.picture()?.id

  flow.turn('another')
  assert.equal(await click(old), 'target_changed')
})

test('the choice is kept for each service, and a broken file allows nothing', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'seen-'))
  const file = join(dir, 'choice')
  const consent = createSeenConsent(() => file)

  t.after(() => rmSync(dir, { recursive: true }))
  assert.equal(consent.on(), true)
  assert.equal(consent.answer('Claude'), null)
  consent.remember('Claude', true)
  consent.remember('Codex', false)
  assert.equal(consent.answer('Claude'), true)
  assert.equal(consent.answer('Codex'), false)
  assert.equal(consent.answer('Another'), null)
  consent.turn(false)
  assert.equal(consent.answer('Claude'), false)
  consent.turn(true)
  assert.equal(consent.answer('Claude'), true)
  assert.equal(consent.answer('Codex'), null)
  writeFileSync(file, '{')
  assert.equal(consent.on(), false)
  assert.equal(consent.answer('Claude'), false)
})
