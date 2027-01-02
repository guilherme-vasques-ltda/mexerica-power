// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { askField, spareReader } from './field-reader.ts'
import { textFingerprint } from './step-draft.ts'
import { changed, cutShort, stretch } from './text-change.ts'
import { createUndoText, KEEP_MS } from './undo-text.ts'

import type { Part } from './field-reader.ts'
import type { PutBackInput, WindowInput } from './live-keys.ts'

type Deps = Parameters<typeof createUndoText>[1]
type Box = { text: string; role?: string; names?: string[]; y?: number }

/** One window with its fields, and the driver and the helper as the undo sees them. */
function desk(boxes: Record<string, Box>, first = Object.keys(boxes)[0]!) {
  const place = {
    appPid: 7,
    windowId: 3,
    appName: 'Notes',
    windowTitle: 'Nota',
    bundleId: 'com.apple.Notes',
  }
  const state = {
    focus: first,
    front: { ...place, startTime: '1:1', stepTab: '1:1' },
    session: 'one' as string | null,
    mode: 'act',
    clock: 0,
    reads: [] as string[],
    readable: true,
    part: null as { at: number; length: number } | null,
    refuse: false,
    spare: false,
    /** The way back writes nothing, and the cursor goes to this field. */
    lost: null as string | null,
    /** How much of a replacement is written before it is cut. */
    cut: Infinity,
  }
  const frame = (name: string) => ({ x: 10, y: boxes[name]!.y ?? 0, width: 200, height: 20 })
  const ask = (async (_helper, { role, bounds, part, windowId }, plain) => {
    const name = bounds
      ? Object.keys(boxes).find((one) => (boxes[one]!.y ?? 0) === bounds.y)
      : state.focus
    const box = name === undefined ? undefined : boxes[name]
    const kind = box?.role ?? 'AXTextField'

    if (!state.readable || !name || !box || windowId !== 3 || (role && role !== kind)) return null
    if (!plain({ role: kind, names: box.names ?? [name] })) return null
    state.reads.push(name)
    if (!part) return { role: kind, bounds: frame(name), text: box.text }
    if (textFingerprint(box.text) !== part.whole) return { selected: false }
    state.focus = name
    state.part = part

    return { selected: true }
  }) as NonNullable<Deps['ask']>
  const write = (
    name: string,
    text: string,
    { at, length } = state.part ?? { at: 0, length: 0 },
  ) => {
    const box = boxes[name]!

    box.text = box.text.slice(0, at) + text + box.text.slice(at + length)
    state.part = null
  }
  const job = (act: () => void) => ({
    child: {},
    discard() {},
    async send() {
      if (state.refuse) return 'not_dispatched'
      act()

      return { verification: 'unknown', evidence: { via: 'pid-events' } }
    },
  })
  /** As the helper does: only over what was selected, in that text, where the cursor is. */
  const preparePutBack = async ({ text, chosen }: PutBackInput) => {
    const ready = job(() => {
      if (state.lost) state.focus = state.lost
      else write(state.focus, text)
    })

    return {
      ...ready,
      async send() {
        const same =
          state.part?.at === chosen.at &&
          state.part.length === chosen.length &&
          textFingerprint(boxes[state.focus]!.text) === chosen.whole

        return same ? ready.send() : 'not_dispatched'
      },
    }
  }
  const driver = {
    prepare: async (
      { action, target, args }: never & Record<string, never>,
      ...more: [...unknown[], Part | undefined]
    ) => {
      const part = more[7] as Part | undefined
      const { send, ...rest } = job(() => {
        const { text } = args as { text: string }
        const now = boxes[state.focus]!.text

        // As the helper does: only the stretch is written, in the very text it was told of.
        if (part && textFingerprint(now) !== part.whole) return
        const words =
          part && text.slice(part.at, text.length - (now.length - part.at - part.length))

        if (words !== undefined) write(state.focus, words.slice(0, state.cut), part)
        else if (action === 'type_text') write(state.focus, text)
        else state.focus = (target as { name?: string }).name ?? state.focus
      })

      return { ...rest, write: send, verify: async () => 'unknown' }
    },
    prepareQuickInput: async (input: WindowInput) =>
      job(() => {
        if (input.action === 'live_keys' && /delete/.test(input.keys)) write(state.focus, '')
      }),
  }
  const undo = createUndoText({ ...driver, preparePutBack } as never, {
    executable: '/helper',
    look: async () => state.front as never,
    grant: () => (state.session ? ({ sessionId: state.session, mode: state.mode } as never) : null),
    ask,
    spare: {
      keep: () => {
        state.spare = true

        return undefined as never
      },
      drop() {
        state.spare = false
      },
    },
    now: () => state.clock,
  })
  const signal = new AbortController().signal
  const press = async (input: WindowInput | PutBackInput) => {
    const ready = await undo.prepareQuickInput(input, state.front as never, signal)

    if (!ready) return 'refused' as const
    const result = await (ready as { send: () => Promise<unknown> }).send()

    return result === 'not_dispatched' ? ('refused' as const) : ('sent' as const)
  }

  return {
    state,
    boxes,
    undo,
    press,
    /** Skyberga writes in a field, over `part` of it. */
    async type(name: string, text: string, part = { at: boxes[name]!.text.length, length: 0 }) {
      state.focus = name
      const target = {
        ...state.front,
        bounds: frame(name),
        semantic: { role: boxes[name]!.role ?? 'AXTextField', redactedLabel: name },
      }
      const ready = await undo.prepare(
        ...([
          { action: 'type_text', browser: null, target, args: { text } },
          {},
          signal,
          0,
        ] as never as Parameters<typeof undo.prepare>),
      )

      state.part = part

      return ready!.write(() => true)
    },
    /** Skyberga makes `text` the whole of a field. */
    /** `seen`: what the last screen told the Agent of this field. Null for no screen at all. */
    async replace(name: string, text: string, seen: string | null = boxes[name]!.text) {
      state.focus = name
      if (seen !== null) undo.told(state.front, [{ text: seen }])
      const target = {
        ...state.front,
        bounds: frame(name),
        semantic: { role: boxes[name]!.role ?? 'AXTextField', redactedLabel: name },
      }
      const ready = await undo.prepare(
        ...([
          { action: 'type_text', browser: null, target, args: { text, replace: true } },
          {},
          signal,
          0,
        ] as never as Parameters<typeof undo.prepare>),
      )

      return ready && ready.write(() => true)
    },
    async click(role: string) {
      const target = { ...state.front, semantic: { role, redactedLabel: 'x' } }
      const ready = await undo.prepare(
        ...([
          { action: 'click', browser: null, target, args: {} },
          {},
          signal,
          0,
        ] as never as Parameters<typeof undo.prepare>),
      )

      await ready!.write(() => true)
    },
    back: (meanwhile = () => {}) =>
      undo.putBack(signal, (input) => {
        meanwhile()

        return press(input)
      }),
  }
}

test('what changed is one whole stretch, never half of a letter', () => {
  assert.deepEqual(changed('Oi, Ana', 'Oi, Bia'), { at: 4, length: 2, old: 'An' })
  assert.deepEqual(changed('', 'novo'), { at: 0, length: 4, old: '' })
  assert.deepEqual(changed('velho', ''), { at: 0, length: 0, old: 'velho' })
  assert.deepEqual(changed('aa', 'aaa'), { at: 2, length: 1, old: '' })
  // The family and the couple start with the same person.
  assert.deepEqual(changed('a 👩‍👩‍👧 b', 'a 👩‍👩‍👦 b'), { at: 2, length: 8, old: '👩‍👩‍👧' })
  assert.deepEqual(changed('caf\u0065\u0301', 'cafe'), { at: 3, length: 1, old: '\u0065\u0301' })
})

test('a replacement says where to write, and always writes something', () => {
  assert.deepEqual(stretch('Oi, Ana. Até já.', 'Oi, Bia. Até já.'), { at: 4, length: 2 })
  assert.deepEqual(stretch('', 'novo'), { at: 0, length: 0 })
  assert.deepEqual(stretch('igual', 'igual'), { at: 5, length: 0 })
  // Only taking words out: the letter beside them is written again.
  assert.deepEqual(stretch('leite e ovos', 'leite'), { at: 4, length: 8 })
  assert.deepEqual(stretch('velho novo', 'novo'), { at: 0, length: 7 })
  assert.deepEqual(stretch('👩‍👩‍👧 oi', '👩‍👩‍👧'), { at: 0, length: 11 })
})

test('a replacement cut short is known by what it left', () => {
  const was = 'Oi, Ana. Até já.'
  const wanted = 'Oi, Beatriz. Até já.'
  const part = stretch(was, wanted)

  for (const now of ['Oi, . Até já.', 'Oi, Bea. Até já.', wanted])
    assert.equal(cutShort(was, wanted, part, now), true, now)
  for (const now of ['', 'Oi, Carla. Até já.', 'Oi, Bea. Até', 'Outro campo'])
    assert.equal(cutShort(was, wanted, part, now), false, now)
})

test('the helper only reads a field after its names are accepted', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'field-'))
  const helper = join(folder, 'executor')
  const log = join(folder, 'log')
  const request = { pid: 2, startTime: '1:1', windowId: 3 }
  const ask = (plain: boolean, signal = new AbortController().signal) =>
    askField(helper, request, ({ names }) => plain && names[0] === 'Nome', signal)
  const script = (rest: string) =>
    writeFileSync(
      helper,
      `#!/bin/sh
[ "$1" = --field ] || exit 1
read -r request
echo "$request" > '${log}'
echo '{"role":"AXTextField","names":["Nome"]}'
${rest}
`,
      { mode: 0o700 },
    )

  t.after(() => rmSync(folder, { recursive: true }))
  script(`read -r word; echo "$word" >> '${log}'; echo '{"text":"Ana"}'`)
  assert.deepEqual(await ask(true), { text: 'Ana' })
  assert.equal(readFileSync(log, 'utf8'), JSON.stringify(request) + '\ngo\n')
  assert.equal(await ask(false), null)
  assert.equal(readFileSync(log, 'utf8'), JSON.stringify(request) + '\n')
  assert.equal(await ask(true, AbortSignal.abort()), null)
  for (const broken of ['exit 1', 'read -r word; echo nonsense', 'sleep 5']) {
    script(broken)
    assert.equal(await ask(true), null, broken)
  }
})

test('a helper opened before is the one that answers, and only once', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'field-'))
  const helper = join(folder, 'executor')
  const ask = () =>
    askField(
      helper,
      { pid: 2, startTime: '1:1', windowId: 3 },
      () => true,
      new AbortController().signal,
    )

  t.after(() => {
    spareReader.drop()
    rmSync(folder, { recursive: true })
  })
  writeFileSync(
    helper,
    `#!/bin/sh
read -r request
echo '{"role":"AXTextField","names":[]}'
read -r word; echo "{\\"text\\":\\"$$\\"}"
`,
    { mode: 0o700 },
  )
  const { child } = spareReader.keep(helper)

  assert.equal(spareReader.keep(helper).child, child, 'one is enough')
  assert.deepEqual(await ask(), { text: String(child.pid) })
  assert.notDeepEqual(await ask(), { text: String(child.pid) })
  const last = spareReader.keep(helper).child
  const closed = new Promise((resolve) => last.once('exit', resolve))

  spareReader.drop()
  await closed
})

test('no helper waits once the session is over, not even after a late reading', async () => {
  const mac = desk({ nome: { text: 'Ana' } })

  mac.undo.ready()
  assert.equal(mac.state.spare, true)
  await mac.type('nome', ' Souza')
  mac.state.session = null
  mac.undo.clear()
  await mac.back()
  assert.equal(mac.state.spare, false)
})

test('undo puts back the text that was replaced, and only that stretch', async () => {
  const mac = desk({ corpo: { text: 'Oi, Ana. Até amanhã.' } })

  await mac.type('corpo', 'Bia', { at: 4, length: 3 })
  assert.equal(mac.boxes.corpo!.text, 'Oi, Bia. Até amanhã.')
  assert.equal(await mac.back(), 'done')
  assert.equal(mac.boxes.corpo!.text, 'Oi, Ana. Até amanhã.')
  // There is nothing more of Skyberga's, and it says so instead of using the app's own undo.
  assert.equal(await mac.back(), 'none')
})

test('the whole of a field is replaced in one step, and undo brings it all back', async () => {
  const was = 'Arroz\nFeijão\nCafé'
  const mac = desk({ lista: { text: was, role: 'AXTextArea' } })

  for (const text of ['Arroz\nMilho\nCafé', 'Arroz', 'Tudo outro', 'Arroz\nFeijão\nCafé\nSal']) {
    await mac.replace('lista', text)
    assert.equal(mac.boxes.lista!.text, text)
    assert.equal(await mac.back(), 'done', text)
    assert.equal(mac.boxes.lista!.text, was)
  }
})

test('a text that undo could not bring back whole is never replaced', async () => {
  const long = 'pão com café '.repeat(13)
  const mac = desk({ nota: { text: long, role: 'AXTextArea' }, nome: { text: 'Ana', y: 40 } })

  assert.equal(await mac.replace('nota', 'curto'), null)
  assert.equal(mac.undo.refusal(), 'invalid_request')
  assert.equal(mac.boxes.nota!.text, long)
  mac.state.readable = false
  assert.equal(await mac.replace('nome', 'Bia'), null)
  assert.equal(mac.undo.refusal(), null)
  mac.state.readable = true
  mac.state.mode = 'background'
  assert.equal(await mac.replace('nome', 'Bia'), null)
  assert.equal(mac.boxes.nome!.text, 'Ana')
})

test('a replacement takes out only what the Agent saw, as it was when it saw it', async () => {
  const mac = desk({ nota: { text: 'Oi, Ana.', role: 'AXTextArea' }, nome: { text: '', y: 40 } })
  const refused = async (...args: Parameters<typeof mac.replace>) => {
    const was = mac.boxes.nota!.text

    assert.equal(await mac.replace(...args), null)
    assert.equal(mac.undo.refusal(), 'target_changed')
    assert.equal(mac.boxes.nota!.text, was)
  }

  await refused('nota', 'Oi, Bia.', null)
  mac.boxes.nota!.text = 'Oi, Ana. Levo o bolo e o suco.'
  await refused('nota', 'Oi, Bia.', 'Oi, Ana.')
  // What was typed after a text nobody saw does not make that text known.
  await mac.type('nota', ' Abraço')
  await refused('nota', 'Oi, Bia.', null)
  await mac.replace('nota', 'Oi, Bia.')
  assert.equal(mac.boxes.nota!.text, 'Oi, Bia.')
  // An empty field and a text of its own need no new screen.
  await mac.replace('nota', 'Oi, Caio.', null)
  assert.equal(mac.boxes.nota!.text, 'Oi, Caio.')
  await mac.replace('nome', 'Ana', null)
  assert.equal(mac.boxes.nome!.text, 'Ana')
  mac.undo.clear()
  await refused('nota', 'Oi, Bia.', null)
})

test('a replacement never takes out what was covered on the screen', async () => {
  const cases = [
    ['CPF 111.444.777-35, Ana', 'CPF [redacted], Ana', 'CPF [oculto], Bia'],
    ['Veja https://lab.test/a', 'Veja [redacted]', 'Veja o link'],
    ['um\tdois', 'um dois', 'um três'],
  ] as const

  for (const [text, seen, wanted] of cases) {
    const mac = desk({ nota: { text, role: 'AXTextArea' } })

    assert.equal(await mac.replace('nota', wanted, seen), null, text)
    assert.equal(mac.undo.refusal(), 'invalid_request')
    await mac.type('nota', ' ok')
    assert.equal(await mac.replace('nota', wanted, null), null, text)
    assert.equal(mac.boxes.nota!.text, `${text} ok`)
  }
  const mac = desk({ contato: { text: 'ana@lab.test' }, dia: { text: 'Visita 12/03/2027', y: 40 } })

  await mac.replace('contato', 'bia@lab.test', '[redacted]')
  assert.equal(mac.boxes.contato!.text, 'bia@lab.test')
  await mac.replace('dia', 'Visita na terça')
  assert.equal(mac.boxes.dia!.text, 'Visita na terça')
})

test('a replacement cut in the middle still has its way back', async () => {
  const mac = desk({ nota: { text: 'O texto que a pessoa escreveu', role: 'AXTextArea' } })

  mac.state.cut = 4
  await mac.replace('nota', 'Coisa bem diferente')
  assert.equal(mac.boxes.nota!.text, 'Cois')
  assert.equal(await mac.back(), 'done')
  assert.equal(mac.boxes.nota!.text, 'O texto que a pessoa escreveu')
})

test('an empty field is left empty again, and an erased one gets its text in one go', async () => {
  const mac = desk({ nome: { text: '' }, nota: { text: 'rascunho antigo', y: 40 } })

  await mac.type('nome', 'Ana')
  assert.equal(await mac.back(), 'done')
  assert.equal(mac.boxes.nome!.text, '')
  mac.state.focus = 'nota'
  mac.state.part = { at: 0, length: 15 }
  await mac.press({ action: 'live_keys', keys: 'delete' })
  await mac.type('nota', 'novo')
  assert.equal(mac.boxes.nota!.text, 'novo')
  assert.equal(await mac.back(), 'done')
  assert.equal(mac.boxes.nota!.text, 'rascunho antigo')
})

test('undo again goes to the field before, each in its place', async () => {
  const mac = desk({ nome: { text: 'Ana' }, cidade: { text: '', y: 40 } })

  await mac.type('nome', ' Souza')
  await mac.click('AXRadioButton')
  await mac.type('cidade', 'Recife')
  assert.equal(await mac.back(), 'done')
  assert.deepEqual([mac.boxes.nome!.text, mac.boxes.cidade!.text], ['Ana Souza', ''])
  assert.equal(await mac.back(), 'done')
  assert.equal(mac.boxes.nome!.text, 'Ana')
})

test('a text that the person changed, or another window or tab, is not touched', async () => {
  type Mac = ReturnType<typeof desk>

  for (const meanwhile of [
    ({ boxes }: Mac) => {
      boxes.nome!.text += '!'
    },
    ({ state }: Mac) => {
      state.front = { ...state.front, windowId: 9 }
    },
    ({ state }: Mac) => {
      state.front = { ...state.front, stepTab: '2:2' }
    },
    ({ state }: Mac) => {
      state.refuse = true
    },
  ]) {
    const mac = desk({ nome: { text: 'Ana' } })

    await mac.type('nome', ' Souza')
    await mac.undo.prepare(
      ...([{ action: 'scroll', target: {} }, {}, AbortSignal.abort(), 0] as never as Parameters<
        typeof mac.undo.prepare
      >),
    )
    meanwhile(mac)
    const { text } = mac.boxes.nome!

    assert.equal(await mac.back(), 'changed')
    assert.equal(mac.boxes.nome!.text, text)
  }
})

test('when the cursor leaves before the way back is written, nothing else is erased or changed', async () => {
  for (const before of ['', 'Ana Lima']) {
    const mac = desk({ nome: { text: before }, lista: { text: 'mensagem importante', y: 40 } })

    await mac.type('nome', 'Bia', { at: 0, length: before.length })
    const answer = await mac.back(() => {
      mac.state.focus = 'lista'
      mac.state.part = { at: 0, length: 19 }
    })

    assert.equal(answer, 'changed')
    assert.deepEqual([mac.boxes.nome!.text, mac.boxes.lista!.text], ['Bia', 'mensagem importante'])
  }
})

test('another field with the earlier text in it is no proof that this one went back', async () => {
  const mac = desk({ nome: { text: '' }, outro: { text: '', y: 40 } })

  await mac.type('nome', 'Ana')
  mac.state.lost = 'outro'
  assert.equal(await mac.back(), 'unsure')
  assert.equal(mac.boxes.nome!.text, 'Ana')
})

test('after a button, a menu or Return nothing is put back, and the answer says so', async () => {
  for (const act of [
    (mac: ReturnType<typeof desk>) => mac.click('AXButton'),
    (mac: ReturnType<typeof desk>) => mac.press({ action: 'live_keys', keys: 'return' }),
    (mac: ReturnType<typeof desk>) => mac.press({ action: 'menu', menu: 'File > Send' }),
  ]) {
    const mac = desk({ nome: { text: 'Ana' } })

    await mac.type('nome', ' Souza')
    await act(mac)
    assert.equal(await mac.back(), 'none')
    assert.equal(mac.boxes.nome!.text, 'Ana Souza')
  }
})

test('a password, a code or a card is never read, and the step writes all the same', async () => {
  for (const names of [
    ['Senha'],
    ['', 'user_password'],
    ['Verification code'],
    ['Número do cartão'],
    ['userPassword'],
    ['loginPassword'],
    ['pwd'],
    ['PIN'],
    ['API key'],
    ['Token'],
    ['CPF'],
    ['Resposta secreta'],
  ]) {
    const mac = desk({ campo: { text: 'x', names } })

    await mac.type('campo', 'y')
    assert.equal(mac.boxes.campo!.text, 'xy')
    assert.equal(await mac.back(), 'none')
    assert.deepEqual(mac.state.reads, [], names.join())
  }
})

test('a field that cannot be read is written as before, and no older text takes its place', async () => {
  const mac = desk({ nome: { text: 'Ana' }, outro: { text: 'a', y: 40 } })

  await mac.type('nome', ' Souza')
  await mac.back()
  await mac.type('nome', ' Lima')
  assert.equal(mac.boxes.nome!.text, 'Ana Lima')
  mac.state.readable = false
  await mac.type('outro', 'b')
  mac.state.readable = true
  assert.equal(mac.boxes.outro!.text, 'ab')
  assert.equal(await mac.back(), 'none')
})

test('when the page moves as it is typed in, the text of another field is never kept', async () => {
  let nome = 'Ana'
  const cidade = { text: 'Recife', y: 40 }
  const mac = desk({
    nome: {
      get text() {
        return nome
      },
      // A warning above pushes the fields down: the second one is now where the first one was.
      set text(typed) {
        nome = typed
        this.y = -40
        cidade.y = 0
      },
    },
    cidade,
  })

  await mac.type('nome', ' Souza')
  assert.equal(await mac.back(), 'none')
  assert.deepEqual([nome, cidade.text], ['Ana Souza', 'Recife'])
})

test('a field that puts what was typed in its own format goes back all the same', async () => {
  let fone = ''
  const mac = desk({
    fone: {
      get text() {
        return fone
      },
      set text(typed) {
        fone = typed.replace(/^(\d{2})(\d{5})(\d{4})$/, '($1) $2-$3')
      },
    },
  })

  await mac.type('fone', '11999998888')
  assert.equal(fone, '(11) 99999-8888')
  assert.equal(await mac.back(), 'done')
  assert.equal(mac.boxes.fone!.text, '')
})

test('in Background nothing is read, and a terminal is never read', async () => {
  const mac = desk({ nome: { text: 'Ana' } })

  mac.state.mode = 'background'
  await mac.type('nome', '!')
  mac.state.mode = 'act'
  mac.state.front = { ...mac.state.front, bundleId: 'com.apple.Terminal', appName: 'Terminal' }
  await mac.type('nome', '!')
  assert.equal(await mac.back(), 'none')
  assert.deepEqual(mac.state.reads, [])
})

test('the text is gone after ten minutes, and with the session', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const mac = desk({ nome: { text: 'Ana' } })
  const settle = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  }

  await mac.type('nome', ' Souza')
  await settle()
  mac.state.clock = KEEP_MS
  t.mock.timers.tick(KEEP_MS)
  // So long after, "undo" is about what the person did in the app.
  assert.equal(await mac.back(), null)
  await mac.type('nome', ' Lima')
  await settle()
  mac.undo.clear()
  assert.equal(await mac.back(), null)
  await mac.type('nome', ' Dias')
  await settle()
  mac.state.session = 'two'
  assert.equal(await mac.back(), 'none')
  assert.equal(mac.boxes.nome!.text, 'Ana Souza Lima Dias')
})

test('no one else writes through the way back', async () => {
  const mac = desk({ nome: { text: 'Ana' } })

  assert.equal(
    await mac.press({ action: 'put_back', text: 'x', chosen: { at: 0, length: 0, whole: '' } }),
    'refused',
  )
  assert.equal(mac.boxes.nome!.text, 'Ana')
})

test('with nothing done by Skyberga, or no helper to read, undo stays with the app', async () => {
  assert.equal(await desk({ nome: { text: 'Ana' } }).back(), null)
  const undo = createUndoText({} as never, { look: async () => null, grant: () => null })

  assert.equal(
    await undo.putBack(new AbortController().signal, () => assert.fail('wrote something')),
    null,
  )
})
