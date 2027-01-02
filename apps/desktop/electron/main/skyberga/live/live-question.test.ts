// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'

import { createAddressed } from '../../mexerica/skyberga/addressed.ts'
import { createHold } from '../../mexerica/skyberga/hold.ts'
import { messageShown } from '../../mexerica/skyberga/message-text.ts'
import { createLiveQuestion } from './live-question.ts'
import { toolDone } from './live-transport.ts'

import { sightOf } from '../../mexerica/skyberga/window-view.ts'

import type { AxFacts } from '../../mexerica/skyberga/confirm-policy.ts'
import type { LiveDirectStep } from '../../mexerica/skyberga/live-actions.ts'
import type { StepWindow } from '../../mexerica/skyberga/window-view.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.5.ts'

const grant: SkybergaGrant = {
  userId: 'u',
  deviceId: 'd',
  conversationId: 'chat',
  sessionId: 'session',
  generation: 1,
  mode: 'act',
}

function rig(front = 'com.example.chat', focus: AxFacts | null = null) {
  const addressed = createAddressed()
  const hold = createHold(
    { subscribe: () => () => {} },
    { checkpoint: async () => ({ grant, lookAgain: false }) },
  )
  const asked: string[] = []
  const named: (string | null)[] = []
  const done: LiveDirectStep[] = []
  const question = createLiveQuestion(
    hold,
    () => ({ bundleId: front, appPid: 1, windowId: 2 }) as StepWindow,
    () => focus,
    30,
    undefined,
    undefined,
    addressed,
  )

  hold.subscribe((value) => {
    if (!value) return
    asked.push(value.kind)
    named.push(value.to)
    hold.shown(value.id, value.check)
  })
  const direct = question.guard(async (step) => {
    done.push(step)

    return toolDone
  })

  return {
    asked,
    named,
    write(role: string, label: string, text: string) {
      addressed.typed(question.typed(role, label, text)!, { appPid: 1, windowId: 2 })
    },
    done,
    question,
    /** The person clicks the button. */
    confirm: () => hold.accept(hold.current()!.id),
    run: (step: LiveDirectStep) => direct(step, grant, new AbortController().signal),
  }
}

test('a spoken no counts only after a silence, and what came before the question does not', async () => {
  const r = rig()

  r.question.hear('user', 'apaga isso')
  const first = r.run({ action: 'keys', keys: 'cmd+delete' })

  await sleep(5)
  assert.ok(r.question.asking())
  r.question.hear('user', 'apaga isso')
  await sleep(60)
  assert.ok(r.question.asking())
  r.question.hear('user', 'apaga isso não')
  assert.deepEqual(await first, { ok: false, reason: 'cancelled' })
  const second = r.run({ action: 'keys', keys: 'cmd+delete' })

  await sleep(5)
  r.question.hear('model', 'não')
  r.question.hear('user', 'sim')
  r.question.hear('user', 'sim, mas o outro')
  assert.deepEqual(await second, { ok: false, reason: 'cancelled' })
  assert.deepEqual(r.done, [])
  r.question.dispose()
})

test('a Return asks right after a text in a chat, and nowhere else', async () => {
  const chat = rig()

  await chat.run({ action: 'keys', keys: 'return' })
  assert.deepEqual(chat.asked, [])
  chat.question.typed('AXTextArea', 'Message', 'oi')
  const sent = chat.run({ action: 'keys', keys: 'return' })

  await sleep(5)
  chat.question.hear('user', 'não')
  assert.equal((await sent).ok, false)
  assert.deepEqual(chat.asked, ['send'])
  const notes = rig('com.apple.notes')

  notes.question.typed('AXTextArea', 'Body', 'oi')
  await notes.run({ action: 'keys', keys: 'return' })
  await notes.run({ action: 'menu', menu: 'File > New Note' })
  await notes.run({ action: 'window_scroll', direction: 'down', amount: 3 })
  assert.deepEqual(notes.asked, [])
})

test('a key on a button that sends or deletes is asked about, and on any other it is not', async () => {
  for (const [label, kind] of [
    ['Enviar', 'send'],
    ['Apagar', 'delete'],
  ] as const)
    for (const keys of ['return', 'space']) {
      const r = rig(undefined, { role: 'AXButton', label })
      const pressed = r.run({ action: 'keys', keys })

      await sleep(5)
      assert.deepEqual([r.asked, r.done], [[kind], []])
      r.question.hear('user', 'não')
      assert.equal((await pressed).ok, false)
      assert.deepEqual(r.done, [])
    }
  const ordinary = rig(undefined, { role: 'AXButton', label: 'Abrir' })

  assert.equal((await ordinary.run({ action: 'keys', keys: 'space' })).ok, true)
  assert.deepEqual(ordinary.asked, [])
})

test('a Return in a field Live did not write in is asked about too, and one in a search box is not', async () => {
  const enter = { action: 'keys', keys: 'return' } as const
  const chat = rig(undefined, { role: 'AXTextArea', label: 'Message' })
  const sent = chat.run(enter)

  await sleep(5)
  assert.deepEqual([chat.asked, chat.done], [['send'], []])
  chat.question.hear('user', 'não')
  assert.equal((await sent).ok, false)
  assert.deepEqual(chat.done, [])

  for (const [front, focus] of [
    [undefined, { role: 'AXTextField', label: 'Search' }],
    [undefined, { role: 'AXButton', label: 'OK' }],
    ['com.apple.Notes', { role: 'AXTextArea' }],
  ] as const) {
    const r = rig(front, focus)

    assert.equal((await r.run(enter)).ok, true)
    assert.deepEqual(r.asked, [])
  }
})

test('a key of Live on a page that asks for a card asks before what may pay', async () => {
  const shown = (role: string, label: string, field: string) =>
    sightOf({
      bundleId: 'com.apple.Safari',
      appName: 'Safari',
      windowTitle: 'Loja',
      nodes: [
        ['AXWebArea', 'Loja', null],
        ['AXTextField', field, 0],
        ['AXStaticText', 'Total: R$ 80,00', 0],
        [role, label, 0],
      ].map(([role, label, parent_index], index) => ({ index, role, label, parent_index })),
    } as never)
  const run = async (role: string, label: string, field: string, wanted: boolean, late = false) => {
    const hold = createHold(
      { subscribe: () => () => {} },
      { checkpoint: async () => ({ grant, lookAgain: false }) },
    )
    const window = { bundleId: 'com.apple.Safari', windowTitle: 'Loja' } as StepWindow
    const at = { role, label }
    const asked: string[] = []
    let first = late
    let pressed = 0
    const question = createLiveQuestion(
      hold,
      () => window,
      () => {
        const known = !first

        first = false

        return known ? at : null
      },
      30,
      () => false,
      undefined,
      undefined,
      { look: async () => shown(role, label, field), mayPay: () => wanted },
    )

    hold.subscribe((value) => {
      if (!value) return
      asked.push(value.kind)
      hold.shown(value.id, value.check)
      hold.cancel(value.id)
    })
    const outcome = await question.guard(async (_step, _grant, _signal, there) => {
      if (there?.asks?.(window as never, at)) return { ok: false, reason: 'cancelled' }
      pressed++

      return toolDone
    })({ action: 'keys', keys: 'return' }, grant, new AbortController().signal)

    question.dispose()

    return { asked, pressed, reason: 'reason' in outcome ? outcome.reason : null }
  }

  for (const late of [false, true])
    for (const role of ['AXButton', 'AXLink']) {
      const paid = await run(role, 'Concluir', 'Número do cartão', true, late)

      assert.deepEqual([paid.asked, paid.pressed], [['pay'], 0], role)
      const alone = await run(role, 'Concluir', 'Número do cartão', false, late)

      assert.deepEqual([alone.asked, alone.pressed, alone.reason], [[], 0, 'locked'], role)
      const named = await run(role, 'Assinar', 'Número do cartão', false, late)

      assert.deepEqual([named.asked.length, named.pressed], [1, 0], role)
      const plain = await run(role, 'Concluir', 'Número de pessoas', false, late)

      assert.deepEqual([plain.asked, plain.pressed], [[], 1], role)
    }
})

test('a Return names everyone, and the next message does not bring them along', async () => {
  const r = rig()
  const send = async () => {
    const sent = r.run({ action: 'keys', keys: 'return' })

    await sleep(5)
    r.confirm()
    assert.equal((await sent).ok, true)
  }

  r.write('AXTextField', 'Para', 'ana@exemplo.test')
  r.write('AXTextField', 'Cc', 'bia@exemplo.test')
  r.write('AXTextArea', 'Message', 'oi')
  await send()
  r.write('AXTextArea', 'Message', 'tudo bem?')
  await send()
  assert.deepEqual(r.named, ['ana@exemplo.test, bia@exemplo.test', null])
  r.question.dispose()
})

test('a key cleared for one button is not pressed on the one the cursor moved to meanwhile', async () => {
  const button = (label: string) => ({ role: 'AXButton', label })
  const run = async (field: string, known: string | null, pressing: string, after = pressing) => {
    const hold = createHold(
      { subscribe: () => () => {} },
      { checkpoint: async () => ({ grant, lookAgain: false }) },
    )
    const window = { bundleId: 'com.apple.Safari', windowTitle: 'Loja' } as StepWindow
    const nodes = [
      { role: 'AXWebArea', label: 'Loja' },
      { role: 'AXTextField', label: field },
      ...['Salvar', 'Concluir', 'Enviar', 'Apagar conta', 'Ver detalhes'].map(button),
    ].map((node, index) => ({ ...node, index, parent_index: index ? 0 : null }))
    const asked: string[] = []
    const pressed: string[] = []
    let at = known ? button(known) : null
    const question = createLiveQuestion(
      hold,
      () => window,
      () => at,
      30,
      () => false,
      undefined,
      undefined,
      {
        look: async () => {
          at = button(after)

          return sightOf({ ...window, appName: 'Safari', nodes } as never)
        },
        mayPay: () => true,
      },
    )
    let calls = 0

    hold.subscribe((value) => {
      if (!value) return
      asked.push(value.kind)
      hold.shown(value.id, value.check)
      hold.cancel(value.id)
    })
    await question.guard(async (_step, _grant, _signal, there) => {
      if (calls++ === 0) at = button(pressing)
      if (there?.asks?.(window as never, at)) return { ok: false, reason: 'target_changed' }
      pressed.push(at!.label)

      return toolDone
    })({ action: 'keys', keys: 'return' }, grant, new AbortController().signal)
    question.dispose()

    return [asked, pressed]
  }

  assert.deepEqual(await run('Nome', null, 'Salvar'), [[], ['Salvar']])
  for (const other of ['Enviar', 'Apagar conta'])
    assert.deepEqual(await run('Nome', null, 'Salvar', other), [[], []], other)
  assert.deepEqual(await run('Número do cartão', 'Ver detalhes', 'Concluir'), [['pay'], []])
})

test('a key of Live in a notice that deletes asks with what the notice says', async () => {
  const run = async (keys: string, on: string, says: string[], answer: 'accept' | 'cancel') => {
    const hold = createHold(
      { subscribe: () => () => {} },
      { checkpoint: async () => ({ grant, lookAgain: false }) },
    )
    const window = { bundleId: 'com.example.files', windowTitle: '' } as StepWindow
    const asked: [string, string | null, string | null | undefined][] = []
    let pressed = 0
    const question = createLiveQuestion(
      hold,
      () => window,
      () => ({ role: 'AXButton', label: on }),
      30,
      () => false,
      undefined,
      undefined,
      {
        mayPay: () => false,
        look: async () =>
          sightOf({
            bundleId: 'com.example.files',
            appName: 'Files',
            windowTitle: '',
            nodes: [
              { index: 0, parent_index: null, role: 'AXWindow', notice: true },
              { index: 1, parent_index: 0, role: 'AXStaticText', label: says.at(0) },
              { index: 2, parent_index: 0, role: 'AXButton', label: 'Cancelar' },
              { index: 3, parent_index: 0, role: 'AXButton', label: 'OK' },
            ],
          } as never),
      },
    )

    hold.subscribe((value) => {
      if (!value) return
      asked.push([value.kind, value.to, value.message])
      // What the notice says may change while the person reads the question.
      if (says.length > 1) says.shift()
      hold.shown(value.id, value.check)
      hold[answer](value.id)
    })
    const outcome = await question.guard(async () => {
      pressed++

      return toolDone
    })({ action: 'keys', keys }, grant, new AbortController().signal)

    question.dispose()

    return [asked, pressed, 'reason' in outcome ? outcome.reason : null]
  }
  const notice = 'Apagar 12 arquivos para sempre?'
  const question = ['approve', 'OK', notice]

  assert.deepEqual(await run('return', 'OK', [notice], 'accept'), [[question], 1, null])
  assert.deepEqual(await run('return', 'OK', [notice], 'cancel'), [[question], 0, 'cancelled'])
  assert.deepEqual(await run('return', 'Cancelar', [notice], 'cancel'), [
    [question],
    0,
    'cancelled',
  ])
  assert.deepEqual(await run('space', 'Cancelar', [notice], 'accept'), [[], 1, null])
  assert.deepEqual(await run('return', 'OK', ['Abrir o anexo?'], 'accept'), [[], 1, null])
  assert.deepEqual(await run('return', 'OK', [notice, 'Apagar 90 arquivos?'], 'accept'), [
    [question],
    0,
    'target_changed',
  ])
})

test('Live leaves a message with something that is not text to the person', async () => {
  for (const [raw, cards, reason] of [
    ['Veja hoje', ['Veja hoje'], null],
    ['Veja \ufffc hoje', [], 'locked'],
  ] as const) {
    const hold = createHold(
      { subscribe: () => () => {} },
      { checkpoint: async () => ({ grant, lookAgain: false }) },
    )
    const asked: (string | null | undefined)[] = []
    let pressed = 0
    const question = createLiveQuestion(
      hold,
      () => ({ bundleId: 'com.example.chat', appPid: 1, windowId: 2 }) as StepWindow,
      () => null,
      30,
      () => false,
      async () => messageShown(raw),
    )

    hold.subscribe((value) => {
      if (!value) return
      asked.push(value.message)
      hold.shown(value.id, value.check)
      hold.accept(value.id)
    })
    question.typed('AXTextArea', 'Mensagem', 'Veja hoje')
    const outcome = await question.guard(async () => {
      pressed++

      return toolDone
    })({ action: 'keys', keys: 'return' }, grant, new AbortController().signal)

    question.dispose()
    assert.deepEqual(asked, cards)
    assert.equal('reason' in outcome ? outcome.reason : null, reason)
    assert.equal(pressed, reason ? 0 : 1)
  }
})
