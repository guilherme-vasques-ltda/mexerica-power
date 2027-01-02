import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

import { CuaHands } from './cua-hands.ts'

import type { CuaCall, CuaToolResult, ServerConfig } from '../local-runtime/cua-host.ts'

const EDITOR = { pid: 7, window_id: 9 }
const SHEET = { pid: 8, window_id: 10 }
const text = (value: string) => [{ type: 'text', text: value }]
const reply = (structuredContent: object, value = 'ok') =>
  ({ content: text(value), structuredContent }) as CuaToolResult
const said = (result: CuaToolResult) => JSON.stringify(result.content)

function setup(
  yes = true,
  window: {
    facts?: object
    whole?: object
    fails?: string
    outside?: number
    platform?: NodeJS.Platform
  } = {},
) {
  const asked: string[] = []
  const started: {
    env: Record<string, string>
    manifest: string
    calls: CuaCall[]
    over?: true
  }[] = []
  let closed = 0
  const hands = new CuaHands('s1', {
    platform: window.platform ?? 'darwin',
    appOf: async (pid) => {
      const id = { 7: 'com.apple.TextEdit', 8: 'org.libreoffice.script' }[pid]

      return id ? { app: { bundleId: id, name: id }, grant: { bundle_id: id } } : null
    },
    host: (_session, config: ServerConfig, onExit) => {
      const calls: CuaCall[] = []
      const { env } = config

      const driver: (typeof started)[number] = {
        env,
        manifest: readFileSync(env.CUA_DRIVER_CAPABILITY_MANIFEST_FILE ?? '', 'utf8'),
        calls,
      }

      started.push(driver)

      return {
        run: async (call: CuaCall) => {
          calls.push(call)
          if (window.fails && call.tool !== 'get_window_state')
            return { content: text(window.fails), isError: true } as CuaToolResult
          if (call.tool !== 'get_window_state') return reply({}, 'did ' + String(call.tool))
          if (started.length <= (window.outside ?? 0))
            return {
              content: text('protected resource is outside the capability manifest: pid 7'),
              isError: true,
            } as CuaToolResult

          return reply({
            elements: [{ element_token: `s${String(started.length)}:1`, role: 'AXTextArea' }],
            tree_markdown: 'tree',
            window_id: call.arguments?.window_id,
            ...window.facts,
          })
        },
        close: async () => {
          closed++
          driver.over = true
          onExit()
        },
      }
    },
  })
  const looked: string[] = []
  const wholeReads: Record<string, unknown>[] = []
  const run = (tool: string, args: Record<string, unknown>, allowed = true, turn = 't') =>
    hands.run({
      call: { session: 's1', turn, tool, arguments: args, computerAccess: 'apps' },
      signal: new AbortController().signal,
      elicit: async ({ message }) => {
        asked.push(message)

        return yes
      },
      allowed: () => allowed,
      config: { command: 'driver', args: [], env: { A: '1' } },
      look: async (name, args) => {
        looked.push(name)
        if (name === 'get_window_state') {
          wholeReads.push(args)

          return window.whole
            ? reply(window.whole)
            : ({ content: text('no'), isError: true } as CuaToolResult)
        }

        return name === 'list_apps'
          ? reply({ apps: [{ name: 'TextEdit', bundle_id: 'com.apple.TextEdit' }] })
          : reply({
              windows: [
                { ...EDITOR, title: 'nota.txt' },
                { ...SHEET, title: 'conta.ods' },
              ],
            })
      },
    })

  return { hands, run, started, looked, wholeReads, asked, closed: () => closed }
}

test('a window is read and acted on through one locked driver, named by its conversation', async () => {
  const { run, started, hands } = setup()
  const read = await run('get_window_state', {
    ...EDITOR,
    since: 'latest',
    screenshot_out_file: '/x',
  })

  assert.deepEqual((read as { structuredContent?: object }).structuredContent, { window_id: 9 })
  const typed = await run('type_text', { ...EDITOR, element_token: 's1:1', text: 'Olá' })

  assert.match(said(typed), /did type_text/)
  assert.equal(started.length, 1)
  const [driver] = started

  assert.ok(driver)
  assert.equal(driver.env.A, '1')
  assert.equal(driver.env.CUA_DRIVER_PERMISSION_MODE, 'bounded')
  assert.match(driver.manifest, /com.apple.TextEdit/)
  assert.deepEqual(
    driver.calls.map((call) => call.arguments),
    [
      { ...EDITOR, tree_format: 'both', session: 's1' },
      { ...EDITOR, element_token: 's1:1', text: 'Olá', session: 's1' },
    ],
  )
  await hands.close()
  assert.equal(existsSync(driver.env.CUA_DRIVER_POLICY_FILE ?? ''), false)
})

test('a new app restarts the driver with both apps, and old elements must be read again', async () => {
  const { run, started, closed } = setup()

  await run('get_window_state', EDITOR)
  await run('get_window_state', SHEET)
  assert.equal(started.length, 2)
  assert.equal(closed(), 1)
  assert.match(started[1]?.manifest ?? '', /TextEdit[\s\S]*libreoffice/)
  assert.match(said(await run('click', { ...EDITOR, element_token: 's1:1' })), /get_window_state/)
  await run('get_window_state', EDITOR)
  assert.match(said(await run('click', { ...EDITOR, element_token: 's2:1' })), /did click/)
  assert.equal(started.length, 2)
})

test('an allowed app the driver keeps out is read once more by another driver', async () => {
  const once = setup(true, { outside: 1 })
  const read = await once.run('get_window_state', EDITOR)

  assert.equal(read.isError, undefined)
  assert.deepEqual([once.started.length, once.closed()], [2, 1])
  assert.equal(once.started[0]?.manifest, once.started[1]?.manifest)
  assert.match(said(await once.run('click', { ...EDITOR, element_token: 's2:1' })), /did click/)
  const always = setup(true, { outside: 9 })

  assert.equal((await always.run('get_window_state', EDITOR)).isError, true)
  assert.equal(always.started.length, 2)
})

test('one bad step stops the whole batch before anything is sent', async () => {
  const { run, started } = setup()

  await run('get_window_state', EDITOR)
  const good = { tool: 'type_text', args: { ...EDITOR, element_token: 's1:1', text: 'a' } }
  const batch = await run('run_steps', {
    steps: [good, { tool: 'click', args: { ...EDITOR, element_token: 's1:2' } }],
  })

  assert.equal(batch.isError, true)
  assert.equal(started[0]?.calls.length, 1)
  const done = await run('run_steps', { steps: [good, good], observe: {} })

  assert.match(said(done), /did run_steps.*ok/)
  assert.deepEqual(
    started[0]?.calls.map((call) => call.tool),
    ['get_window_state', 'run_steps', 'get_window_state'],
  )
})

test('a window that is gone, an unknown process and a revoked access send nothing', async () => {
  const { run, started } = setup()

  assert.match(said(await run('click', { pid: 7, window_id: 99, x: 1, y: 1 })), /no longer there/)
  assert.match(said(await run('get_window_state', { pid: 99, window_id: 1 })), /cannot be verified/)
  assert.match(said(await run('click', { ...EDITOR, x: 1, y: 1 }, false)), /cancelled/)
  assert.equal(started.length, 0)
})

test('a launch names an installed app and reaches only the document it opens', async () => {
  const { run, started } = setup()

  assert.match(said(await run('launch_app', { name: 'Nope' })), /No installed app/)
  await run('launch_app', { name: 'TextEdit', urls: ['/Users/a/nota.txt'] })
  assert.match(started[0]?.manifest ?? '', /"\/Users\/a\/nota.txt"/)
  assert.deepEqual(started[0]?.calls[0]?.arguments, {
    bundle_id: 'com.apple.TextEdit',
    urls: ['/Users/a/nota.txt'],
    session: 's1',
  })
})

test('on Windows the driver that opened an app ends before a text brings it to the front', async () => {
  const { run, started, hands } = setup(true, { platform: 'win32' })
  const target = { ...EDITOR, element_token: 's2:1' }
  const over = () => started.map((driver) => !!driver.over)
  const tools = () => started.map(({ calls }) => calls.map(({ tool }) => tool))

  await run('launch_app', { name: 'TextEdit' })
  await run('get_window_state', EDITOR)
  await run('type_text', { ...target, text: 'a' })
  assert.deepEqual(over(), [false, false])
  await run('type_text', { ...target, text: 'b', delivery_mode: 'foreground' })
  assert.deepEqual(over(), [true, false])
  assert.deepEqual(tools(), [['launch_app'], ['get_window_state', 'type_text', 'type_text']])
  for (const last of [3, 4]) {
    await run('launch_app', { name: 'TextEdit' })
    assert.equal(started.length, last)
  }
  assert.deepEqual(over(), [true, false, true, false])
  await hands.close()
  assert.deepEqual(over(), [true, true, true, true])
})

test('each app is asked about once a turn, before anything is sent, and a no is kept out', async () => {
  const { run, started, asked } = setup()

  await run('get_window_state', EDITOR)
  assert.deepEqual(asked, [])
  for (const text of ['a', 'b']) await run('type_text', { ...EDITOR, element_token: 's1:1', text })
  await run('launch_app', { name: 'TextEdit' })
  assert.deepEqual(asked, ['com.apple.TextEdit'])
  assert.equal(started[0]?.calls.length, 4)
  await run('type_text', { ...EDITOR, element_token: 's1:1', text: 'c' }, true, 'next')
  assert.equal(asked.length, 2)

  const refused = setup(false)

  await refused.run('get_window_state', EDITOR)
  assert.match(
    said(await refused.run('click', { ...EDITOR, element_token: 's1:1' })),
    /did not allow/,
  )
  assert.match(said(await refused.run('launch_app', { name: 'TextEdit' })), /did not allow/)
  assert.equal(refused.started[0]?.calls.length, 1)
})

test('a large window is looked at whole before a point or a key with no element', async () => {
  const facts = { truncated: true, elements_complete: false }
  const whole = { truncated: false, elements: [{ element_token: 's1:1', role: 'AXButton' }] }
  const good = setup(true, { facts, whole })
  const point = { ...EDITOR, x: 1, y: 1 }

  assert.match(said(await good.run('click', point)), /get_window_state/)
  assert.equal(good.looked.includes('get_window_state'), false)
  await good.run('get_window_state', EDITOR)
  const step = { tool: 'click', args: point }

  assert.match(said(await good.run('run_steps', { steps: [step, step] })), /did run_steps/)
  assert.deepEqual(
    good.wholeReads.map(({ max_elements, timeout_ms }) => ({ max_elements, timeout_ms })),
    [{ max_elements: 5000, timeout_ms: 10_000 }],
  )
  assert.equal(good.looked.filter((name) => name === 'get_window_state').length, 1)
  assert.match(said(await good.run('click', { ...EDITOR, element_token: 's1:1' })), /did click/)
  assert.equal(good.looked.filter((name) => name === 'get_window_state').length, 2)

  const hidden = { element_token: 's9:300', role: 'AXTextField', subrole: 'AXSecureTextField' }
  const secret = setup(true, { facts, whole: { truncated: false, elements: [hidden] } })
  const longer = setup(true, { facts, whole: { truncated: true, elements: [] } })
  const failed = setup(true, { facts })

  for (const [window, reason] of [
    [secret, /element_token/],
    [longer, /get_window_state/],
    [failed, /get_window_state/],
  ] as const) {
    await window.run('get_window_state', EDITOR)
    assert.match(said(await window.run('click', point)), reason)
    assert.equal(window.started[0]?.calls.length, 1)
  }
})

test('element presses share a whole read within a batch, without granting new elements', async () => {
  const target = { ...EDITOR, element_token: 's1:1' }
  const extra = { element_token: 's9:2', role: 'AXButton', label: 'Next' }
  const whole = { elements_complete: false, elements: [{ element_token: 's9:1' }, extra] }
  const { run, wholeReads, started, hands } = setup(true, { whole })

  await run('get_window_state', { ...EDITOR, query: 'Note' })
  assert.match(said(await run('scroll', target)), /did scroll/)
  assert.match(said(await run('type_text', { ...target, text: 'a' })), /did type_text/)
  assert.deepEqual(wholeReads, [])
  const steps = ['click', 'double_click', 'right_click', 'drag'].map((tool) => ({
    tool,
    args: target,
  }))

  assert.match(said(await run('run_steps', { steps })), /did run_steps/)
  assert.deepEqual(wholeReads, [
    {
      ...EDITOR,
      include_screenshot: false,
      tree_format: 'elements',
      max_elements: 5000,
      timeout_ms: 10_000,
    },
  ])
  assert.match(said(await run('click', { ...EDITOR, element_token: 's9:2' })), /get_window_state/)
  assert.equal(started[0]?.calls.at(-1)?.tool, 'run_steps')
  await hands.close()
})

test('every element press checks the surrounding controls from the whole read', async () => {
  const frame = { x: 0, y: 0, w: 80, h: 40 }
  const button = {
    element_token: 's9:2',
    element_index: 2,
    role: 'AXButton',
    label: 'Place your order',
  }

  for (const tool of ['click', 'double_click', 'right_click', 'drag']) {
    for (const around of [true, false]) {
      const part = {
        element_token: 's1:1',
        role: 'AXStaticText',
        ...(around ? { parent_index: 2 } : { frame }),
      }
      const facts = { truncated: true, elements: [part] }
      const whole = { elements: [around ? button : { ...button, frame }] }
      const { run, started, wholeReads, hands } = setup(true, { facts, whole })

      await run('get_window_state', EDITOR)
      assert.match(
        said(await run(tool, { ...EDITOR, element_token: 's1:1' })),
        /only the person/,
        tool,
      )
      assert.equal(wholeReads.length, 1)
      assert.deepEqual(
        started[0]?.calls.map((call) => call.tool),
        ['get_window_state'],
      )
      await hands.close()
    }
  }
})

test('an element press waits for an uncut reading of its window before the batch runs', async () => {
  const args = { ...EDITOR, element_token: 's1:1' }
  const elements = [{ element_token: 's9:1', role: 'AXTextArea' }]

  for (const whole of [
    undefined,
    {},
    { elements: [] },
    { truncated: true, elements },
    { total_element_count: 2, elements },
    { pid: SHEET.pid, elements },
    { window_id: SHEET.window_id, elements },
    { degraded_reason: 'ax_window_unresolved', elements },
  ]) {
    const { run, started, wholeReads, hands } = setup(true, { whole })

    await run('get_window_state', { ...EDITOR, max_depth: 1 })
    const steps = [
      { tool: 'scroll', args },
      { tool: 'click', args },
    ]

    assert.match(said(await run('run_steps', { steps })), /get_window_state/)
    assert.equal(wholeReads.length, 1)
    assert.equal(started[0]?.calls.length, 1)
    await hands.close()
  }
})

test('a read that stops at a depth is not the whole window', async () => {
  const hidden = { element_token: 's9:3', role: 'AXTextField', subrole: 'AXSecureTextField' }
  const facts = { truncated: false, elements_complete: false }
  const { run, looked, started } = setup(true, {
    facts,
    whole: { ...facts, elements: [hidden] },
  })

  await run('get_window_state', { ...EDITOR, max_depth: 1 })
  assert.match(said(await run('click', { ...EDITOR, x: 1, y: 1 })), /element_token/)
  assert.equal(looked.filter((name) => name === 'get_window_state').length, 1)
  assert.equal(started[0]?.calls.length, 1)
})

test('a window the driver could not find again is not the whole window', async () => {
  const facts = { truncated: false, elements: [], degraded_reason: 'ax_window_unresolved' }
  const lost = setup(true, { facts, whole: facts })
  const drawn = setup(true, { facts: { ...facts, degraded_reason: 'ax_tree_empty' } })
  const point = { ...EDITOR, x: 1, y: 1 }

  await lost.run('get_window_state', EDITOR)
  assert.match(said(await lost.run('click', point)), /get_window_state/)
  assert.equal(lost.started[0]?.calls.length, 1)
  await drawn.run('get_window_state', EDITOR)
  assert.match(said(await drawn.run('click', point)), /did click/)
})

test('typing cut by something that opened says how to go on, and no other failure does', async () => {
  const cut = 'input interrupted: desktop changed after target validation'
  const act = async (fails: string, tool: string, args: Record<string, unknown>) => {
    const { run } = setup(true, { fails })

    await run('get_window_state', EDITOR)

    return await run(tool, { ...EDITOR, element_token: 's1:1', ...args })
  }
  const typed = await act(cut, 'type_text', { text: 'C:\\notes.txt', delivery_mode: 'foreground' })

  assert.equal(typed.isError, true)
  assert.match(said(typed), /desktop changed after target validation.*set_value/)
  assert.doesNotMatch(said(await act(cut, 'press_key', { key: 'enter' })), /set_value/)
  assert.doesNotMatch(said(await act('window closed', 'type_text', { text: 'a' })), /set_value/)
})

test('after typing that stopped midway, no key or click runs in that app before a read', async () => {
  const { run, started, hands } = setup(true, { fails: 'the driver stopped' })
  const target = { ...EDITOR, element_token: 's1:1' }

  await run('get_window_state', EDITOR)
  await run('type_text', { ...target, text: 'relat', delivery_mode: 'foreground' })
  const calls = () => started[0]?.calls.length
  const before = calls()

  for (const [tool, args] of [
    ['press_key', { ...target, key: 'enter' }],
    ['click', target],
    ['run_steps', { steps: [{ tool: 'press_key', args: { ...target, key: 'enter' } }] }],
  ] as const)
    assert.match(said(await run(tool, args)), /stopped midway/)
  assert.equal(calls(), before)
  await run('get_window_state', EDITOR)
  assert.doesNotMatch(said(await run('press_key', { ...target, key: 'enter' })), /midway/)
  await hands.close()
})

test('a key refused while the focus moved is sent once, and the answer asks for a look first', async () => {
  const moved = 'input interrupted: focus moved away from the guarded window'
  const { run, started } = setup(true, { fails: moved })

  await run('get_window_state', EDITOR)
  const before = started[0]!.calls.length
  const key = await run('hotkey', {
    ...EDITOR,
    element_token: 's1:1',
    keys: ['ctrl', 's'],
    delivery_mode: 'foreground',
  })

  assert.equal(key.isError, true)
  assert.match(said(key), /focus moved away.*read this one again.*only if nothing changed/)
  assert.equal(started[0]!.calls.length, before + 1)
})
