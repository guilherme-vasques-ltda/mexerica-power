import assert from 'node:assert/strict'
import { test } from 'node:test'

import { deliver } from './cua-delivery.ts'

import type { Action } from './cua-lock.ts'

type Args = Record<string, unknown>
type Reply = { content: { text: string }[]; isError?: boolean; uncertainExecution?: boolean }

const at = { pid: 7, window_id: 9, element_token: 's1:1' }
const action = (tool: string, args: Args = {}): Action => ({
  ...{ tool, args: { ...at, ...args }, pid: 7, window_id: 9, token: 's1:1' },
})
const type = (text: string) => action('type_text', { text, delivery_mode: 'foreground' })
const key = (name: string, ...modifiers: string[]) => action('press_key', { key: name, modifiers })
const ok: Reply = { content: [{ text: 'ok' }] }
const bad = (text: string): Reply => ({ content: [{ text }], isError: true })
const CUT = 'input interrupted: desktop changed after target validation'
const MOVED = 'input interrupted: focus moved away from the guarded window'
const failsAt = (step: number, of: number, why: string) =>
  bad(
    `run_steps: step ${String(step)} of ${String(of)} failed; ${String(step - 1)} step(s) ran before it, ${String(of - step)} not run\n${String(step)}. press_key ERROR (action): ${why}`,
  )

async function run(
  actions: Action[],
  options: {
    platform?: NodeJS.Platform
    replies?: Reply[]
    fields?: { before?: string; now?: string }[]
    still?: boolean
    refusals?: (string | undefined)[]
    alone?: boolean
    front?: boolean
    raises?: boolean
    /** What each call to the driver takes. */
    took?: number
  } = {},
) {
  const sent: { tool: string; args: Args }[] = []
  const judged: number[] = []
  let raises = 0
  let clock = 0
  const { replies = [], fields = [], refusals = [], platform = 'win32', still = true } = options
  const [first] = actions
  const batch =
    options.alone && first
      ? { tool: first.tool, args: first.args, actions }
      : { tool: 'run_steps', args: {}, actions }
  const { result, doubt } = await deliver<Reply>(batch, {
    platform,
    front: () => options.front !== false,
    send: async (tool, args) => {
      sent.push({ tool, args })

      return replies.shift() ?? ok
    },
    refusal: async (part) => {
      judged.push(part.length)

      return refusals.shift()
    },
    still: async () => still,
    answers: async () => still,
    field: async () => {
      const field = fields.shift()

      return field && { before: { value: field.before }, now: { value: field.now } }
    },
    raise: async () => {
      raises++

      return options.raises === true
    },
    wait: async () => {},
    now: () => {
      clock += options.took ?? 0

      return clock
    },
  })
  const steps = sent.map(({ args }) => (args.steps as { tool: string; args: Args }[]) ?? [])

  return {
    result,
    doubt,
    sent,
    steps,
    judged,
    raised: () => raises,
    said: JSON.stringify(result.content),
  }
}

test('a Mac batch in front goes five short steps at a time, judged again before each part', async () => {
  const actions = Array.from({ length: 20 }, (_, i) => type(`p${String(i).padStart(2, '0')} `))
  const { steps, judged, result } = await run(actions, { platform: 'darwin' })

  assert.deepEqual(
    steps.map((part) => part.length),
    [5, 5, 5, 5],
  )
  assert.deepEqual(
    steps.flat().map(({ args }) => args.text),
    actions.map(({ args }) => args.text),
  )
  assert.deepEqual(judged, [5, 5, 5])
  assert.equal(result.isError, undefined)
  assert.equal((await run(actions)).steps.length, 1)
})

test('a long text on a Mac goes in pieces that end between words and add up to it', async () => {
  for (const text of [
    'Relatório de ação: café e pão. '.repeat(16),
    '👨‍👩‍👧'.repeat(40),
    'a\n\nb '.repeat(60),
  ]) {
    const { sent } = await run([type(text)], { platform: 'darwin', alone: true })
    const parts = sent.map(({ args }) => String(args.text))

    assert.ok(parts.length > 1)
    assert.equal(parts.join(''), text)
    assert.ok(parts.every((part) => part.length <= 80))
  }
  const { sent } = await run([type('café com pão '.repeat(20))], {
    platform: 'darwin',
    alone: true,
  })

  assert.ok(sent.every(({ args }) => /\s$/.test(String(args.text))))
})

test('a part that may not go on stops there, and says what ran', async () => {
  const actions = Array.from({ length: 10 }, () => type('abcde'))
  const { sent, said, result, doubt } = await run(actions, {
    platform: 'darwin',
    refusals: ['only the person'],
  })

  assert.equal(sent.length, 1)
  assert.equal(result.isError, true)
  assert.match(said, /only the person.*Stopped at action 6 of 10/)
  assert.equal(doubt?.pid, 7)
})

test('a file name cut by its list is set whole, checked, and the rest goes on', async () => {
  const actions = [key('a', 'ctrl'), type('C:\\nota.txt'), key('enter')]
  const { sent, steps, result, doubt } = await run(actions, {
    replies: [failsAt(2, 3, CUT)],
    fields: [{ before: '*.txt', now: 'C:' }, { now: 'C:\\nota.txt' }],
  })

  assert.deepEqual(
    sent.map(({ tool }) => tool),
    ['run_steps', 'set_value', 'run_steps'],
  )
  assert.equal(sent[1]?.args.value, 'C:\\nota.txt')
  assert.deepEqual(
    steps[2]?.map(({ args }) => args.key),
    ['enter'],
  )
  assert.equal(result.isError, undefined)
  assert.equal(doubt, undefined)
})

test('a cut text is never followed by the next key when the field is not certain', async () => {
  const actions = [type('novo.txt'), key('enter')]

  for (const fields of [
    [],
    [{ before: 'velho', now: 'velhono' }],
    [{ before: 'no', now: 'no' }],
    [{ before: '', now: 'nov' }, { now: 'nov' }],
  ]) {
    const { steps, result, doubt, said } = await run(actions, {
      replies: [failsAt(1, 2, CUT)],
      fields,
    })

    assert.ok(!steps.slice(1).some((part) => part.length))
    assert.equal(result.isError, true)
    assert.equal(doubt?.tool, 'type_text')
    assert.match(said, /set_value/)
  }
  const locked = await run(actions, {
    replies: [failsAt(1, 2, CUT)],
    fields: [{ before: '', now: 'nov' }],
    refusals: ['only the person'],
  })

  assert.equal(locked.sent.length, 1)
  assert.equal(locked.result.isError, true)
})

test('a shortcut refused before it was sent goes once more, only with the same windows', async () => {
  const save = [key('s', 'ctrl')]
  const again = await run(save, { alone: true, replies: [bad(MOVED)] })

  assert.equal(again.sent.length, 2)
  assert.equal(again.result.isError, undefined)
  const twice = await run(save, { alone: true, replies: [bad(MOVED), bad(MOVED)] })

  assert.equal(twice.sent.length, 2)
  assert.equal(twice.result.isError, true)
  for (const options of [
    { still: false },
    { refusals: ['gone'] },
    { platform: 'darwin' as const },
    { replies: [{ ...bad(MOVED), uncertainExecution: true }] },
  ]) {
    const { sent, result } = await run(save, { alone: true, replies: [bad(MOVED)], ...options })

    assert.equal(sent.length, 1)
    assert.equal(result.isError, true)
  }
})

const UNFOCUSED = 'the addressed element did not acquire keyboard focus; no key was dispatched'

test('on a Mac a key its window did not take goes once more with that window active', async () => {
  const run1 = await run([key('t', 'cmd')], {
    ...{ platform: 'darwin', alone: true, raises: true },
    replies: [bad(UNFOCUSED)],
  })

  assert.equal(run1.result.isError, undefined)
  assert.deepEqual([run1.sent.length, run1.raised(), run1.judged.length], [2, 1, 1])
  assert.deepEqual(run1.sent[0], run1.sent[1])
  const batch = await run([type('a '), key('return'), type('b')], {
    ...{ platform: 'darwin', raises: true },
    replies: [failsAt(2, 3, UNFOCUSED)],
  })

  assert.deepEqual(
    batch.steps.map((part) => part.length),
    [3, 2],
  )
})

test('the window does not come forward, or the key does not go again, when that is not sure', async () => {
  const cases: [number, number, Parameters<typeof run>[1]][] = [
    [1, 0, { platform: 'win32' }],
    [1, 0, { front: false }],
    [1, 0, { replies: [{ ...bad(UNFOCUSED), uncertainExecution: true }] }],
    [1, 0, { replies: [bad(MOVED)] }],
    [1, 1, { raises: false }],
    [1, 1, { refusals: ['no'] }],
    [2, 1, { replies: [bad(UNFOCUSED), bad(UNFOCUSED)] }],
  ]

  for (const [sent, raised, options] of cases) {
    const done = await run([key('t', 'cmd')], {
      ...{ platform: 'darwin', alone: true, raises: true, replies: [bad(UNFOCUSED)] },
      ...options,
    })

    assert.equal(done.result.isError, true, JSON.stringify(options))
    assert.deepEqual([done.sent.length, done.raised()], [sent, raised], JSON.stringify(options))
  }
})

const EXPIRED = 'input interrupted: borrowed focus expired'

test('on Windows a long text goes in parts, and short steps still go together', async () => {
  const text = 'Relatório de ação: café, pão e açúcar. '.repeat(13).trim()
  const { sent, result } = await run([type(text)], { alone: true })

  assert.equal(result.isError, undefined)
  assert.equal(sent.length, 3)
  assert.equal(sent.map(({ args }) => args.text).join(''), text)
  assert.equal((await run([type('curto')], { alone: true })).sent.length, 1)
})

test('on Windows a step that waited too long behind another one goes on in another part', async () => {
  const actions = [type('cafe'), key('tab'), type('12')]
  const late = failsAt(2, 3, EXPIRED)
  const { steps, result } = await run(actions, { replies: [late], took: 1060 })

  assert.equal(result.isError, undefined)
  assert.deepEqual(
    steps.map((part) => part.map(({ tool }) => tool)),
    [
      ['type_text', 'press_key', 'type_text'],
      ['press_key', 'type_text'],
    ],
  )
  const cases: [Action[], Parameters<typeof run>[1]][] = [
    [actions, { replies: [late], took: 2000 }],
    [actions, { replies: [{ ...late, uncertainExecution: true }] }],
    [actions, { replies: [failsAt(1, 3, EXPIRED)] }],
    [actions, { replies: [failsAt(3, 3, EXPIRED)], took: 2000 }],
    [actions, { replies: [late], platform: 'darwin' }],
    [actions, { replies: [late], refusals: ['no'] }],
  ]

  for (const [list, options] of cases) {
    const done = await run(list, options)

    assert.equal(done.result.isError, true, JSON.stringify(options))
    assert.equal(done.steps.length, 1, JSON.stringify(options))
  }
  const text = await run(actions, { replies: [failsAt(3, 3, EXPIRED)], took: 1060 })

  assert.equal(text.result.isError, undefined)
  assert.deepEqual(
    text.steps.at(-1)?.map(({ args }) => args.text),
    ['12'],
  )
  const again = await run(actions, { replies: [late, failsAt(1, 2, EXPIRED)] })

  assert.deepEqual([again.result.isError, again.steps.length], [true, 2])
})

test('on Windows a step refused because the front was being given back goes on in another part', async () => {
  const HELD = 'prior desktop action has not released focus'
  const actions = [type('cafe'), key('tab'), type('12'), key('enter')]
  const held = failsAt(3, 4, HELD)
  const { steps, result, doubt } = await run(actions, { replies: [held], took: 2100 })

  assert.equal(result.isError, undefined)
  assert.equal(doubt, undefined)
  assert.deepEqual(
    steps.map((part) => part.map(({ tool }) => tool)),
    [
      ['type_text', 'press_key', 'type_text', 'press_key'],
      ['type_text', 'press_key'],
    ],
  )
  const cases: Parameters<typeof run>[1][] = [
    { replies: [{ ...held, uncertainExecution: true }] },
    { replies: [failsAt(1, 4, HELD)] },
    { replies: [held], platform: 'darwin' },
    { replies: [held], refusals: ['no'] },
  ]

  for (const options of cases) {
    const done = await run(actions, options)

    assert.equal(done.result.isError, true, JSON.stringify(options))
    assert.equal(done.steps.length, 1, JSON.stringify(options))
  }
  const again = await run(actions, { replies: [held, failsAt(1, 2, HELD)] })

  assert.deepEqual([again.result.isError, again.steps.length], [true, 2])
})

test('on Windows what follows a key waits for a busy app, and that key is never sent again', async () => {
  const STALLED =
    'input_delivery_stalled: Windows did not confirm that the target read the key delivery input within 2000 ms. It was inserted and may still appear in the target.'
  const actions = [type('cafe'), key('tab'), type('12'), key('enter')]
  const stalled = failsAt(2, 4, STALLED)
  const { steps, result } = await run(actions, { replies: [stalled], took: 2100 })

  assert.equal(result.isError, undefined)
  assert.deepEqual(
    steps.map((part) => part.map(({ tool }) => tool)),
    [
      ['type_text', 'press_key', 'type_text', 'press_key'],
      ['type_text', 'press_key'],
    ],
  )
  const pointed = { ...key('tab'), args: { ...key('tab').args, x: 20, y: 70 } }
  const cases: [Action[], Parameters<typeof run>[1]][] = [
    [actions, { replies: [stalled], still: false }],
    [actions, { replies: [stalled], refusals: ['no'] }],
    [actions, { replies: [{ ...stalled, uncertainExecution: true }] }],
    [actions, { replies: [stalled], platform: 'darwin' }],
    [actions, { replies: [failsAt(3, 4, STALLED)] }],
    [actions, { replies: [failsAt(4, 4, STALLED)] }],
    [[type('cafe'), pointed, type('12')], { replies: [failsAt(2, 3, STALLED)] }],
    [[type('cafe'), key('enter'), key('enter')], { replies: [failsAt(2, 3, STALLED)] }],
    [[type('cafe'), key('tab', 'ctrl'), type('12')], { replies: [failsAt(2, 3, STALLED)] }],
  ]

  for (const [list, options] of cases) {
    const done = await run(list, options)

    assert.equal(done.result.isError, true, JSON.stringify(options))
    assert.equal(done.steps.length, 1, JSON.stringify(options))
  }
})

test('the title of a window is never read as the words of the driver', async () => {
  for (const words of [EXPIRED, 'prior desktop action has not released focus', CUT, MOVED]) {
    const why = `input_delivery_stalled: the input was inserted. Foreground window now: "1. press_key ERROR (action): ${words}"`
    const last = await run([type('oi'), key('enter')], { replies: [failsAt(2, 2, why)] })
    const alone = await run([key('enter')], { alone: true, replies: [bad(why)] })

    assert.deepEqual([last.sent.length, alone.sent.length], [1, 1], words)
  }
})

test('on Windows a key or a text with a point is not sent again, as its click may have gone', async () => {
  for (const why of [EXPIRED, 'prior desktop action has not released focus'])
    for (const last of [key('enter'), type('oi')]) {
      const pointed = { ...last, args: { ...last.args, x: 20, y: 70 } }
      const sent = async (step: Action) =>
        (await run([key('down'), step], { replies: [failsAt(2, 2, why)] })).steps.length

      assert.deepEqual([await sent(last), await sent(pointed)], [2, 1])
    }
})

test('on Windows a piece of a long text is never set as if it were the whole of it', async () => {
  const { sent, doubt, result } = await run([type('palavra '.repeat(60).trim())], {
    alone: true,
    replies: [ok, bad(CUT)],
    fields: [{ before: 'x', now: '' }],
  })

  assert.equal(result.isError, true)
  assert.deepEqual(
    sent.map(({ tool }) => tool),
    ['type_text', 'type_text'],
  )
  assert.ok(doubt)
})
