// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LIVE_TOOLS } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.4.ts'
import { makeLiveSnapshot } from './live-snapshot.ts'
import { actionOutcome, createLiveToolBridge } from './live-tool-bridge.ts'
import { createUntoldNote } from '../../mexerica/skyberga/notes/told.ts'
import { toolInstructions } from './live-instructions.ts'
import { toolSchema } from './live-tools-schema.ts'
import { TOOL_REFUSALS } from './live-transport.ts'
import { directLine, liveStepText } from './live-step-copy.ts'
import type { LiveStepLine } from './live-step-copy.ts'

for (const tool of LIVE_TOOLS) {
  test(
    'Live routes ' + tool + ' to SessionController and binds execution to its grant',
    async () => {
      const write = tool === 'act' || tool === 'background'
      const grant: SkybergaGrant = {
        userId: 'owner',
        conversationId: 'chat',
        deviceId: 'mac',
        sessionId: 'session',
        generation: 1,
        mode: write ? tool : 'show',
      }
      const bounds = { x: 1, y: 1, width: 10, height: 10 }
      const snapshot = makeLiveSnapshot(
        grant,
        1,
        {
          provider: 'gemini_live',
          credentialSource: 'cloud',
          voiceEnabled: true,
          videoEnabled: false,
          maxFps: 0,
        },
        { speaking: false, muted: false, connecting: false, pause: null },
        { framesSent: 0, lastBargeInMs: 0 },
      )
      let allowAct = !write
      let annotationOnly = false
      let generation = 1
      let calls = 0
      const bridge = createLiveToolBridge({
        annotationOnly: () => annotationOnly,
        context: () => ({
          grant: { ...grant, generation },
          allowAct,
          target: {
            appPid: 10,
            windowId: 20,
            appName: 'Test',
            redactedWindowTitle: null,
            snapshotId: 'main',
            bounds,
            scale: 1,
            displayId: 'screen',
            semantic: {
              role: 'AXWindow',
              redactedLabel: '',
              hierarchy: [],
              relativeBounds: bounds,
            },
          },
        }),
        submit: async (intent) => {
          assert.deepEqual(intent.grant, grant)
          assert.equal(intent.action, write ? 'click' : 'show')
          assert.equal(intent.target.windowId, 20)
          assert.equal(intent.target.semantic.redactedLabel, 'Save')
          calls++

          return { ok: true }
        },
      })
      const signal = new AbortController().signal
      const call = { id: 'tool-1', tool, input: { role: 'AXButton', label: 'Save' } }

      if (write)
        assert.deepEqual(await bridge(snapshot, grant, call, signal), {
          ok: false,
          reason: 'actions_disabled',
        })
      allowAct = true
      if (write) {
        annotationOnly = true
        assert.deepEqual(await bridge(snapshot, grant, call, signal), {
          ok: false,
          reason: 'show_mode',
        })
        assert.equal(calls, 0)
        annotationOnly = false
      }
      assert.deepEqual(await bridge(snapshot, grant, call, signal), { ok: true })
      assert.deepEqual(await bridge(snapshot, grant, call, signal), {
        ok: false,
        reason: 'already_handled',
      })
      assert.deepEqual(
        await bridge(
          snapshot,
          grant,
          { ...call, id: 'tool-2', input: { role: 'AXButton', label: 'Save', windowId: 200 } },
          signal,
        ),
        { ok: false, reason: 'invalid_request' },
      )
      // A long connection keeps working, and a recent call sent again still runs once.
      for (let i = 0; i < 300; i++)
        assert.deepEqual(
          await bridge(snapshot, grant, { ...call, id: 'long-' + String(i) }, signal),
          {
            ok: true,
          },
        )
      assert.deepEqual(await bridge(snapshot, grant, { ...call, id: 'long-200' }, signal), {
        ok: false,
        reason: 'already_handled',
      })
      assert.equal(calls, 301)
      generation++
      assert.deepEqual(await bridge(snapshot, grant, { ...call, id: 'stale' }, signal), {
        ok: false,
        reason: 'screen_unavailable',
      })
      assert.equal(calls, 301)
    },
  )
}

test('an act in a session that only shows is refused with show_mode, never sent', async () => {
  const grant: SkybergaGrant = {
    userId: 'owner',
    conversationId: 'chat',
    deviceId: 'mac',
    sessionId: 'session',
    generation: 1,
    mode: 'show',
  }
  const bounds = { x: 1, y: 1, width: 10, height: 10 }
  const snapshot = makeLiveSnapshot(
    grant,
    1,
    {
      provider: 'gemini_live',
      credentialSource: 'cloud',
      voiceEnabled: true,
      videoEnabled: false,
      maxFps: 0,
    },
    { speaking: false, muted: false, connecting: false, pause: null },
    { framesSent: 0, lastBargeInMs: 0 },
  )
  let submits = 0
  const bridge = createLiveToolBridge({
    context: () => ({
      grant,
      allowAct: true,
      target: {
        appPid: 10,
        windowId: 20,
        appName: 'Test',
        redactedWindowTitle: null,
        snapshotId: 'main',
        bounds,
        scale: 1,
        displayId: 'screen',
        semantic: { role: 'AXWindow', redactedLabel: '', hierarchy: [], relativeBounds: bounds },
      },
    }),
    submit: async () => {
      submits++

      return { ok: true }
    },
  })
  const signal = new AbortController().signal
  const call = { id: 'a1', tool: 'act' as const, input: { role: 'AXButton', label: 'Save' } }

  assert.deepEqual(await bridge(snapshot, grant, call, signal), { ok: false, reason: 'show_mode' })
  assert.equal(submits, 0)
})

test('Live hears the note of an app before its first action there, and looks on without it', async () => {
  const grant: SkybergaGrant = {
    userId: 'owner',
    conversationId: 'chat',
    deviceId: 'mac',
    sessionId: 'session',
    generation: 1,
    mode: 'act',
  }
  const bounds = { x: 1, y: 1, width: 10, height: 10 }
  const snapshot = makeLiveSnapshot(
    grant,
    1,
    {
      provider: 'gemini_live',
      credentialSource: 'cloud',
      voiceEnabled: true,
      videoEnabled: false,
      maxFps: 0,
    },
    { speaking: false, muted: false, connecting: false, pause: null },
    { framesSent: 0, lastBargeInMs: 0 },
  )
  const ran: string[] = []
  const lines: LiveStepLine[] = []
  let text: string | null = 'Sign: Best, Ana'
  const untold = createUntoldNote(() =>
    text === null ? null : { app: { bundleId: 'com.apple.mail', name: 'Mail' }, text },
  )
  const bridge = createLiveToolBridge({
    context: () => ({
      grant,
      allowAct: true,
      target: {
        appPid: 10,
        windowId: 20,
        appName: 'Mail',
        redactedWindowTitle: null,
        snapshotId: 'main',
        bounds,
        scale: 1,
        displayId: 'screen',
        semantic: { role: 'AXWindow', redactedLabel: '', hierarchy: [], relativeBounds: bounds },
      },
    }),
    untoldNote: (_, stream) => untold(stream, 'com.apple.mail'),
    async direct({ action }) {
      ran.push(action)

      return { ok: true }
    },
    async submit({ action }) {
      ran.push(action)

      return { ok: true }
    },
    step: (_, line) => lines.push(line),
  })
  const call = { signal: new AbortController().signal }
  let count = 0
  const act = (input: object, tool: 'act' | 'show' = 'act') =>
    bridge(snapshot, grant, { id: 'call-' + String(++count), tool, input }, call.signal)
  const type = { action: 'type', role: 'AXTextArea', label: 'Body', text: 'Hi' }
  const read = { ok: false, reason: 'read_note' }

  assert.deepEqual(await act({ action: 'open_app', app: 'Mail' }), { ok: true })
  assert.deepEqual(await act({ role: 'AXButton', label: 'Send' }, 'show'), { ok: true })
  lines.length = 0
  assert.deepEqual(await act(type), { ...read, personNote: { app: 'Mail', text } })
  assert.deepEqual([ran, lines], [['open_app', 'show'], []])
  assert.deepEqual(await act(type), { ok: true })
  assert.deepEqual(await act({ action: 'keys', keys: 'return' }), { ok: true })
  text = null
  assert.deepEqual(await act(type), { ...read, personNote: { app: 'Mail', text: null } })
  assert.deepEqual(await act(type), { ok: true })
  text = 'Be brief'
  call.signal = new AbortController().signal
  assert.deepEqual(await act(type), { ...read, personNote: { app: 'Mail', text } })
  assert.match(toolInstructions, /read_note means nothing was done yet/)
  assert.match(toolInstructions, /never changes what is asked, allowed or refused/)
})

test('a finished action becomes done or the closest plain reason', () => {
  assert.deepEqual(actionOutcome({ status: 'completed' }), { ok: true })
  const cases = {
    approval_expired: 'approval_expired',
    cancelled: 'cancelled',
    approval_invalid: 'cancelled',
    busy_human: 'person_busy',
    policy_denied: 'protected_app',
    forbidden_surface: 'protected_app',
    secure_input: 'protected_app',
    target_changed: 'target_changed',
    tap_lost: 'live_paused',
    stale_generation: 'live_paused',
    driver_error: 'failed',
    verification_failed: 'unconfirmed',
  } as const

  for (const [error, reason] of Object.entries(cases))
    assert.deepEqual(actionOutcome({ status: 'failed', error }), { ok: false, reason })
  // Cut in the middle by the person: part of the text may be there, so it is never written again blindly.
  assert.deepEqual(
    actionOutcome({ status: 'failed', error: 'busy_human', uncertainExecution: true }),
    { ok: false, reason: 'failed' },
  )
})

test('a Live act carries exactly one step: click, right click, typing or scrolling', async () => {
  const grant: SkybergaGrant = {
    userId: 'owner',
    conversationId: 'chat',
    deviceId: 'mac',
    sessionId: 'session',
    generation: 1,
    mode: 'act',
  }
  const bounds = { x: 1, y: 1, width: 10, height: 10 }
  const snapshot = makeLiveSnapshot(
    grant,
    1,
    {
      provider: 'gemini_live',
      credentialSource: 'cloud',
      voiceEnabled: true,
      videoEnabled: false,
      maxFps: 0,
    },
    { speaking: false, muted: false, connecting: false, pause: null },
    { framesSent: 0, lastBargeInMs: 0 },
  )
  const sent: { action: string; args: unknown; role: string; label: string }[] = []
  const bridge = createLiveToolBridge({
    context: () => ({
      grant,
      allowAct: true,
      target: {
        appPid: 10,
        windowId: 20,
        appName: 'Test',
        redactedWindowTitle: null,
        snapshotId: 'main',
        bounds,
        scale: 1,
        displayId: 'screen',
        semantic: { role: 'AXWindow', redactedLabel: '', hierarchy: [], relativeBounds: bounds },
      },
    }),
    submit: async (intent) => {
      sent.push({
        action: intent.action,
        args: intent.args,
        role: intent.target.semantic.role,
        label: intent.target.semantic.redactedLabel,
      })

      return { ok: true }
    },
  })
  const signal = new AbortController().signal
  let id = 0
  const act = (input: object) =>
    bridge(snapshot, grant, { id: 'a' + String(++id), tool: 'act', input }, signal)

  assert.deepEqual(await act({ role: 'AXButton', label: 'Save' }), { ok: true })
  assert.deepEqual(await act({ role: 'AXButton', label: 'Save', action: 'right_click' }), {
    ok: true,
  })
  assert.deepEqual(
    await act({ role: 'AXTextField', label: 'Subject', action: 'type', text: 'Olá, tudo bem?' }),
    { ok: true },
  )
  assert.deepEqual(await act({ role: 'AXTextArea', action: 'type', text: 'um\ndois' }), {
    ok: true,
  })
  assert.deepEqual(
    await act({ role: 'AXScrollArea', label: 'Inbox', action: 'scroll', direction: 'down' }),
    {
      ok: true,
    },
  )
  assert.deepEqual(sent, [
    { action: 'click', args: { button: 'left' }, role: 'AXButton', label: 'Save' },
    { action: 'click', args: { button: 'right' }, role: 'AXButton', label: 'Save' },
    {
      action: 'type_text',
      args: { text: 'Olá, tudo bem?' },
      role: 'AXTextField',
      label: 'Subject',
    },
    { action: 'type_text', args: { text: 'um\ndois' }, role: 'AXTextArea', label: '' },
    {
      action: 'scroll',
      args: { direction: 'down', amount: 3 },
      role: 'AXScrollArea',
      label: 'Inbox',
    },
  ])
  const malformed = [
    { role: 'AXTextField', label: 'Subject', action: 'type' },
    { role: 'AXTextArea', label: 'Body', action: 'type', text: 'tab\there' },
    { role: 'AXButton', action: 'click' },
    { role: 'AXTextField', label: 'Subject', action: 'type', text: 'line\nbreak' },
    { role: 'AXTextField', label: 'Subject', action: 'type', text: 'x'.repeat(2001) },
    { role: 'AXButton', label: 'Save', action: 'click', text: 'extra' },
    { role: 'AXScrollArea', label: 'Inbox', action: 'scroll', direction: 'left' },
    { role: 'AXScrollArea', label: 'Inbox', action: 'scroll', direction: 'down', amount: 11 },
    { role: 'AXButton', label: 'Save', action: 'press_key' },
    { role: 'Button', label: 'Save' },
  ]

  for (const input of malformed)
    assert.deepEqual(
      await act(input),
      { ok: false, reason: 'invalid_request' },
      JSON.stringify(input),
    )
  assert.equal(sent.length, 5)
  // A read tool never takes a step.
  assert.deepEqual(
    await bridge(
      snapshot,
      grant,
      { id: 'f1', tool: 'find', input: { role: 'AXButton', label: 'Save', action: 'click' } },
      signal,
    ),
    { ok: false, reason: 'invalid_request' },
  )
})

test('the write tools tell the model every step, show a selector and a note, draw its shapes, the rest a selector', () => {
  for (const tool of toolSchema) {
    const keys = Object.keys(tool.parameters.properties).sort()

    if (tool.name === 'act' || tool.name === 'background')
      assert.deepEqual(keys, [
        'action',
        'amount',
        'app',
        'direction',
        'keys',
        'label',
        'menu',
        'role',
        'text',
        'to_label',
        'to_role',
        'url',
        'window',
      ])
    else if (tool.name === 'ask_bot') assert.deepEqual(keys, [])
    else if (tool.name === 'draw') assert.deepEqual(keys, ['shapes'])
    else if (tool.name === 'show') assert.deepEqual(keys, ['label', 'note', 'role'])
    else assert.deepEqual(keys, ['label', 'role'])
  }
})

test('Live keys, window scroll, apps and web addresses go to main, never to a control', async () => {
  const grant: SkybergaGrant = {
    userId: 'owner',
    conversationId: 'chat',
    deviceId: 'mac',
    sessionId: 'session',
    generation: 1,
    mode: 'act',
  }
  const bounds = { x: 1, y: 1, width: 10, height: 10 }
  const snapshot = makeLiveSnapshot(
    grant,
    1,
    {
      provider: 'gemini_live',
      credentialSource: 'cloud',
      voiceEnabled: true,
      videoEnabled: false,
      maxFps: 0,
    },
    { speaking: false, muted: false, connecting: false, pause: null },
    { framesSent: 0, lastBargeInMs: 0 },
  )
  let mode: SkybergaGrant['mode'] = 'act'
  let empty = false
  let submits = 0
  const steps: unknown[] = []
  const lines: LiveStepLine[] = []
  const bridge = createLiveToolBridge({
    step: (_grant, line) => lines.push(line),
    context: () => ({
      grant: { ...grant, mode },
      allowAct: true,
      target: empty
        ? null
        : {
            appPid: 10,
            windowId: 20,
            appName: 'Test',
            redactedWindowTitle: null,
            snapshotId: 'main',
            bounds,
            scale: 1,
            displayId: 'screen',
            semantic: {
              role: 'AXWindow',
              redactedLabel: '',
              hierarchy: [],
              relativeBounds: bounds,
            },
          },
    }),
    submit: async () => {
      submits++

      return { ok: true }
    },
    direct: async (step, current) => {
      assert.deepEqual(current, { ...grant, mode })
      steps.push(step)

      return { ok: true }
    },
  })
  const signal = new AbortController().signal
  let id = 0
  const call = (input: object, tool: 'act' | 'background' = 'act') =>
    bridge(snapshot, { ...grant, mode }, { id: 'd' + String(++id), tool, input }, signal)
  const valid = [
    { action: 'keys', keys: 'return' },
    { action: 'keys', keys: 'cmd+q' },
    { action: 'window_scroll', direction: 'down' },
    { action: 'open_app', app: 'Safari' },
    { action: 'switch_app', app: 'com.apple.Safari' },
    { action: 'open_url', url: 'https://example.com' },
  ]

  for (const input of valid)
    assert.deepEqual(await call(input), { ok: true }, JSON.stringify(input))
  assert.deepEqual(steps, [
    { action: 'keys', keys: 'return' },
    { action: 'keys', keys: 'cmd+q' },
    { action: 'window_scroll', direction: 'down', amount: 3 },
    { action: 'open_app', app: 'Safari' },
    { action: 'switch_app', app: 'com.apple.Safari' },
    { action: 'open_url', url: 'https://example.com' },
  ])
  assert.deepEqual(
    lines.map((line) => liveStepText(line, 'pt-BR')),
    [
      'Apertando ↩',
      'Pronto',
      'Apertando ⌘Q',
      'Pronto',
      'Rolando…',
      'Pronto',
      'Abrindo Safari',
      'Pronto',
      'Indo para com.apple.Safari',
      'Pronto',
      'Abrindo site…',
      'Pronto',
    ],
  )
  assert.doesNotMatch(JSON.stringify(lines), /example\.com/)
  const malformed = [
    { action: 'keys', keys: 'ctrl+cmd+q' },
    { action: 'keys', keys: 'cmd+shift+q' },
    { action: 'keys', keys: 'cmd+opt+escape' },
    { action: 'keys', keys: 'return', role: 'AXButton', label: 'Send' },
    { action: 'keys' },
    { action: 'window_scroll', direction: 'left' },
    { action: 'window_scroll', direction: 'up', amount: 11 },
    { action: 'open_app', app: 'Safari\nrm' },
    { action: 'open_url', url: 'https://example.com', text: 'x' },
  ]

  for (const input of malformed)
    assert.deepEqual(
      await call(input),
      { ok: false, reason: 'invalid_request' },
      JSON.stringify(input),
    )
  assert.deepEqual(
    await bridge(
      snapshot,
      grant,
      { id: 'f9', tool: 'find', input: { action: 'keys', keys: 'return' } },
      signal,
    ),
    { ok: false, reason: 'invalid_request' },
  )
  empty = true
  for (const input of valid)
    assert.deepEqual(
      await call(input),
      input.action === 'keys' || input.action === 'window_scroll'
        ? { ok: false, reason: 'screen_unavailable' }
        : { ok: true },
      JSON.stringify(input),
    )
  assert.deepEqual(await call({ role: 'AXButton', label: 'Save' }), {
    ok: false,
    reason: 'screen_unavailable',
  })
  empty = false
  mode = 'show'
  assert.deepEqual(await call({ action: 'keys', keys: 'return' }), {
    ok: false,
    reason: 'show_mode',
  })
  assert.equal(steps.length, valid.length + 3)
  assert.equal(submits, 0)
})

test('the model hears what every refusal means', () => {
  for (const reason of TOOL_REFUSALS.filter(
    (r) => !['invalid_request', 'already_handled', 'target_changed', 'failed'].includes(r),
  ))
    assert.match(toolInstructions, new RegExp(`\\b${reason} means`), reason)
})

test('keys reach the step line as signs', () => {
  assert.equal(liveStepText(directLine({ action: 'keys', keys: 'cmd+l' }), 'pt-BR'), 'Apertando ⌘L')
  assert.equal(
    liveStepText(directLine({ action: 'keys', keys: 'ctrl+shift+tab' }), 'en'),
    'Pressing ⌃⇧⇥',
  )
})

test('in Act with the apps switch off, Live sees but every tool says why it does not act', async () => {
  const grant: SkybergaGrant = {
    userId: 'owner',
    conversationId: 'chat',
    deviceId: 'mac',
    sessionId: 'session',
    generation: 1,
    mode: 'act',
  }
  const bounds = { x: 1, y: 1, width: 10, height: 10 }
  const snapshot = makeLiveSnapshot(
    grant,
    1,
    {
      provider: 'openai_realtime',
      credentialSource: 'byok',
      voiceEnabled: true,
      videoEnabled: true,
      maxFps: 1,
    },
    { speaking: false, muted: false, connecting: false, pause: null },
    { framesSent: 0, lastBargeInMs: 0 },
  )
  let submitted = 0
  const bridge = createLiveToolBridge({
    context: () => ({
      grant,
      allowAct: true,
      appsOff: true,
      target: {
        appPid: 10,
        windowId: 20,
        appName: 'Test',
        redactedWindowTitle: null,
        snapshotId: 'main',
        bounds,
        scale: 1,
        displayId: 'screen',
        semantic: { role: 'AXWindow', redactedLabel: '', hierarchy: [], relativeBounds: bounds },
      },
    }),
    submit: async () => {
      submitted++

      return { ok: true }
    },
  })
  const signal = new AbortController().signal

  for (const tool of ['act', 'show'] as const)
    assert.deepEqual(
      await bridge(
        snapshot,
        grant,
        { id: 'apps-' + tool, tool, input: { role: 'AXButton', label: 'Save' } },
        signal,
      ),
      { ok: false, reason: 'apps_off' },
    )
  assert.equal(submitted, 0)
})

test('a step whose control was never chosen is not reported as one that may have happened', () => {
  for (const error of ['consent_required', 'budget_exhausted', 'cloud_unavailable'])
    assert.deepEqual(actionOutcome({ status: 'failed', error }), {
      ok: false,
      reason: 'target_changed',
    })
})
