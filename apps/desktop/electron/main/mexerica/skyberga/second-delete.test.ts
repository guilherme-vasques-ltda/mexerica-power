// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A request may delete more than one thing. Each has its own yes, and none goes out twice.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { jumpClock } from '../../../../test-fixtures/clock/jump-clock.ts'
import { fakeMac, fakeSession } from './fake-mac.ts'
import { readWorkSteps } from './work-step.ts'

import type { FakeControl } from './fake-mac.ts'

jumpClock()

type Screen = { card?: string | null; notice?: string; cut?: true; button?: string }

const click = (label: string, extra = {}) => ({
  action: 'click',
  role: 'AXButton',
  label,
  ...extra,
})

/** An app that shows these screens in turn, one for each press. */
async function deletes(
  screens: Screen[],
  presses: object[],
  {
    answers = [],
    planned,
    during,
  }: {
    answers?: ('yes' | 'no' | 'none')[]
    planned?: object[]
    during?: (controls: FakeControl[]) => void
  } = {},
) {
  const mac = fakeMac()
  const notes = mac.windows.Notes!
  let at = 0
  const draw = () => {
    const { card, notice, cut, button = 'Apagar' } = screens[Math.min(at, screens.length - 1)]!
    const press = () => {
      mac.sent.push(notice ?? card ?? 'nothing said')
      at++
      draw()
      notes.controls.push({ role: 'AXStaticText', label: `Step ${'x'.repeat(at)}` })
    }

    notes.cut = cut
    notes.controls = [
      { role: notice ? 'AXSheet' : 'AXGroup', label: '', ...(notice && { notice: true }) },
      ...(notice || card ? [{ role: 'AXStaticText', label: notice ?? card!, inside: 0 }] : []),
      ...(notice ? [{ role: 'AXButton', label: 'Cancelar', inside: 0 }] : []),
      { role: 'AXButton', label: button, inside: 0, press },
    ]
  }

  Object.assign(notes, { bundle: 'test.files', app: 'Files' })
  draw()
  mac.front = 'Notes'
  const { steps, controller, hold } = await fakeSession(mac, { bar: false })
  let asked = 0

  hold.subscribe((now) => {
    if (!now) return
    const answer = answers[asked++] ?? 'yes'

    hold.shown(now.id, now.check)
    during?.(notes.controls)
    if (answer === 'yes') hold.accept(now.id)
    if (answer === 'no') hold.cancel(now.id)
  })
  const reasons: (string | undefined)[] = []

  for (const press of presses) {
    const id = randomUUID()

    steps.start(
      controller.grant()!,
      'turn',
      id,
      readWorkSteps([press])!,
      undefined,
      undefined,
      planned && readWorkSteps(planned)!,
    )
    const last = (await steps.wait(id, 60_000))?.steps.at(-1)

    reasons.push(last?.reason ?? last?.status)
  }

  return { asked, sent: mac.sent, reasons }
}

const APAGAR = click('Apagar')

for (const extra of [{}, { ends: 'delete' }, { ends: 'delete', to: 'tudo' }]) {
  const way = JSON.stringify(extra)
  const again = click('Apagar', extra)

  test(`two things, two questions, both go out: ${way}`, async () => {
    const cards = [{ card: 'Pedido 410' }, { card: 'Pedido 411' }]
    const { asked, sent } = await deletes(cards, [again, again])

    assert.deepEqual([asked, sent], [2, ['Pedido 410', 'Pedido 411']])
  })

  test(`the same thing goes out once: ${way}`, async () => {
    const { asked, sent, reasons } = await deletes([{ card: 'Pedido 410' }], [again, again])

    assert.deepEqual([asked, sent, reasons[1]], [1, ['Pedido 410'], 'already_handled'])
  })

  test(`a no stops the ones after it: ${way}`, async () => {
    const cards = [{ card: 'Pedido 410' }, { card: 'Pedido 411' }, { card: 'Pedido 412' }]
    const first = await deletes(cards, [again, again], { answers: ['no'] })
    const second = await deletes(cards, [again, again, again], { answers: ['yes', 'no'] })

    assert.deepEqual([first.asked, first.sent], [1, []])
    assert.deepEqual([second.asked, second.sent], [2, ['Pedido 410']])
  })

  test(`the notice that a delete opens is asked about and pressed: ${way}`, async () => {
    for (const card of ['velho.txt', null]) {
      const { asked, sent } = await deletes(
        [{ card }, { notice: 'Apagar “velho.txt”?' }],
        [again, again, again],
      )

      assert.deepEqual([asked, sent], [2, [card ?? 'nothing said', 'Apagar “velho.txt”?']])
    }
  })
}

test('with no yes to the first, whatever comes after it is not asked about or pressed', async () => {
  const notice = { notice: 'Apagar “velho.txt”?' }

  for (const answer of ['no', 'none'] as const)
    for (const screens of [[{ card: 'Pedido 410' }], [{}], [notice]]) {
      // The app goes on to the next one by itself.
      const { asked, sent } = await deletes(screens, [APAGAR, APAGAR], {
        answers: [answer],
        during: (controls) => {
          if (controls[1]?.role === 'AXStaticText') controls[1].label = 'Apagar “outro.txt”?'
        },
      })

      assert.deepEqual([asked, sent], [1, []], answer)
    }
})

test('a notice that was not read to its end is no second delete', async () => {
  const { asked, sent } = await deletes(
    [{}, { notice: 'Apagar “velho.txt”?', cut: true }],
    [APAGAR, APAGAR],
  )

  assert.deepEqual([asked, sent], [1, ['nothing said']])
})

test('with nothing said on the screen, the second one is not pressed', async () => {
  const quiet = await deletes([{}], [APAGAR, APAGAR])
  const cut = await deletes(
    [{ card: 'Pedido 410' }, { card: 'Pedido 411', cut: true }],
    [APAGAR, APAGAR],
  )

  assert.deepEqual([quiet.asked, quiet.sent.length, quiet.reasons[1]], [1, 1, 'already_handled'])
  assert.deepEqual([cut.asked, cut.sent], [1, ['Pedido 410']])
})

test('another name of the button does not make it another thing', async () => {
  const again = [{ card: 'Pedido 410' }, { card: 'Pedido 410', button: 'Excluir' }]
  const same = await deletes(again, [APAGAR, click('Excluir')])
  const notices = again.map(({ button }) => ({ notice: 'Apagar “velho.txt”?', button }))
  const asked = await deletes(notices, [APAGAR, click('Excluir')])

  assert.deepEqual([same.asked, same.sent], [1, ['Pedido 410']])
  assert.equal(same.reasons[1], 'already_handled')
  assert.deepEqual([asked.asked, asked.sent.length], [1, 1])
})

test('the same thing keeps its answer when the Agent calls it something else', async () => {
  const called = (to: string) => click('Apagar', { ends: 'delete', to })

  for (const [answer, goes] of [
    ['yes', 1],
    ['no', 0],
    ['none', 0],
  ] as const) {
    const { asked, sent } = await deletes(
      [{ card: 'Pedido 410' }],
      [APAGAR, called('tudo'), called('outro')],
      { answers: [answer] },
    )

    assert.deepEqual([asked, sent.length], [1, goes], answer)
  }
})

test('what the name of the button deletes does', async () => {
  const card = 'Pedido 410'
  const { asked, sent } = await deletes(
    [
      { card, button: 'Apagar foto' },
      { card, button: 'Apagar nota' },
    ],
    [click('Apagar foto'), click('Apagar nota')],
  )

  assert.deepEqual([asked, sent.length], [2, 2])
})

test('a saved request deletes as often as it says', async () => {
  const cards = [{ card: 'Pedido 410' }, { card: 'Pedido 411' }]
  const { sent } = await deletes(cards, [APAGAR, APAGAR], { planned: [APAGAR] })

  assert.deepEqual(sent, ['Pedido 410'])
})

test('the yes is for what the notice said', async () => {
  const { asked, sent } = await deletes([{ notice: 'Apagar “velho.txt”?' }], [APAGAR], {
    during: (controls) => {
      controls[1]!.label = 'Apagar “novo.txt”?'
    },
  })

  assert.deepEqual([asked, sent], [1, []])
})
