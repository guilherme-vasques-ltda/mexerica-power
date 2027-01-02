// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, mock, setSystemTime, test } from 'bun:test'
import { stepResult } from './step-report'
import { stepsToolDefinition } from './steps-tool'
import { skybergaModules } from './wiring'

const owner = { userId: 'owner', deviceId: 'computer', conversationId: 'chat' }
const grant = { ...owner, sessionId: 'session', generation: 1, mode: 'act' }
const ctx = {
  userId: 'owner',
  teamId: 'team',
  sessionId: 'chat',
  turnKey: 'turn',
  turnOrigin: 'user' as const,
  turnHuman: true,
  locale: 'en',
}
const steps = [{ action: 'open_app', app: 'Notes' }]
/** A paused answer takes the computer 15 s. */
const held = () => setSystemTime(new Date(Date.now() + 15_000))

async function setup(
  options: {
    recipients?: boolean
    replaceText?: boolean
    replaceField?: boolean
    windows?: boolean
    fileTexts?: boolean
    steps?: boolean
    answers?: unknown[]
    lost?: boolean
    /** How many requests in a row find the connection lost, from the first of this kind. */
    drops?: { op: string; times: number }
    away?: number
    /** What `status` answers in place of a session. */
    held?: unknown
    /** What a newer Mexerica answers to the steps, having waited for them. */
    first?: unknown
  } = {},
) {
  const calls: { op: string; fields?: Record<string, unknown> }[] = []
  const drops = { op: '', times: 0, ...options.drops }
  let away = options.away ?? 0
  const answers = [...(options.answers ?? [{ status: 'done', steps: [], screen: null }])]
  const request = async (op: string, fields?: Record<string, unknown>) => {
    if (op !== 'status') calls.push({ op, fields })
    if (op === drops.op && drops.times-- > 0) throw new Error('dropped')
    if (op === 'status' && options.held !== undefined) return options.held
    if (op === 'status')
      return {
        grant,
        steps: options.steps ?? true,
        recipients: options.recipients ?? true,
        replaceText: options.replaceText,
        replaceField: options.replaceField,
        windows: options.windows,
        fileTexts: options.fileTexts,
      }
    if (op === 'steps') return options.first ?? { status: 'running', steps: [] }
    if (options.lost) throw new Error('lost')

    const answer = answers.shift() ?? null

    if ((answer as { status?: string } | null)?.status === 'paused') held()

    return answer
  }
  const module = await skybergaModules(
    () => true,
    async () => {
      if (away-- > 0) return null

      return { owner, request }
    },
    async () => {
      calls.push({ op: 'mark' })
    },
    undefined,
    async () => {},
  )[0]!()

  return { calls, run: module.handlers(ctx).skyberga_steps!, module }
}

test('steps that are over in the first answer are not asked for again', async () => {
  const first = { status: 'done', steps: [{ index: 0, status: 'done' }], screen: null }
  const over = await setup({ first })

  expect((await over.run({ steps })).structuredContent).toMatchObject({ status: 'done' })
  expect(over.calls.map(({ op }) => op)).toEqual(['mark', 'steps'])
  expect(over.calls[1]!.fields).toMatchObject({ wait: 1 })
  const paused = await setup({ first: { status: 'paused', steps: [] } })

  expect((await paused.run({ steps })).structuredContent).toMatchObject({ status: 'done' })
  expect(paused.calls.map(({ op }) => op)).toEqual(['mark', 'steps', 'steps-wait'])
})

test('only a computer that advertises replacement gets a replacement list', async () => {
  const steps = [
    { action: 'type', role: 'AXTextField', label: 'Address', text: 'New', replace: true },
  ]
  const old = await setup()

  expect((await old.run({ steps })).isError).toBe(true)
  expect(old.calls).toEqual([])

  for (const able of [{ replaceText: true }, { replaceField: true }]) {
    const ready = await setup(able)

    await ready.run({ steps })
    expect(ready.calls[1]?.fields?.steps).toEqual(steps)
  }

  const wrongAction = await setup({ replaceText: true })

  expect((await wrongAction.run({ steps: [{ action: 'click', replace: true }] })).isError).toBe(
    true,
  )
  expect(wrongAction.calls).toEqual([])
})

test('a computer that cannot go to another window of an app gets none of the steps', async () => {
  const steps = [{ action: 'switch_window', window: 'guests.txt' }]
  const old = await setup()
  const ready = await setup({ windows: true })
  const reply = await old.run({ steps })

  expect([reply.isError, JSON.stringify(reply)]).toEqual([
    true,
    expect.stringContaining('does not support switch_window'),
  ])
  expect(old.calls).toEqual([])
  await ready.run({ steps })
  expect(ready.calls[1]?.fields?.steps).toEqual(steps)
})

test('only a computer that takes the steps on files gets them, and never a covered text', async () => {
  const steps = [{ action: 'write_file', to: 'Desktop/a.txt', text: 'pão' }]
  const old = await setup()
  const ready = await setup({ fileTexts: true })

  expect(JSON.stringify(await old.run({ steps }))).toContain('does not support find_files')
  expect(old.calls).toEqual([])
  const covered = await ready.run({ steps: [{ ...steps[0], text: 'Ana [redacted]' }] })

  expect(JSON.stringify(covered)).toContain('Do not write it back')
  expect(ready.calls).toEqual([])
  await ready.run({ steps })
  expect(ready.calls[1]?.fields?.steps).toEqual(steps)
})

test('a replacement containing a screen redaction refuses the whole list before dispatch', async () => {
  const { run, calls } = await setup({ replaceText: true })
  const reply = await run({
    steps: [
      { action: 'open_app', app: 'Notepad' },
      { action: 'type', role: 'AXTextArea', text: 'Call [redacted] tomorrow', replace: true },
    ],
  })

  expect(reply.isError).toBe(true)
  expect(JSON.stringify(reply.content)).toContain('[redacted] stands for text the screen hides')
  expect(calls).toEqual([])
})

test('starts the steps once with the session grant and waits until they end', async () => {
  const { run, calls } = await setup({
    answers: [
      { status: 'running', steps: [] },
      { status: 'done', steps: [{ index: 0, status: 'done' }], screen: null },
    ],
  })
  const reply = await run({ steps })

  expect(reply.structuredContent).toMatchObject({ status: 'done' })
  expect(calls.map(({ op }) => op)).toEqual(['mark', 'steps', 'steps-wait', 'steps-wait'])
  expect(calls[1]!.fields).toMatchObject({ grant, turnId: 'turn', steps })
  expect(calls[1]!.fields!.asked).toBeNumber()
  expect(calls[2]!.fields).toEqual({ work: calls[1]!.fields!.work, turnId: ctx.turnKey })
})

test('only a person’s own turn connects to the computer for steps, reads and follow-ups', async () => {
  const open = mock(async () => ({
    owner,
    request: async () => ({ grant, steps: true, recipients: true }),
  }))
  const mark = mock(async () => {})
  const module = await skybergaModules(() => true, open, mark)[0]!()

  for (const change of [
    { turnKey: undefined },
    { turnOrigin: undefined },
    { turnOrigin: 'trigger' as const },
    { turnHuman: undefined },
    { turnHuman: false },
  ]) {
    const run = module.handlers({ ...ctx, ...change }).skyberga_steps!

    for (const input of [{ steps }, { steps: [] }, {}, { work: 'w1' }]) {
      const reply = await run(input)

      expect(reply.isError).toBe(true)
      expect(JSON.stringify(reply.content)).toContain('policy_denied')
      expect(reply.structuredContent).toBeUndefined()
    }
  }
  expect(open).not.toHaveBeenCalled()
  expect(mark).not.toHaveBeenCalled()
})

test('a new list while the person holds a pause says to press Continue and starts nothing', async () => {
  const { run, calls } = await setup({ held: { kind: 'busy_human', status: 409 } })

  for (const input of [{ steps }, { steps: [] }]) {
    const reply = await run(input)

    expect(reply.isError).toBe(true)
    expect(JSON.stringify(reply.content)).toContain('busy_human')
    expect(JSON.stringify(reply.content)).toContain('press Continue')
  }
  expect(calls).toEqual([])
})

test('a computer that says nothing about a session is still refused', async () => {
  const { run } = await setup({ held: null })

  expect(JSON.stringify((await run({ steps })).content)).toContain('policy_denied')
})

test('a pause still held when the call ends is answered, and its id picks it up again', async () => {
  const paused = { work: 'w1', status: 'paused', steps: [] }
  const { run, calls } = await setup({
    answers: [paused, paused, paused, { work: 'w1', status: 'done', steps: [] }],
  })

  expect((await run({ steps })).structuredContent).toMatchObject({ status: 'paused' })
  expect((await run({ work: 'w1' })).structuredContent).toMatchObject({ status: 'done' })
  expect(calls.filter(({ op }) => op === 'steps')).toHaveLength(1)
  setSystemTime()
})

test('wait requests keep the same context across transport retries', async () => {
  const { run, calls } = await setup({
    drops: { op: 'steps-wait', times: 1 },
  })

  expect((await run({ work: 'work' })).structuredContent).toMatchObject({ status: 'done' })
  expect(calls.filter(({ op }) => op === 'steps-wait')).toEqual([
    { op: 'steps-wait', fields: { work: 'work', turnId: ctx.turnKey } },
    { op: 'steps-wait', fields: { work: 'work', turnId: ctx.turnKey } },
  ])
})

test('a lookup accepts only the documented arguments', async () => {
  const open = mock(async () => null)
  const module = await skybergaModules(() => true, open)[0]!()
  const run = module.handlers(ctx).skyberga_steps!

  expect(await run({ work: 'work', turnId: ctx.turnKey })).toEqual({
    isError: true,
    content: [{ type: 'text', text: 'invalid_command' }],
  })
  expect(open).not.toHaveBeenCalled()
})

for (const reason of [undefined, 'notice_unavailable']) {
  test(`returns ${reason ?? 'a person cancelling'} unchanged and never starts again`, async () => {
    const report = {
      status: 'cancelled',
      steps: [{ index: 0, status: 'cancelled', ...(reason && { reason }) }],
      left: [],
    }
    const { run, calls } = await setup({ answers: [report] })

    expect((await run({ steps })).structuredContent).toEqual(report)
    expect(calls.map(({ op }) => op)).toEqual(['mark', 'steps', 'steps-wait'])
  })
}

test('an interruption after dispatch is not reported as a cancelled send', async () => {
  const earlier = { index: 0, status: 'done', ms: 21 }
  const send = { index: 1, status: 'uncertain', reason: 'cancelled', ms: 43 }
  const report = { status: 'uncertain', steps: [earlier, send], left: [], screen: null }
  const { run, calls } = await setup({ answers: [report] })
  const reply = await run({ work: 'interrupted' })

  expect(reply.structuredContent).toEqual({
    ...report,
    steps: [earlier, { index: 1, status: 'uncertain', ms: 43 }],
  })
  expect(JSON.stringify(reply.content)).not.toContain('cancelled')
  expect(calls.map(({ op }) => op)).toEqual(['mark', 'steps-wait'])
})

test('losing access while waiting is not a receipt or permission to try again', async () => {
  const { run, calls } = await setup({ answers: [null] })
  const reply = await run({ steps })

  expect(reply.isError).toBe(true)
  expect(JSON.stringify(reply.content)).toContain('policy_denied')
  expect(reply.structuredContent).toBeUndefined()
  expect(calls.map(({ op }) => op)).toEqual(['mark', 'steps', 'steps-wait'])
})

test('a missing report after dispatch tells the caller to stop, even on lookup by id', async () => {
  const { run, calls } = await setup({ answers: [null, null] })
  const send = { action: 'click', role: 'AXButton', label: 'Send', ends: 'send', what: 'form' }
  const first = await run({ steps: [send] })
  const lookup = await run({ work: calls[1]!.fields!.work })

  for (const reply of [first, lookup]) {
    expect(reply.isError).toBe(true)
    expect(reply.structuredContent).toBeUndefined()
    expect(JSON.stringify(reply.content)).toContain('policy_denied')
    expect(JSON.stringify(reply.content)).toContain('may have run')
    expect(JSON.stringify(reply.content)).toContain('Never restart')
  }
  expect(calls.map(({ op }) => op)).toEqual(['mark', 'steps', 'steps-wait', 'mark', 'steps-wait'])
})

test('an ended session distinguishes a pending result from a fresh request', async () => {
  const request = mock(async (_op: string) => null)
  const module = await skybergaModules(
    () => true,
    async () => ({ owner, request }),
  )[0]!()
  const run = module.handlers(ctx).skyberga_steps!

  expect(JSON.stringify(await run({ work: 'prior' }))).toContain('may have run')
  expect(JSON.stringify(await run({ steps }))).not.toContain('may have run')
  expect(request.mock.calls).toEqual([['status'], ['status']])
})

test('a lost answer never starts the steps again', async () => {
  const { run, calls } = await setup({ lost: true })
  const reply = await run({ steps })

  expect(reply.isError).toBe(true)
  expect(JSON.stringify(reply)).toContain('may have run')
  expect(calls.filter(({ op }) => op === 'steps')).toHaveLength(1)
  expect(reply.structuredContent).toEqual({ status: 'unreachable', work: calls[1]!.fields!.work })
  expect(JSON.stringify(reply.content)).toContain(calls[1]!.fields!.work as string)
  const lostAgain = await run({ work: calls[1]!.fields!.work })

  expect(lostAgain.structuredContent).toEqual(reply.structuredContent)
  const asked = calls.map(({ op }) => op).filter((op) => op !== 'steps-wait')

  expect(asked).toEqual(['mark', 'steps', 'mark'])
  // It asks again for the same work, and not forever.
  expect(calls).toHaveLength(asked.length + 18)
})

test('a connection that drops and comes back does not end the request or repeat a step', async () => {
  for (const options of [
    { away: 2 },
    { drops: { op: 'status', times: 2 } },
    { drops: { op: 'steps', times: 1 } },
    { drops: { op: 'steps-wait', times: 3 } },
  ]) {
    const { run, calls } = await setup(options)
    const reply = await run({ steps })

    expect(reply.structuredContent).toMatchObject({ status: 'done' })
    expect(calls.filter(({ op }) => op === 'steps')).toHaveLength(1)
    const works = calls.filter(({ op }) => op === 'steps-wait').map(({ fields }) => fields!.work)

    expect(new Set(works)).toEqual(new Set([calls[1]!.fields!.work]))
  }
})

test('steps lost on the way are never started a second time', async () => {
  const { run, calls } = await setup({ drops: { op: 'steps', times: 1 }, answers: [null] })
  const reply = await run({ steps })

  expect(JSON.stringify(reply.content)).toContain('may have run')
  expect(calls.filter(({ op }) => op === 'steps')).toHaveLength(1)
})

test('the Agent is told to prefer one call for a page form, and never to type it twice', () => {
  const { description } = stepsToolDefinition

  expect(description).toContain('Prefer to type the fields of a page form and click its button in')
  expect(description).toContain('do not type them again')
  expect(description).toContain('try the button once more')
  expect(description).toContain('what: form is never for a message')
  expect(description).toContain('Opening the site again usually gives an empty form')
  expect(description).toContain('trying again does not send it: the person presses it')
  expect(description).not.toContain('ask the person to press it')
})

test('a page too long to be checked reaches the Agent as such, for the person to finish', async () => {
  const screen = { app: 'Safari', title: 'Form', controls: [], more: true, cut: true }
  const failed = { index: 0, status: 'failed', reason: 'target_changed' }
  const report = { status: 'failed', steps: [failed], left: [], screen }
  const { run } = await setup({ answers: [report] })
  const { description } = stepsToolDefinition

  expect((await run({ work: 'long' })).structuredContent).toEqual(report)
  expect(description).toContain('screen.cut: true means the page is too long to be checked whole')
  expect(description).toContain('in that same list')
  expect(description).toContain('Do not scroll, search, open the page again or try again')
  expect(description).toContain('ask the person to finish')
})

test('an older desktop, a scheduled turn and a malformed call run nothing', async () => {
  const old = await setup({ steps: false })

  expect((await old.run({ steps })).isError).toBe(true)
  expect(old.calls).toEqual([])
  // It has the steps and does not check who a message goes to.
  const unchecked = await setup({ recipients: false })

  expect((await unchecked.run({ steps })).isError).toBe(true)
  expect(unchecked.calls).toEqual([])
  const { run, calls, module } = await setup()
  const scheduled = module.handlers({ ...ctx, turnOrigin: 'trigger' }).skyberga_steps!

  expect((await scheduled({ steps })).isError).toBe(true)
  for (const bad of [
    { steps, grant },
    { steps, work: 'w1' },
    { work: 'not a work id' },
    { work: '' },
    { steps: 'all' },
    { steps: Array(21) },
  ])
    expect((await run(bad)).isError).toBe(true)
  expect(calls).toEqual([])
})

test('while the person holds the pause, the work is still asked for by its id', async () => {
  const calls: string[] = []
  const module = await skybergaModules(
    () => true,
    async () => ({
      owner,
      request: async (op: string) => {
        calls.push(op)
        if (op === 'steps-wait') held()

        // Paused, the computer shows no session to work in.
        return op === 'steps-wait'
          ? { work: 'w1', status: 'paused', steps: [], screen: null }
          : null
      },
    }),
    async () => {},
    undefined,
    async () => {},
  )[0]!()
  const run = module.handlers(ctx).skyberga_steps!

  expect((await run({ work: 'w1' })).structuredContent).toMatchObject({ status: 'paused' })
  expect(calls).toEqual(['status', 'steps-wait', 'steps-wait', 'steps-wait'])
  // A new list needs the session, and nothing is sent to the computer for it.
  calls.length = 0
  expect(JSON.stringify((await run({ steps })).content)).toContain('policy_denied')
  expect(calls).toEqual(['status'])
  setSystemTime()
})

test('after a pause the Agent hears what ran, what may have and what was not tried', async () => {
  const done = { index: 0, status: 'done' }
  const cut = { index: 1, status: 'uncertain', reason: 'cancelled' }
  const { run } = await setup({
    answers: [
      { work: 'w1', status: 'uncertain', resumed: true, total: 4, steps: [done, cut] },
      { work: 'w1', status: 'done', resumed: true, total: 1, steps: [done] },
      { work: 'w1', status: 'uncertain', total: 4, steps: [done, cut] },
    ],
  })
  const paused = (await run({ work: 'w1' })).structuredContent as { note?: string }

  expect(paused.note).toContain('paused')
  expect(paused.note).toContain('Ran: 0. May have run: 1. Not tried: 2, 3.')
  expect(paused.note).toContain('only what is still missing')
  expect((await run({ work: 'w1' })).structuredContent).not.toHaveProperty('note')
  expect((await run({ work: 'w1' })).structuredContent).not.toHaveProperty('note')
})

test('a pause is waited for as running work is, and the Agent is told when to stop', async () => {
  const paused = { work: 'w1', status: 'paused', steps: [] }
  const held = await setup({ answers: [paused, paused, paused, paused] })

  expect((await held.run({ work: 'w1' })).structuredContent).toMatchObject({ status: 'paused' })
  expect(held.calls.filter(({ op }) => op === 'steps-wait')).toHaveLength(3)
  const over = await setup({ answers: [paused, { work: 'w1', status: 'done', steps: [] }] })

  expect((await over.run({ work: 'w1' })).structuredContent).toMatchObject({ status: 'done' })
  expect(stepsToolDefinition.description).toContain('After three paused answers in a row')
  setSystemTime()
})

test('a step refused as already handled may have run', async () => {
  const { run } = await setup({
    answers: [
      {
        work: 'w1',
        status: 'failed',
        resumed: true,
        total: 3,
        steps: [
          { index: 0, status: 'done' },
          { index: 1, status: 'failed', reason: 'already_handled' },
        ],
      },
    ],
  })
  const { note } = (await run({ work: 'w1' })).structuredContent as { note?: string }

  expect(note).toContain('Ran: 0. May have run: 1. Not tried: 2.')
})

test('a form button held back after a pause is left for the person to press', async () => {
  const held = { index: 0, status: 'failed', reason: 'recipient_unknown' }
  const { run } = await setup({
    answers: [
      {
        work: 'w1',
        status: 'failed',
        resumed: true,
        fieldsBeforePause: true,
        total: 1,
        steps: [held],
      },
    ],
  })
  const { note } = (await run({ work: 'w1' })).structuredContent as { note?: string }

  expect(note).toContain('press the button themselves')
  expect(note).toContain('Do not type them again')
  expect(note).not.toContain('only what is still missing')
})

test('a look-up given on pause only reads once the person has pressed Continue', async () => {
  // The permission was asked while paused; by the time it runs the session is open again.
  const done = { work: 'w1', status: 'done', steps: [{ index: 0, status: 'done' }], screen: null }
  const { run, calls } = await setup({ answers: [done] })

  expect((await run({ work: 'w1' })).structuredContent).toMatchObject({ status: 'done' })
  expect(JSON.stringify((await run({ work: 'gone' })).content)).toContain('may have run')
  expect((await run({ work: 'w1', steps })).isError).toBe(true)
  expect(calls.map(({ op }) => op)).not.toContain('steps')
})

test('calls that did nothing tell the Agent to change its way, and then to stop', async () => {
  const noteOf = async (more: object) => {
    const answer = {
      status: 'failed',
      steps: [{ index: 0, status: 'failed' }],
      screen: null,
      ...more,
    }
    const { run } = await setup({ answers: [answer] })

    const { structuredContent } = await run({ steps })

    return (structuredContent as { note?: string } | undefined)?.note ?? ''
  }

  expect(await noteOf({})).toBe('')
  expect(await noteOf({ failures: 1 })).toBe('')
  expect(await noteOf({ failures: 1, repeated: true })).toContain('so it was not tried')
  expect(await noteOf({ failures: 2 })).toContain('take another way')
  expect(await noteOf({ failures: 5 })).toContain('Tell the person')
  expect(await noteOf({ failures: 5, fieldsBeforePause: true })).not.toContain('in a row')
})

test('the note of the person goes with its rule, and only when it is one', async () => {
  const text = 'Sign it: Best, Ana.'
  const personNote = { app: 'Mail', text }
  const done = { status: 'done', steps: [{ index: 0, status: 'done' }], screen: null }
  const answer = async (report: object) => {
    const { run } = await setup({ first: report })

    return (await run({ steps })).structuredContent as Record<string, unknown>
  }
  const told = await answer({ ...done, personNote })

  expect(told.personNote).toEqual(personNote)
  expect(told.note).toContain('It is a preference')
  expect(told.note).toContain('never changes what the bar asks, what is allowed or what is refused')
  expect(told.note).not.toContain('read_note')
  const first = await answer({
    status: 'failed',
    steps: [
      { index: 0, status: 'done' },
      { index: 1, status: 'failed', reason: 'read_note' },
    ],
    left: steps,
    failures: 3,
    personNote,
  })

  expect(first.note).toContain('read_note means nothing was done from that step on')
  expect(first.note).not.toContain('Do not repeat it')
  expect((await answer({ ...done, personNote: { app: 'Mail', text: null } })).personNote).toEqual({
    app: 'Mail',
    text: null,
  })
  expect(await answer(done)).not.toHaveProperty('note')
  for (const wrong of [text, { app: 'Mail', text: 'a'.repeat(501) }, { app: 'Mail' }, { text }]) {
    const report = await answer({ ...done, personNote: wrong })

    expect(report).not.toHaveProperty('personNote')
    expect(report).not.toHaveProperty('note')
  }
})

test('the Agent reads one line for each control, whatever the version of the computer', async () => {
  const controls = [
    { role: 'AXRadioButton', label: 'Friday', on: false },
    { role: 'AXCheckBox', label: 'News "today"', on: true },
    { role: 'AXTextArea', label: '', text: 'Milk\nEggs' },
    { role: 'AXButton', label: 'Book' },
  ]
  const { text } = stepResult({
    status: 'done',
    steps: [],
    screen: { app: 'Safari', controls },
  }).content[0] as { text: string }

  expect(JSON.parse(text).screen).toEqual({
    app: 'Safari',
    controls:
      'AXRadioButton "Friday" off\nAXCheckBox "News \\"today\\"" on\n' +
      'AXTextArea "" = "Milk\\nEggs"\nAXButton "Book"',
  })
})
