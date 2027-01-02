// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { fakeMac, fakeSession } from './fake-mac.ts'
import { textFingerprint } from './step-draft.ts'
import { readWorkSteps } from './work-step.ts'

const platform = Object.getOwnPropertyDescriptor(process, 'platform')!

before(() => Object.defineProperty(process, 'platform', { ...platform, value: 'win32' }))
after(() => Object.defineProperty(process, 'platform', platform))

const ORIGINAL = 'Olá, equipe'

async function send(initial: string | null, next = initial, locked = false) {
  const mac = fakeMac()

  mac.locked = locked
  mac.windows = {
    Edge: {
      pid: 40,
      id: 400,
      app: 'Microsoft Edge',
      bundle: 'msedge',
      title: 'Bia',
      site: 'https://chat.example',
      tab: '1/win32-edge:one:one',
      controls: [
        { role: 'AXWebArea', label: 'Bia' },
        { role: 'AXHeading', label: 'Bia', inside: 0 },
        { role: 'AXTextField', label: 'Mensagem', inside: 0 },
        {
          role: 'AXButton',
          label: 'Entregar',
          inside: 0,
          press: (state) => {
            state.sent.push('sent')
          },
        },
      ],
    },
  }
  mac.front = 'Edge'
  let text = initial

  mac.message = () => text
  mac.checkDraft = (draft) => text !== null && draft.text === textFingerprint(text)
  const { controller, hold, steps } = await fakeSession(mac, { bar: false })
  const cards: (string | null | undefined)[] = []

  hold.subscribe((card) => {
    if (!card) return
    cards.push(card.message)
    hold.shown(card.id, card.check)
    if (cards.length > 1) hold.cancel(card.id)
    else {
      text = next
      hold.accept(card.id)
    }
  })
  const request = readWorkSteps([
    { action: 'type', role: 'AXTextField', label: 'Mensagem', text: ORIGINAL },
    {
      action: 'click',
      role: 'AXButton',
      label: 'Entregar',
      ends: 'send',
      what: 'message',
      to: 'Bia',
    },
  ])!
  const id = randomUUID()

  steps.start(controller.grant()!, 'turn', id, request)
  await steps.wait(id, 15_000)

  return { cards, sent: mac.sent.length }
}

test('a Windows message sends once only when the complete message was approved and still matches', async () => {
  assert.deepEqual(await send(ORIGINAL), { cards: [ORIGINAL], sent: 1 })
  assert.deepEqual(await send(ORIGINAL, 'Outra'), { cards: [ORIGINAL, 'Outra'], sent: 0 })
})

test('an omitted or embedded object never becomes an approval for a Windows send', async () => {
  assert.deepEqual(await send(null), { cards: [], sent: 0 })
  assert.deepEqual(await send('Veja \ufffc'), { cards: [], sent: 0 })
  assert.deepEqual(await send(ORIGINAL, 'Veja \ufffc'), { cards: [ORIGINAL], sent: 0 })
  assert.deepEqual(await send(ORIGINAL, null), { cards: [ORIGINAL], sent: 0 })
})

test('the Windows preview lock still stops the send before any card', async () => {
  assert.deepEqual(await send(ORIGINAL, ORIGINAL, true), { cards: [], sent: 0 })
})
