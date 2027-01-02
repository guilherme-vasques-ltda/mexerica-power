// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { frameChanged, FRAME_GRID } from './capture-adapter.ts'
import {
  checkNativeDraft,
  readNativeFields,
  prepareNativeExecution,
  readsFields,
  spareExecutor,
  verifyNativeAction,
} from './execution-adapter.ts'
import { textFingerprint } from './step-draft.ts'

test('a computer is said to read fields back only when its helper takes the check', () => {
  const runtime = new URL('../../../../local-runtime/', import.meta.url)

  for (const [source, helper] of [
    ['skyberga-executor.swift', 'skyberga-executor'],
    ['mexerica/skyberga-windows.cs', 'skyberga-windows.exe'],
    ['mexerica/skyberga-x11.py', 'skyberga-x11.py'],
  ])
    assert.equal(
      readsFields('/app/' + helper),
      readFileSync(new URL(source!, runtime), 'utf8').includes('--check-draft'),
      helper,
    )
})

test('the read-only draft check sends only the binding through the private pipe and fails closed', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'draft-'))
  const executable = join(folder, 'executor')
  const target = { pid: 2, startTime: '1:1', windowId: 3 }
  const draft = {
    title: textFingerprint('Bia - Chat'),
    text: textFingerprint('Draft'),
    role: 'AXTextField',
    bounds: { x: 0, y: 0, width: 10, height: 10 },
    identity: { identifier: textFingerprint('body'), title: null, description: null, label: null },
  }
  const check = (keys?: string, signal = new AbortController().signal) =>
    checkNativeDraft(executable, target, draft, keys, signal)

  t.after(() => rmSync(folder, { recursive: true }))
  assert.equal(await check(), false)
  for (const [keys, reply, expected] of [
    [undefined, 'echo match', true],
    ['return', 'echo match', true],
    ['return', 'echo match; exit 1', false],
    ['enter', 'echo match; echo extra', false],
    [undefined, 'echo ready 1', false],
  ] as const) {
    const body = JSON.stringify({ ...target, draft, keys })

    writeFileSync(
      executable,
      `#!/bin/sh
[ "$#" = 1 ] && [ "$1" = --check-draft ] || exit 1
read -r input
[ "$input" = '${body}' ] || exit 1
${reply}
`,
      { mode: 0o700 },
    )
    assert.equal(await check(keys), expected)
    assert.equal(await check(keys, AbortSignal.abort()), false)
  }
})

test('the fields of a form are read by one run of the helper, all of them or none', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'executor-'))
  const executable = join(folder, 'executor')
  const runs = join(folder, 'runs')
  const at = { pid: 42, startTime: '1:2', windowId: 7, behind: false }
  const field = (title: string) => ({ title }) as never
  const read = (reply: string, signal = new AbortController().signal) => {
    writeFileSync(
      executable,
      `#!/bin/sh\n[ "$*" = --read-fields ] || exit 1\nread -r input\necho "$input" >> '${runs}'\n${reply}\n`,
      { mode: 0o700 },
    )

    return readNativeFields(executable, at, [field('Nome'), field('Cidade')], signal)
  }

  t.after(() => rmSync(folder, { recursive: true }))
  assert.deepEqual(await read(`echo '{"texts":["Nair","Recife"]}'`), ['Nair', 'Recife'])
  assert.deepEqual(
    readFileSync(runs, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line)),
    [{ ...at, drafts: [{ title: 'Nome' }, { title: 'Cidade' }] }],
  )
  for (const reply of [
    `echo '{"texts":["Nair"]}'`,
    `echo '{"texts":["Nair",null]}'`,
    `echo '{"text":"Nair"}'`,
    'echo null',
    'echo Nair',
    `echo '{"texts":["Nair","Recife"]}'; exit 1`,
  ])
    assert.equal(await read(reply), null, reply)
  assert.equal(await read(`echo '{"texts":["Nair","Recife"]}'`, AbortSignal.abort()), null)
})

test('a long text has more time to be written, and a short one has no more than before', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'executor-'))
  const executable = join(folder, 'executor')
  const done = '{"verified":true,"via":"pid-events","observedSummary":"value_changed"}'

  t.after(() => rmSync(folder, { recursive: true }))
  writeFileSync(
    executable,
    `#!/bin/sh\necho "ready $(date +%s)"\nread -r input\nsleep 1.7\necho '${done}'\n`,
    { mode: 0o700 },
  )
  for (const [text, verified] of [
    ['a'.repeat(20), false],
    ['a'.repeat(300), true],
    ['ab\n'.repeat(8), true],
  ] as const) {
    const job = await prepareNativeExecution(
      executable,
      {
        pid: 2,
        startTime: '1:1',
        windowId: 3,
        mode: 'act',
        action: 'type_text',
        role: 'AXTextArea',
        bounds: { x: 0, y: 0, width: 10, height: 10 },
        text,
      },
      performance.now() + 900,
      new AbortController().signal,
    )
    const result = await job!.send()

    assert.equal(typeof result === 'object', verified, text)
  }
})

test('an executor that does not say how it acted wrote nothing, and any other odd answer is unknown', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'executor-'))
  const executable = join(folder, 'executor')

  t.after(() => rmSync(folder, { recursive: true }))
  for (const [answer, expected] of [
    ['{"verified":false}', 'not_dispatched'],
    ['{"verified":true}', 'unknown'],
    ['{}', 'unknown'],
    ['{"verified":false,"via":"magic"}', 'unknown'],
    ['not json', 'unknown'],
  ] as const) {
    writeFileSync(
      executable,
      "#!/bin/sh\necho 'ready 1'\nread request\necho '" + answer + "'\nread end\n",
    )
    chmodSync(executable, 0o700)
    const job = await prepareNativeExecution(
      executable,
      {
        pid: 2,
        startTime: '1:1',
        windowId: 3,
        mode: 'act',
        action: 'click',
        role: 'AXButton',
        bounds: { x: 0, y: 0, width: 10, height: 10 },
        button: 'left',
      },
      performance.now() + 900,
      new AbortController().signal,
    )

    assert.ok(job)
    assert.equal(await job.send(), expected, answer)
    job.discard()
  }
})

test('a control in hand is only used after one more look says it is still the place', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'executor-'))
  const executable = join(folder, 'executor')

  t.after(() => rmSync(folder, { recursive: true }))
  writeFileSync(
    executable,
    `#!/bin/sh
echo 'ready 1'
read -r request
case "$request" in
  *'"hold":true'*) echo held; read -r word; [ "$word" = go ] || { echo '{"verified":false}'; read end; exit; } ;;
esac
echo '{"verified":false,"via":"ax-press","observedSummary":"no_change"}'
read end
`,
    { mode: 0o700 },
  )
  const pressed = { evidence: { verified: false, via: 'ax-press', observedSummary: 'no_change' } }

  for (const [still, expected] of [
    [undefined, { ...pressed, verification: 'unknown' }],
    [async () => true, { ...pressed, verification: 'unknown' }],
    [async () => false, 'not_dispatched'],
    [() => Promise.reject(new Error('no look')), 'not_dispatched'],
  ] as const) {
    const job = await prepareNativeExecution(
      executable,
      {
        pid: 2,
        startTime: '1:1',
        windowId: 3,
        mode: 'background',
        action: 'click',
        role: 'AXButton',
        bounds: { x: 0, y: 0, width: 10, height: 10 },
        button: 'left',
      },
      performance.now() + 900,
      new AbortController().signal,
    )

    assert.ok(job)
    assert.deepEqual(await job.send(still), expected)
    job.discard()
  }
})

test('a key says whether Mexerica has the keyboard as it leaves, not when it was prepared', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'executor-'))
  const executable = join(folder, 'executor')
  let writing = false

  t.after(() => rmSync(folder, { recursive: true }))
  writeFileSync(
    executable,
    `#!/bin/sh
echo 'ready 1'
read -r request
case "$request" in
  *'"appHasKeyboard":true'*) echo '{"verified":false}' ;;
  *) echo '{"verified":false,"via":"pid-events","observedSummary":"unconfirmed"}' ;;
esac
read end
`,
    { mode: 0o700 },
  )
  for (const [starts, expected] of [
    [true, 'not_dispatched'],
    [false, 'unknown'],
  ] as const) {
    writing = !starts
    const job = await prepareNativeExecution(
      executable,
      {
        pid: 2,
        startTime: '1:1',
        windowId: 3,
        mode: 'act',
        action: 'keys',
        role: 'AXWindow',
        bounds: { x: 0, y: 0, width: 10, height: 10 },
        keys: 'cmd+d',
        appHasKeyboard: () => writing,
      },
      performance.now() + 900,
      new AbortController().signal,
    )

    writing = starts
    const result = await job!.send()

    assert.equal(typeof result === 'object' ? result.verification : result, expected)
    job!.discard()
  }
})

test('a Mac session prepares the next helper before the request without giving it any input', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'executor-'))
  const executable = join(folder, 'executor')
  const waiting = join(folder, 'waiting')
  const sent = join(folder, 'sent')
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!

  t.after(() => {
    Object.defineProperty(process, 'platform', platform)
    spareExecutor.drop()
    rmSync(folder, { recursive: true })
  })
  writeFileSync(
    executable,
    `#!/bin/sh
[ "$1" = --warm ] || exit 1
echo $$ > '${waiting}'.$$
mv '${waiting}'.$$ '${waiting}'
read -r line || exit 1
[ "$line" = clock ] || exit 1
echo 'ready 1'
read -r request || exit 1
echo $$ > '${sent}'
echo '{"verified":false}'
read end
`,
    { mode: 0o700 },
  )
  Object.defineProperty(process, 'platform', { ...platform, value: 'darwin' })
  spareExecutor.keep(executable)
  for (let i = 0; i < 100 && !existsSync(waiting); i++)
    await new Promise((resolve) => setTimeout(resolve, 10))
  assert.ok(existsSync(waiting))
  const first = readFileSync(waiting, 'utf8')
  const job = await prepareNativeExecution(
    executable,
    {
      pid: 2,
      startTime: '1:1',
      windowId: 3,
      mode: 'act',
      action: 'type_text',
      role: 'AXTextField',
      bounds: { x: 0, y: 0, width: 10, height: 10 },
      text: 'Test',
    },
    performance.now() + 900,
    new AbortController().signal,
  )

  assert.ok(job)
  t.after(job.discard)
  assert.equal(existsSync(sent), false)
  assert.equal(await job.send(), 'not_dispatched')
  assert.equal(readFileSync(sent, 'utf8'), first)
})

test('on Windows the deadline does not age with the ready line of a waiting executor', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'executor-'))
  const executable = join(folder, 'executor')
  const seen = join(folder, 'request')
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!

  t.after(() => {
    Object.defineProperty(process, 'platform', platform)
    rmSync(folder, { recursive: true })
  })
  writeFileSync(
    executable,
    `#!/bin/sh\necho 'ready 1'\nread -r request\necho "$request" > '${seen}'\necho '{"verified":false}'\nread end\n`,
    { mode: 0o700 },
  )
  const starting = prepareNativeExecution(
    executable,
    {
      pid: 2,
      startTime: '1:1',
      windowId: 3,
      mode: 'act',
      action: 'click',
      role: 'AXButton',
      bounds: { x: 0, y: 0, width: 10, height: 10 },
      button: 'left',
    },
    performance.now() + 900,
    new AbortController().signal,
  )

  // Only after the start: Node itself starts programs differently on Windows.
  Object.defineProperty(process, 'platform', { ...platform, value: 'win32' })
  const job = await starting

  assert.ok(job)
  await job.send()
  job.discard()
  const { deadlineNs } = JSON.parse(readFileSync(seen, 'utf8')) as { deadlineNs: string }
  const left = Number(BigInt(deadlineNs) - process.hrtime.bigint()) / 1e6

  assert.ok(left > 0 && left <= 900, String(left))
})

test('B2 an independent color change cannot verify an unconfirmed AX press', () => {
  const size = FRAME_GRID.width * FRAME_GRID.height * 4
  const before = Buffer.alloc(size, 15)
  const after = Buffer.alloc(size, 180)

  assert.equal(frameChanged(before, after), true)
  const receipt = {
    verification: 'unknown',
    evidence: { via: 'ax-press', verified: false, observedSummary: 'unconfirmed' },
  } as const

  assert.deepEqual(verifyNativeAction('click', receipt), receipt)
  assert.deepEqual(
    verifyNativeAction('click', {
      verification: 'verified',
      evidence: { via: 'ax-press', verified: true, observedSummary: 'content_changed' },
    }),
    receipt,
  )
})
